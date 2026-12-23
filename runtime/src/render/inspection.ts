import {lstat, readFile, readdir, realpath, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {ProjectLock, VideoProject} from '../shared/video-types.js';
import {AppError, throwIfAborted} from '../core/errors.js';
import {digestFile, digestJson, readJson} from '../core/fs-safe.js';
import {runProcess} from '../core/process.js';
import {validateProjectLock} from '../core/schema.js';

export interface InspectOutputOptions {
  mediaPath: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface InspectArtifactsOptions {
  outputDirectory: string;
  expectedLockHash?: string;
  signal?: AbortSignal;
  /** @internal Media probe adapter used by deterministic integration tests. */
  mediaInspector?: (options: InspectOutputOptions) => Promise<MediaInspection>;
}

export interface MediaInspection {
  mediaPath: string;
  durationSeconds: number;
  sizeBytes: number;
  bitRate?: number;
  video?: {codec: string; width: number; height: number; fps: number; pixelFormat?: string};
  /** integratedLufs: programme loudness of the whole audio track (EBU R128). Video sites play around -14 LUFS. */
  audio?: {codec: string; sampleRate?: number; channels?: number; integratedLufs?: number};
}

export interface ArtifactManifest {
  manifestVersion: '1.0.0';
  projectId: string;
  projectDigest: string;
  lockHash: string;
  createdAt: string;
  files: Array<{path: string; sizeBytes: number; sha256: string}>;
}

export interface ArtifactInspection {
  outputDirectory: string;
  manifest: ArtifactManifest;
  lock: ProjectLock;
  media: MediaInspection;
  thumbnail?: {width: number; height: number};
  captionsEndSeconds?: number;
  chapterCount?: number;
  fileCount: number;
  checks: {
    manifestHashes: true;
    requiredArtifacts: true;
    lockIntegrity: true;
    reportLockHash: true;
    mediaContract: true;
    captionsWithinDuration: true;
    chaptersOrdered: true;
  };
}

export const canonicalLockHash = (lock: ProjectLock): string => digestJson({...lock, lockHash: '', generatedAt: ''});

export const assertRenderedMedia = (inspection: MediaInspection, expectedDurationSeconds: number, expectedFps = 30): void => {
  const failures: string[] = [];
  if (inspection.video?.codec !== 'h264') failures.push(`video codec=${inspection.video?.codec ?? 'missing'}`);
  if (inspection.video?.width !== 1920 || inspection.video.height !== 1080) failures.push(`size=${inspection.video?.width ?? 0}x${inspection.video?.height ?? 0}`);
  if (Math.abs((inspection.video?.fps ?? 0) - expectedFps) > 0.01) failures.push(`fps=${inspection.video?.fps ?? 0}`);
  if (inspection.video?.pixelFormat !== 'yuv420p') failures.push(`pixelFormat=${inspection.video?.pixelFormat ?? 'missing'}`);
  if (inspection.audio?.codec !== 'aac') failures.push(`audio codec=${inspection.audio?.codec ?? 'missing'}`);
  if (Math.abs(inspection.durationSeconds - expectedDurationSeconds) > (1 / expectedFps) + 0.05) failures.push(`duration=${inspection.durationSeconds.toFixed(3)} expected=${expectedDurationSeconds.toFixed(3)}`);
  if (failures.length) throw new AppError('OUTPUT_INSPECTION_FAILED', `レンダー出力が仕様を満たしません: ${failures.join(', ')}`, {category: 'render'});
};

const safeId = (value: string): string => value.replace(/[^a-zA-Z0-9_-]+/gu, '-').slice(0, 72);
export const storyboardSceneName = (index: number, sceneId: string): string => `${String(index + 1).padStart(3, '0')}-${safeId(sceneId)}.png`;
export const contactSheetName = (pageIndex: number): string => pageIndex === 0 ? 'contact-sheet.png' : `contact-sheet-${String(pageIndex + 1).padStart(3, '0')}.png`;
export const SCENES_PER_CONTACT_SHEET = 12;

export function storyboardFiles(lock: ProjectLock) {
  const sceneNames = lock.scenes.map((scene, index) => storyboardSceneName(index, scene.id));
  const contactSheetNames = Array.from({length: Math.ceil(lock.scenes.length / SCENES_PER_CONTACT_SHEET)}, (_, index) => contactSheetName(index));
  return {sceneNames, contactSheetNames, required: [...sceneNames, ...contactSheetNames, 'thumbnail-preview.png']};
}

const manifestFiles = async (root: string, relativeDirectory = ''): Promise<ArtifactManifest['files']> => {
  const directory = path.join(root, relativeDirectory);
  const entries = await readdir(directory, {withFileTypes: true});
  const result: ArtifactManifest['files'] = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const relativeName = path.join(relativeDirectory, entry.name);
    const absoluteName = path.join(root, relativeName);
    if (entry.isSymbolicLink()) {
      throw new AppError('OUTPUT_SYMLINK', `成果物にシンボリックリンクは使用できません: ${relativeName}`, {category: 'policy'});
    }
    if (entry.isDirectory()) {
      result.push(...await manifestFiles(root, relativeName));
    } else if (entry.isFile() && entry.name !== 'artifact-manifest.json') {
      result.push({
        path: relativeName.split(path.sep).join('/'),
        sizeBytes: (await stat(absoluteName)).size,
        sha256: await digestFile(absoluteName),
      });
    }
  }
  return result;
};

export const writeArtifactManifest = async (
  temporaryOutput: string,
  project: VideoProject,
  lock: ProjectLock,
): Promise<void> => {
  const manifest: ArtifactManifest = {
    manifestVersion: '1.0.0',
    projectId: project.meta.id,
    projectDigest: lock.projectDigest,
    lockHash: lock.lockHash,
    createdAt: new Date().toISOString(),
    files: await manifestFiles(temporaryOutput),
  };
  await writeFile(path.join(temporaryOutput, 'artifact-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, {encoding: 'utf8', flag: 'wx'});
};

const parseRate = (value: unknown): number => {
  if (typeof value !== 'string') return 0;
  const [numerator, denominator = '1'] = value.split('/');
  return Number(numerator) / Math.max(1, Number(denominator));
};

export const inspectOutput = async ({mediaPath, signal, timeoutMs = 30_000}: InspectOutputOptions): Promise<MediaInspection> => {
  const absolutePath = path.resolve(mediaPath);
  const args = ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', absolutePath];
  const {stdout: output} = await runProcess(process.env.FFPROBE_PATH ?? 'ffprobe', args, {
    timeoutMs: Math.max(1, timeoutMs), category: 'render', ...(signal === undefined ? {} : {signal}),
  });
  const probe = JSON.parse(output) as {format?: Record<string, string>; streams?: Array<Record<string, unknown>>};
  const video = probe.streams?.find((stream) => stream.codec_type === 'video');
  const audio = probe.streams?.find((stream) => stream.codec_type === 'audio');
  const inspection: MediaInspection = {
    mediaPath: absolutePath,
    durationSeconds: Number(probe.format?.duration ?? 0),
    sizeBytes: Number(probe.format?.size ?? 0),
  };
  if (probe.format?.bit_rate) inspection.bitRate = Number(probe.format.bit_rate);
  if (video) {
    inspection.video = {
      codec: String(video.codec_name ?? ''),
      width: Number(video.width ?? 0),
      height: Number(video.height ?? 0),
      fps: parseRate(video.avg_frame_rate),
      ...(video.pix_fmt ? {pixelFormat: String(video.pix_fmt)} : {}),
    };
  }
  if (audio) {
    inspection.audio = {
      codec: String(audio.codec_name ?? ''),
      ...(audio.sample_rate ? {sampleRate: Number(audio.sample_rate)} : {}),
      ...(audio.channels ? {channels: Number(audio.channels)} : {}),
    };
    // Advisory only: a quiet mix is a quality finding, not a broken file, so a failed measurement is skipped.
    try {
      const {stderr} = await runProcess(process.env.FFMPEG_PATH ?? 'ffmpeg', ['-hide_banner', '-nostats', '-i', absolutePath, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], {
        timeoutMs: Math.max(1, timeoutMs), category: 'render', ...(signal === undefined ? {} : {signal}),
      });
      const loudness = Number(/"input_i"\s*:\s*"(-?[\d.]+)"/u.exec(stderr)?.[1]);
      if (Number.isFinite(loudness)) inspection.audio.integratedLufs = loudness;
    } catch { /* loudness stays unreported */ }
  }
  return inspection;
};

const artifactTimestampSeconds = (value: string): number => {
  const match = /^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/u.exec(value.trim());
  if (!match) return Number.NaN;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
};

const assertArtifactReference = (reference: string): void => {
  if (!reference || path.isAbsolute(reference) || reference.startsWith('\\\\') || /^[a-z][a-z0-9+.-]*:/iu.test(reference)) {
    throw new AppError('MANIFEST_PATH_REJECTED', `成果物manifestのパスが不正です: ${reference}`, {category: 'policy'});
  }
  const normalized = path.normalize(reference);
  if (normalized === '..' || normalized.startsWith(`..${path.sep}`)) {
    throw new AppError('MANIFEST_PATH_REJECTED', `成果物manifestが出力外を参照しています: ${reference}`, {category: 'policy'});
  }
};

interface ArtifactReportIdentity {
  projectId?: string;
  projectDigest?: string;
  lockHash?: string;
}

export const assertArtifactLockConsistency = (
  manifest: ArtifactManifest,
  lock: ProjectLock,
  report: ArtifactReportIdentity,
): void => {
  if (canonicalLockHash(lock) !== lock.lockHash) {
    throw new AppError('LOCK_HASH_MISMATCH', '同梱されたproject.lock.jsonの自己ハッシュが一致しません', {category: 'schema'});
  }
  if (lock.lockHash !== manifest.lockHash) {
    throw new AppError('ARTIFACT_LOCK_MISMATCH', 'project.lock.jsonのlock hashがmanifestと一致しません', {category: 'schema'});
  }
  if (lock.projectDigest !== manifest.projectDigest) {
    throw new AppError('ARTIFACT_PROJECT_DIGEST_MISMATCH', 'project.lock.jsonのproject digestがmanifestと一致しません', {category: 'schema'});
  }
  if (report.lockHash !== lock.lockHash) {
    throw new AppError('REPORT_LOCK_MISMATCH', 'render-report.jsonのlock hashがproject.lock.jsonと一致しません', {category: 'schema'});
  }
  if (report.projectDigest !== lock.projectDigest) {
    throw new AppError('REPORT_PROJECT_DIGEST_MISMATCH', 'render-report.jsonのproject digestがproject.lock.jsonと一致しません', {category: 'schema'});
  }
  if (report.projectId !== manifest.projectId) {
    throw new AppError('REPORT_PROJECT_ID_MISMATCH', 'render-report.jsonのproject idがmanifestと一致しません', {category: 'schema'});
  }
};

export const inspectArtifactOutput = async ({
  outputDirectory,
  expectedLockHash,
  signal,
  mediaInspector = inspectOutput,
}: InspectArtifactsOptions): Promise<ArtifactInspection> => {
  throwIfAborted(signal);
  const root = await realpath(path.resolve(outputDirectory));
  const manifestPath = path.join(root, 'artifact-manifest.json');
  let manifest: ArtifactManifest;
  try {
    manifest = await readJson<ArtifactManifest>(manifestPath);
  } catch (error) {
    throw new AppError('ARTIFACT_MANIFEST_INVALID', 'artifact-manifest.jsonを読み取れません', {category: 'schema', cause: error});
  }
  if (
    manifest.manifestVersion !== '1.0.0'
    || typeof manifest.projectId !== 'string'
    || manifest.projectId.length === 0
    || !Array.isArray(manifest.files)
    || !/^[a-f0-9]{64}$/u.test(manifest.lockHash)
    || !/^[a-f0-9]{64}$/u.test(manifest.projectDigest)
  ) {
    throw new AppError('ARTIFACT_MANIFEST_INVALID', 'artifact-manifest.jsonの形式が不正です', {category: 'schema'});
  }
  if (expectedLockHash && manifest.lockHash !== expectedLockHash) {
    throw new AppError('ARTIFACT_LOCK_MISMATCH', `成果物はlock ${manifest.lockHash}で生成されています`, {category: 'schema'});
  }

  const declared = new Map<string, ArtifactManifest['files'][number]>();
  for (const entry of manifest.files) {
    assertArtifactReference(entry.path);
    if (!Number.isSafeInteger(entry.sizeBytes) || entry.sizeBytes < 0 || !/^[a-f0-9]{64}$/u.test(entry.sha256) || declared.has(entry.path)) {
      throw new AppError('ARTIFACT_MANIFEST_INVALID', `成果物manifestのentryが不正です: ${entry.path}`, {category: 'schema'});
    }
    const target = path.resolve(root, entry.path);
    const canonicalTarget = await realpath(target);
    const fromRoot = path.relative(root, canonicalTarget);
    if (!fromRoot || fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot)) {
      throw new AppError('MANIFEST_PATH_REJECTED', `成果物manifestが出力外を参照しています: ${entry.path}`, {category: 'policy'});
    }
    if ((await lstat(target)).isSymbolicLink()) {
      throw new AppError('OUTPUT_SYMLINK', `成果物にシンボリックリンクは使用できません: ${entry.path}`, {category: 'policy'});
    }
    const metadata = await stat(target);
    if (!metadata.isFile() || metadata.size !== entry.sizeBytes || await digestFile(target) !== entry.sha256) {
      throw new AppError('ARTIFACT_HASH_MISMATCH', `成果物がmanifestと一致しません: ${entry.path}`, {category: 'policy'});
    }
    declared.set(entry.path, entry);
  }
  const actualFiles = await manifestFiles(root);
  if (actualFiles.length !== declared.size || actualFiles.some((entry) => !declared.has(entry.path))) {
    throw new AppError('ARTIFACT_SET_MISMATCH', 'manifestに未登録または欠落した成果物があります', {category: 'policy'});
  }

  const baseRequired = ['video.mp4', 'credits.txt', 'render-report.json', 'project.lock.json'];
  if (baseRequired.some((name) => !declared.has(name))) {
    throw new AppError('REQUIRED_ARTIFACT_MISSING', `必須成果物がありません: ${baseRequired.filter((name) => !declared.has(name)).join(', ')}`, {category: 'render'});
  }

  let rawLock: unknown;
  try {
    rawLock = await readJson<unknown>(path.join(root, 'project.lock.json'));
  } catch (error) {
    throw new AppError('ARTIFACT_LOCK_INVALID', '同梱されたproject.lock.jsonを読み取れません', {category: 'schema', cause: error});
  }
  const lock = await validateProjectLock(rawLock);

  const report = await readJson<{
    projectId?: string;
    projectDigest?: string;
    lockHash?: string;
    outputs?: VideoProject['outputs'];
    inspection?: {durationSeconds?: number};
  }>(path.join(root, 'render-report.json'));
  assertArtifactLockConsistency(manifest, lock, report);
  const outputs = report.outputs;
  const required = [...baseRequired];
  if (outputs?.thumbnail) required.push('thumbnail.png');
  if (outputs?.captions) required.push('captions.srt');
  if (outputs?.chapters) required.push('chapters.txt');
  const files = storyboardFiles(lock);
  required.push('contact-sheet.png', ...files.required.map((name) => 'storyboard/' + name));
  if (required.some((name) => !declared.has(name))) {
    throw new AppError('REQUIRED_ARTIFACT_MISSING', `必須成果物がありません: ${required.filter((name) => !declared.has(name)).join(', ')}`, {category: 'render'});
  }

  const media = await mediaInspector({mediaPath: path.join(root, 'video.mp4'), ...(signal ? {signal} : {})});
  assertRenderedMedia(media, lock.totalFrames / lock.fps, lock.fps);
  let thumbnail: ArtifactInspection['thumbnail'];
  if (outputs?.thumbnail) {
    const thumbnailProbe = await mediaInspector({mediaPath: path.join(root, 'thumbnail.png'), ...(signal ? {signal} : {})});
    thumbnail = {width: thumbnailProbe.video?.width ?? 0, height: thumbnailProbe.video?.height ?? 0};
    if (thumbnail.width !== 1280 || thumbnail.height !== 720) {
      throw new AppError('THUMBNAIL_INSPECTION_FAILED', `サムネイル寸法が不正です: ${thumbnail.width}x${thumbnail.height}`, {category: 'render'});
    }
  }

  let captionsEndSeconds: number | undefined;
  if (outputs?.captions) {
    const captions = await readFile(path.join(root, 'captions.srt'), 'utf8');
    const ends = [...captions.matchAll(/-->\s*(\d{2}:\d{2}:\d{2},\d{3})/gu)].map((match) => artifactTimestampSeconds(match[1] ?? ''));
    captionsEndSeconds = ends.at(-1) ?? 0;
    if (!Number.isFinite(captionsEndSeconds) || captionsEndSeconds > media.durationSeconds + 1 / 30 + 0.01) {
      throw new AppError('CAPTIONS_DURATION_INVALID', '字幕の最終cueが動画尺を超えています', {category: 'render'});
    }
  }

  let chapterCount: number | undefined;
  if (outputs?.chapters) {
    const chapterLines = (await readFile(path.join(root, 'chapters.txt'), 'utf8')).split(/\r?\n/u).filter(Boolean);
    const chapterTimes = chapterLines.map((line) => artifactTimestampSeconds(line.slice(0, 12)));
    if (chapterTimes.some((value, index) => !Number.isFinite(value) || (index > 0 && value < (chapterTimes[index - 1] ?? 0)))) {
      throw new AppError('CHAPTER_ORDER_INVALID', '章の時刻がsection順に並んでいません', {category: 'render'});
    }
    chapterCount = chapterLines.length;
  }

  return {
    outputDirectory: root,
    manifest,
    lock,
    media,
    ...(thumbnail ? {thumbnail} : {}),
    ...(captionsEndSeconds === undefined ? {} : {captionsEndSeconds}),
    ...(chapterCount === undefined ? {} : {chapterCount}),
    fileCount: declared.size,
    checks: {
      manifestHashes: true,
      requiredArtifacts: true,
      lockIntegrity: true,
      reportLockHash: true,
      mediaContract: true,
      captionsWithinDuration: true,
      chaptersOrdered: true,
    },
  };
};
