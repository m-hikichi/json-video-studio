import {access, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {makeCancelSignal, openBrowser, renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import type {ProjectLock, RenderArtifacts, VideoProject} from '../shared/video-types.js';
import {isReviewSchemaV2, reviewGatesPass, reviewIssuesPass} from '../shared/review.js';
import {blankLayoutWarnings, boardOverflowWarnings, measureLayout, type LayoutMetric} from './layout-metrics.js';
import {lintProject, type LintFinding} from '../core/lint.js';
import {hasPassingNarrationReview} from '../shared/narration-review.js';
import {resolveSafeAssetPath, stageRenderAssets} from './assets.js';
import type {RemotionRenderInput} from './composition.js';
import {boardPaceWarnings, collectLayoutWarnings, isBoardFrame} from './layout.js';
import {AppError, throwIfAborted} from '../core/errors.js';
import {digestJson} from '../core/fs-safe.js';
import {claimProjectDirectory} from '../core/project.js';
import {assertRenderedMedia, canonicalLockHash, contactSheetName, inspectOutput, SCENES_PER_CONTACT_SHEET, storyboardFiles, storyboardSceneName, writeArtifactManifest, type MediaInspection} from './inspection.js';
export {assertArtifactLockConsistency, canonicalLockHash, inspectArtifactOutput, inspectOutput, type ArtifactInspection, type ArtifactManifest, type InspectArtifactsOptions, type InspectOutputOptions, type MediaInspection} from './inspection.js';
import {stageResolveArtifacts} from '../core/resolver.js';
import {validateProject, validateProjectLock} from '../core/schema.js';
import {assertRuntimeMatchesLock, collectRuntimeVersions} from '../core/runtime-info.js';

export type RenderProgressStage = 'prepare' | 'bundle' | 'storyboard' | 'render' | 'thumbnail' | 'inspect' | 'complete';

export interface RenderProgress {
  stage: RenderProgressStage;
  progress: number;
  message: string;
}

export interface CommonRenderOptions {
  projectPath: string;
  lockPath?: string;
  outputDir?: string;
  signal?: AbortSignal;
  onProgress?: (progress: RenderProgress) => void;
}

export interface RenderProjectOptions extends CommonRenderOptions {
  frozenLock?: boolean;
}

interface ReviewGateRecord {
  projectId?: unknown;
  lockHash?: unknown;
  iteration?: unknown;
  status?: unknown;
  gates?: unknown;
  issues?: unknown;
}

/** Enforce the human/agent visual-review gate at the render boundary. */
export const assertPassingReview = async (
  projectRoot: string,
  projectId: string,
  lockHash: string,
): Promise<void> => {
  const reviewReference = `.json-video-work/${projectId}/review.json`;
  let review: ReviewGateRecord;
  try {
    const reviewPath = await resolveSafeAssetPath(projectRoot, reviewReference);
    const parsed: unknown = JSON.parse(await readFile(reviewPath, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AppError('REVIEW_INVALID', 'review.jsonはJSON objectである必要があります', {category: 'schema'});
    }
    review = parsed as ReviewGateRecord;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new AppError('REVIEW_REQUIRED', 'current lockのreview passが必要です。先にstoryboardをレビューしてください', {category: 'schema'});
    }
    throw new AppError('REVIEW_INVALID', 'review.jsonを読み取れません', {category: 'schema', cause: error});
  }
  if (review.status !== 'pass') {
    throw new AppError('REVIEW_NOT_PASSED', 'current lockのreviewがpassではありません', {category: 'schema'});
  }
  if (review.projectId !== projectId || review.lockHash !== lockHash) {
    throw new AppError('REVIEW_LOCK_MISMATCH', 'review.jsonがcurrent project/lockを対象にしていません', {category: 'schema'});
  }
  if (typeof review.iteration !== 'number' || !Number.isInteger(review.iteration) || review.iteration < 1 || review.iteration > 3) {
    throw new AppError('REVIEW_INVALID', 'review iterationは1〜3の整数である必要があります', {category: 'schema'});
  }
  if (!reviewGatesPass(review)) {
    throw new AppError('REVIEW_GATES_NOT_PASSED', isReviewSchemaV2(review)
      ? 'review 2.0.0のhard gate（視認性・説明・映像）がすべてtrueである必要があります。not_applicableは許可されたgateに理由を添えた場合だけ有効です'
      : '8つのreview hard gateがすべて明示的にtrueである必要があります', {category: 'schema'});
  }
  if (!reviewIssuesPass(review)) {
    throw new AppError('REVIEW_ISSUES_PRESENT', isReviewSchemaV2(review)
      ? 'pass reviewのissuesはwarningだけを含み、各issueに場面または時刻・problem・impact・evidence・fixが必要です'
      : 'pass reviewのissuesはwarningだけを含む配列である必要があります', {category: 'schema'});
  }
};

export const assertPassingNarrationReview = async (projectRoot: string, projectId: string, lock: ProjectLock): Promise<void> => {
  if (!lock.assets.some(asset => asset.voice)) return;
  let review: unknown;
  try {
    const filename = await resolveSafeAssetPath(projectRoot, `.json-video-work/${projectId}/narration-review.json`);
    review = JSON.parse(await readFile(filename, 'utf8'));
  } catch (error) {
    throw new AppError('NARRATION_REVIEW_REQUIRED', '音声の読み確認が必要です。合成入力とVOICEVOX kanaを確認し、current lockのnarration-review.jsonを保存してください', {category: 'schema', cause: error});
  }
  if (!hasPassingNarrationReview(review, projectId, lock)) {
    throw new AppError('NARRATION_REVIEW_NOT_PASSED', '音声読み確認が未完了、古いlock、または確認した音声・かなが一致しません。かな未記録の旧lockは再resolveしてください', {category: 'schema'});
  }
};

const notify = (options: CommonRenderOptions, stage: RenderProgressStage, progress: number, message: string): void => {
  options.onProgress?.({stage, progress: Math.max(0, Math.min(1, progress)), message});
};

const browserOptions = (): {browserExecutable: string} | Record<string, never> => {
  const browserExecutable = process.env.CHROME_BIN
    ?? process.env.REMOTION_BROWSER_EXECUTABLE
    ?? ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(existsSync);
  return browserExecutable ? {browserExecutable} : {};
};

const assertSafeOutputDirectory = async (projectRoot: string, outputDirectory: string): Promise<void> => {
  const lexicalRoot = path.resolve(projectRoot);
  const relative = path.relative(lexicalRoot, path.resolve(outputDirectory));
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new AppError('OUTPUT_PATH_ESCAPE', '出力先はプロジェクト内にしてください', {category: 'policy'});
  }
  const canonicalRoot = await realpath(lexicalRoot);
  const parentParts = path.dirname(relative).split(path.sep).filter((part) => part && part !== '.');
  let cursor = canonicalRoot;
  for (const part of parentParts) {
    cursor = path.join(cursor, part);
    try {
      const metadata = await lstat(cursor);
      if (metadata.isSymbolicLink()) throw new AppError('OUTPUT_SYMLINK', '出力先の親にシンボリックリンクは使用できません', {category: 'policy'});
      const canonicalCursor = await realpath(cursor);
      const fromRoot = path.relative(canonicalRoot, canonicalCursor);
      if (fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot)) {
        throw new AppError('OUTPUT_PATH_ESCAPE', '出力先の親がプロジェクト外を参照しています', {category: 'policy'});
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') break;
      throw error;
    }
  }
};

export const canonicalProjectDigest = (project: VideoProject): string => digestJson(project);
export const assertCurrentProjectLock = (project: VideoProject, lock: ProjectLock): void => {
  if (canonicalLockHash(lock) !== lock.lockHash) {
    throw new AppError('LOCK_HASH_MISMATCH', 'project.lock.jsonの自己ハッシュが一致しません。resolveをやり直してください', {category: 'schema'});
  }
  if (canonicalProjectDigest(project) !== lock.projectDigest) {
    throw new AppError('LOCK_STALE', 'project.lock.jsonが古いため、resolveをやり直してください', {category: 'schema'});
  }
};

export const representativeStoryboardFrame = (
  scene: Pick<ProjectLock['scenes'][number], 'startFrame' | 'durationInFrames'> & Partial<Pick<ProjectLock['scenes'][number], 'visual' | 'subtitleCues'>>,
  compositionDurationInFrames: number,
): number => {
  const base = representativeFrameWithoutCues(scene, compositionDurationInFrames);
  const cues = scene.subtitleCues;
  if (!cues?.length) return base;
  // Show the longest cue: it is the one most likely to overflow the subtitle box.
  const longest = cues.reduce((best, cue) => (cue.text.length > best.text.length ? cue : best));
  const first = scene.startFrame + longest.startFrame;
  const last = Math.min(scene.startFrame + Math.max(0, scene.durationInFrames - 1), scene.startFrame + longest.endFrame - 1);
  // Stay late enough in the scene for entrance and packet motion to have settled.
  return Math.min(Math.max(0, compositionDurationInFrames - 1), Math.min(last, Math.max(first, base)));
};

const representativeFrameWithoutCues = (
  scene: Pick<ProjectLock['scenes'][number], 'startFrame' | 'durationInFrames'> & Partial<Pick<ProjectLock['scenes'][number], 'visual'>>,
  compositionDurationInFrames: number,
): number => Math.min(
  Math.max(0, compositionDurationInFrames - 1),
  scene.startFrame + Math.min(
    Math.max(0, scene.durationInFrames - 1),
    scene.visual?.type === 'bullets'
      ? Math.max(12, (scene.visual.items.length - 1) * 5 + 10)
      : scene.visual?.type === 'flow' || scene.visual?.type === 'diagram' || scene.visual?.type === 'timeline' ? 40
      // The last part of a board starts within a second and settles half a second later.
      : scene.visual?.type === 'board' ? 45
      : Math.min(12, Math.max(0, Math.floor(scene.durationInFrames / 2))),
  ),
);

const readJson = async <T>(filename: string): Promise<T> => JSON.parse(await readFile(filename, 'utf8')) as T;

const defaultLockPath = (projectPath: string, project: VideoProject): string =>
  path.join(path.dirname(projectPath), '.json-video-work', project.meta.id, 'project.lock.json');

const loadInputs = async (options: CommonRenderOptions, requireLock: boolean): Promise<{project: VideoProject; lock?: ProjectLock; projectRoot: string}> => {
  const absoluteProjectPath = path.resolve(options.projectPath);
  const project = await validateProject(await readJson<unknown>(absoluteProjectPath));
  const lockFilename = options.lockPath ? path.resolve(options.lockPath) : defaultLockPath(absoluteProjectPath, project);
  let lock: ProjectLock | undefined;
  try {
    lock = await validateProjectLock(await readJson<unknown>(lockFilename));
  } catch (error) {
    if (requireLock || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (lock && canonicalLockHash(lock) !== lock.lockHash) {
    throw new AppError('LOCK_HASH_MISMATCH', 'project.lock.jsonの自己ハッシュが一致しません。resolveをやり直してください', {category: 'schema'});
  }
  if (requireLock && !lock) throw new AppError('LOCK_MISSING', `lockが見つかりません: ${lockFilename}`, {category: 'schema'});
  await claimProjectDirectory(absoluteProjectPath, project.meta.id);
  return {project, ...(lock ? {lock} : {}), projectRoot: path.dirname(absoluteProjectPath)};
};

const findEntryPoint = async (): Promise<string> => {
  const source = fileURLToPath(new URL('./entry.tsx', import.meta.url));
  const built = fileURLToPath(new URL('./entry.js', import.meta.url));
  try {
    await access(source);
    return source;
  } catch {
    return built;
  }
};

const createServeUrl = async (
  publicDirectory: string,
  options: CommonRenderOptions,
): Promise<string> => bundle({
  entryPoint: await findEntryPoint(),
  publicDir: publicDirectory,
  // NodeNext source imports use `.js` specifiers. During local/test execution
  // Remotion bundles the adjacent TypeScript sources, so map those specifiers
  // back to their authored extensions before falling through to built JS.
  webpackOverride: (configuration) => ({
    ...configuration,
    resolve: {
      ...configuration.resolve,
      extensionAlias: {
        ...configuration.resolve?.extensionAlias,
        '.js': ['.ts', '.tsx', '.js'],
      },
    },
  }),
  onProgress: (value) => notify(options, 'bundle', 0.08 + (value / 100) * 0.17, 'Remotion bundleを作成しています'),
});

const checkStoryboardImage = async (file: string) => {
  const info = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!info?.isFile() || !info.size) {
    throw new AppError('STORYBOARD_MISSING', '絵コンテの必須画像がありません: ' + path.basename(file), {category: 'schema'});
  }
};

const stageExistingStoryboard = async (
  projectRoot: string,
  project: VideoProject,
  lock: ProjectLock,
  temporaryOutput: string,
) => {
  const source = path.join(projectRoot, '.json-video-work', project.meta.id, 'storyboard', lock.lockHash);
  await assertSafeOutputDirectory(projectRoot, path.join(source, 'contact-sheet.png'));
  const files = storyboardFiles(lock);
  const destination = path.join(temporaryOutput, 'storyboard');
  await mkdir(destination);
  for (const name of files.required) {
    const file = path.join(source, name);
    await checkStoryboardImage(file);
    await copyFile(file, path.join(destination, name));
  }
  await copyFile(path.join(destination, 'contact-sheet.png'), path.join(temporaryOutput, 'contact-sheet.png'));
  return files;
};

const stageFrozenLock = async (temporaryOutput: string, lock: ProjectLock): Promise<void> => {
  // Write the validated in-memory snapshot rather than copying the source path after render.
  // This prevents a concurrent edit from changing which lock is published with the artifacts.
  await writeFile(
    path.join(temporaryOutput, 'project.lock.json'),
    `${JSON.stringify(lock, null, 2)}\n`,
    {encoding: 'utf8', flag: 'wx'},
  );
};

const renderStillWithSignal = async (
  renderOptions: Parameters<typeof renderStill>[0],
  signal?: AbortSignal,
): Promise<void> => {
  throwIfAborted(signal);
  const {cancelSignal, cancel} = makeCancelSignal();
  const abort = () => cancel();
  signal?.addEventListener('abort', abort, {once: true});
  try {
    await renderStill({...renderOptions, cancelSignal});
    throwIfAborted(signal);
  } finally {
    signal?.removeEventListener('abort', abort);
  }
};

const createTemporaryOutput = async (outputDirectory: string): Promise<string> => {
  const parent = path.dirname(outputDirectory);
  const prefix = `.${path.basename(outputDirectory)}.tmp-`;
  await mkdir(parent, {recursive: true});
  for (const name of await readdir(parent)) {
    if (name.startsWith(prefix)) await rm(path.join(parent, name), {recursive: true, force: true});
  }
  return mkdtemp(path.join(parent, prefix));
};


type StoryboardResult = RenderArtifacts & {warnings: ReturnType<typeof collectLayoutWarnings>; layoutMetrics: LayoutMetric[]; lint: LintFinding[]};

const storyboardResult = (outputDirectory: string, project: VideoProject, sceneNames: string[], contactSheetNames: string[], layoutMetrics: LayoutMetric[], scenes: ProjectLock['scenes']): StoryboardResult => ({
  outputDirectory,
  storyboard: sceneNames.map((name) => path.join(outputDirectory, name)),
  contactSheet: path.join(outputDirectory, 'contact-sheet.png'),
  contactSheets: contactSheetNames.map((name) => path.join(outputDirectory, name)),
  thumbnailPreview: path.join(outputDirectory, 'thumbnail-preview.png'),
  warnings: [...collectLayoutWarnings(project), ...(isBoardFrame(project) ? boardOverflowWarnings : blankLayoutWarnings)(layoutMetrics), ...boardPaceWarnings(scenes, project)],
  layoutMetrics,
  lint: lintProject(project),
});

/**
 * The storyboard of a lock is immutable, so a complete one is returned again
 * instead of failing: a caller that lost the job result (restarted session)
 * can re-run storyboard and still get the measured layout.
 */
const existingStoryboard = async (outputDirectory: string, project: VideoProject, lock: ProjectLock, signal?: AbortSignal): Promise<StoryboardResult | undefined> => {
  const {sceneNames, contactSheetNames, required} = storyboardFiles(lock);
  try {
    await Promise.all(required.map((name) => checkStoryboardImage(path.join(outputDirectory, name))));
  } catch {
    return undefined;
  }
  const stills = sceneNames.map((name) => path.join(outputDirectory, name));
  return storyboardResult(outputDirectory, project, sceneNames, contactSheetNames, await measureLayout(project, lock.scenes, stills, signal), lock.scenes);
};

/** @internal Atomic publication boundary shared by storyboard and final render. */
export const commitOutputDirectory = async (
  temporaryOutput: string,
  outputDirectory: string,
  signal?: AbortSignal,
): Promise<void> => {
  throwIfAborted(signal);
  await rename(temporaryOutput, outputDirectory);
  if (signal?.aborted) {
    await rm(outputDirectory, {recursive: true, force: true});
    throwIfAborted(signal);
  }
};

export const storyboardProject = async (options: CommonRenderOptions): Promise<StoryboardResult> => {
  throwIfAborted(options.signal);
  notify(options, 'prepare', 0.01, 'プロジェクトを読み込んでいます');
  const {project, lock, projectRoot} = await loadInputs(options, false);
  if (!project.outputs.storyboard) throw new AppError('OUTPUT_DISABLED', 'outputs.storyboardが無効です', {category: 'schema'});
  if (lock) assertCurrentProjectLock(project, lock);
  const outputDirectory = path.resolve(options.outputDir ?? path.join(projectRoot, '.json-video-work', project.meta.id, 'storyboard', lock?.lockHash ?? 'preview'));
  await assertSafeOutputDirectory(projectRoot, outputDirectory);
  if (options.outputDir === undefined && lock) {
    const existing = await existingStoryboard(outputDirectory, project, lock, options.signal);
    if (existing) return existing;
  }
  // The lock-less preview is a scratch picture of the current draft, so it is replaced.
  if (options.outputDir === undefined && !lock) await rm(outputDirectory, {recursive: true, force: true});
  try {
    await access(outputDirectory);
    throw new AppError('OUTPUT_EXISTS', `出力先が既に存在します: ${outputDirectory}`, {category: 'policy'});
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const staged = await stageRenderAssets(projectRoot, project, lock);
  const temporaryOutput = await createTemporaryOutput(outputDirectory);
  let committed = false;
  let browser: Awaited<ReturnType<typeof openBrowser>> | undefined;

  try {
    // One browser for every still instead of one launch per scene.
    browser = await openBrowser('chrome', browserOptions());
    const shared = {puppeteerInstance: browser};
    const inputProps: RemotionRenderInput = {project, lock: lock ?? {
      lockVersion: '1.0.0', projectDigest: '', lockHash: 'preview', generatedAt: '',
      runtime: {node: '', remotion: '', ffmpeg: '', chrome: '', font: ''}, assets: [], scenes: [], totalFrames: 1, fps: 30, credits: [], warnings: [],
    }, assetUrls: staged.assetUrls};
    const serveUrl = await createServeUrl(staged.publicDirectory, options);
    const main = await selectComposition({serveUrl, id: 'JsonVideo', inputProps, ...shared});
    const scenes = lock?.scenes.length ? lock.scenes : [];
    const storyboard: string[] = [];

    if (scenes.length) {
      for (const [index, scene] of scenes.entries()) {
        throwIfAborted(options.signal);
        const target = path.join(temporaryOutput, storyboardSceneName(index, scene.id));
        const representativeFrame = representativeStoryboardFrame(scene, main.durationInFrames);
        await renderStillWithSignal({composition: main, serveUrl, output: target, inputProps, frame: representativeFrame, imageFormat: 'png', ...shared}, options.signal);
        storyboard.push(target);
        notify(options, 'storyboard', 0.25 + ((index + 1) / scenes.length) * 0.55, `storyboard ${index + 1}/${scenes.length}`);
      }
    } else {
      const previewTarget = path.join(temporaryOutput, '001-preview.png');
      await renderStillWithSignal({composition: main, serveUrl, output: previewTarget, inputProps, frame: 0, imageFormat: 'png', ...shared}, options.signal);
      storyboard.push(previewTarget);
    }

    const contactSheetNames: string[] = [];
    const contactPages = scenes.length ? Array.from({length: Math.ceil(scenes.length / SCENES_PER_CONTACT_SHEET)}, (_, index) => scenes.slice(index * SCENES_PER_CONTACT_SHEET, (index + 1) * SCENES_PER_CONTACT_SHEET)) : [[]];
    for (const [pageIndex, pageScenes] of contactPages.entries()) {
      const name = contactSheetName(pageIndex);
      const pageInput: RemotionRenderInput = {...inputProps, lock: {...inputProps.lock, scenes: pageScenes}};
      // Remotion renders a selected composition with the props it was selected
      // with, so every contact-sheet page needs its own selection.
      const storyboardComposition = await selectComposition({serveUrl, id: 'JsonVideoStoryboard', inputProps: pageInput, ...shared});
      await renderStillWithSignal({composition: storyboardComposition, serveUrl, output: path.join(temporaryOutput, name), inputProps: pageInput, imageFormat: 'png', ...shared}, options.signal);
      contactSheetNames.push(name);
    }
    const thumbnailComposition = await selectComposition({serveUrl, id: 'JsonVideoThumbnail', inputProps, ...shared});
    const thumbnailPreviewTemp = path.join(temporaryOutput, 'thumbnail-preview.png');
    await renderStillWithSignal({composition: thumbnailComposition, serveUrl, output: thumbnailPreviewTemp, inputProps, imageFormat: 'png', ...shared}, options.signal);
    // Measured before the directory is committed, so no scratch file can end up in the storyboard.
    const layoutMetrics = scenes.length ? await measureLayout(project, scenes, storyboard, options.signal) : [];

    await commitOutputDirectory(temporaryOutput, outputDirectory, options.signal);
    committed = true;
    notify(options, 'complete', 1, 'storyboardを生成しました');
    return storyboardResult(outputDirectory, project, storyboard.map((source) => path.basename(source)), contactSheetNames, layoutMetrics, lock?.scenes ?? []);
  } finally {
    await Promise.allSettled([browser?.close({silent: false}), staged.cleanup(), ...(committed ? [] : [rm(temporaryOutput, {recursive: true, force: true})])]);
  }
};

export const renderProject = async (options: RenderProjectOptions): Promise<RenderArtifacts & {inspection: MediaInspection; warnings: ReturnType<typeof collectLayoutWarnings>}> => {
  throwIfAborted(options.signal);
  notify(options, 'prepare', 0.01, 'プロジェクトとlockを確認しています');
  const {project, lock, projectRoot} = await loadInputs(options, true);
  if (!lock) throw new AppError('LOCK_MISSING', 'lockが必要です', {category: 'schema'});
  if (!project.outputs.video) throw new AppError('OUTPUT_DISABLED', 'outputs.videoが無効です', {category: 'schema'});
  if (options.frozenLock !== false && canonicalProjectDigest(project) !== lock.projectDigest) {
    throw new AppError('LOCK_STALE', 'project.lock.jsonが古いため、resolveをやり直してください', {category: 'schema'});
  }
  await assertPassingReview(projectRoot, project.meta.id, lock.lockHash);
  await assertPassingNarrationReview(projectRoot, project.meta.id, lock);
  const runtimeMismatches = assertRuntimeMatchesLock(await collectRuntimeVersions(), lock.runtime);
  if (runtimeMismatches.length) {
    throw new AppError('RUNTIME_LOCK_MISMATCH', `render環境がlockと一致しません: ${runtimeMismatches.join('; ')}`, {category: 'dependency'});
  }

  const outputDirectory = path.resolve(options.outputDir ?? path.join(projectRoot, 'dist', project.meta.id, lock.lockHash));
  await assertSafeOutputDirectory(projectRoot, outputDirectory);
  const video = path.join(outputDirectory, 'video.mp4');
  const thumbnail = path.join(outputDirectory, 'thumbnail.png');
  try {
    await access(outputDirectory);
    throw new AppError('OUTPUT_EXISTS', `出力先が既に存在します: ${outputDirectory}`, {category: 'policy'});
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const staged = await stageRenderAssets(projectRoot, project, lock);
  const temporaryOutput = await createTemporaryOutput(outputDirectory);
  let committed = false;
  try {
    const stagedStoryboard = await stageExistingStoryboard(projectRoot, project, lock, temporaryOutput);
    const inputProps: RemotionRenderInput = {project, lock, assetUrls: staged.assetUrls};
    const serveUrl = await createServeUrl(staged.publicDirectory, options);
    const composition = await selectComposition({serveUrl, id: 'JsonVideo', inputProps, ...browserOptions()});
    if (composition.durationInFrames !== lock.totalFrames || composition.fps !== lock.fps) {
      throw new AppError(
        'RENDER_TIMELINE_MISMATCH',
        `Remotion composition (${composition.durationInFrames} frames at ${composition.fps}fps) does not match the lock (${lock.totalFrames} frames at ${lock.fps}fps)`,
        {category: 'render'},
      );
    }
    const {cancelSignal, cancel} = makeCancelSignal();
    const abort = () => cancel();
    options.signal?.addEventListener('abort', abort, {once: true});
    try {
      notify(options, 'render', 0.25, 'MP4をレンダーしています');
      await renderMedia({
        composition,
        serveUrl,
        codec: 'h264',
        audioCodec: 'aac',
        pixelFormat: 'yuv420p',
        imageFormat: 'png',
        colorSpace: 'bt709',
        crf: 18,
        x264Preset: 'medium',
        enforceAudioTrack: true,
        outputLocation: path.join(temporaryOutput, 'video.mp4'),
        inputProps,
        cancelSignal,
        ...browserOptions(),
        onProgress: ({progress}) => notify(options, 'render', 0.25 + progress * 0.58, `MP4 ${Math.round(progress * 100)}%`),
      });
    } finally {
      options.signal?.removeEventListener('abort', abort);
    }
    throwIfAborted(options.signal);

    if (project.outputs.thumbnail) {
      notify(options, 'thumbnail', 0.86, 'サムネイルを生成しています');
      const thumbnailComposition = await selectComposition({serveUrl, id: 'JsonVideoThumbnail', inputProps, ...browserOptions()});
      await renderStillWithSignal({composition: thumbnailComposition, serveUrl, output: path.join(temporaryOutput, 'thumbnail.png'), inputProps, imageFormat: 'png', ...browserOptions()}, options.signal);
    }

    notify(options, 'inspect', 0.94, '出力を検査しています');
    const inspection = await inspectOutput({mediaPath: path.join(temporaryOutput, 'video.mp4'), ...(options.signal ? {signal: options.signal} : {})});
    assertRenderedMedia(inspection, lock.totalFrames / lock.fps, lock.fps);
    const report = path.join(outputDirectory, 'render-report.json');
    await writeFile(path.join(temporaryOutput, 'render-report.json'), `${JSON.stringify({
      projectId: project.meta.id,
      projectDigest: lock.projectDigest,
      lockHash: lock.lockHash,
      runtime: lock.runtime,
      outputs: project.outputs,
      renderSettings: {codec: 'h264', audioCodec: 'aac', pixelFormat: 'yuv420p', imageFormat: 'png', colorSpace: 'bt709', crf: 18, x264Preset: 'medium'},
      inspection: {...inspection, mediaPath: video},
      warnings: collectLayoutWarnings(project),
    }, null, 2)}\n`, {encoding: 'utf8', flag: 'wx'});
    const companionPaths = await stageResolveArtifacts(project, lock, temporaryOutput);
    await stageFrozenLock(temporaryOutput, lock);
    await writeArtifactManifest(temporaryOutput, project, lock);
    await commitOutputDirectory(temporaryOutput, outputDirectory, options.signal);
    committed = true;
    notify(options, 'complete', 1, 'レンダーが完了しました');
    const storyboardDirectory = path.join(outputDirectory, 'storyboard');
    return {
      outputDirectory,
      lock: path.join(outputDirectory, 'project.lock.json'),
      video,
      ...(project.outputs.thumbnail ? {thumbnail} : {}),
      ...(companionPaths.captions ? {captions: path.join(outputDirectory, path.basename(companionPaths.captions))} : {}),
      ...(companionPaths.chapters ? {chapters: path.join(outputDirectory, path.basename(companionPaths.chapters))} : {}),
      credits: path.join(outputDirectory, path.basename(companionPaths.credits)),
      storyboard: stagedStoryboard.sceneNames.map((name) => path.join(storyboardDirectory, name)),
      contactSheet: path.join(outputDirectory, 'contact-sheet.png'),
      contactSheets: stagedStoryboard.contactSheetNames.map((name, index) => path.join(index === 0 ? outputDirectory : storyboardDirectory, name)),
      manifest: path.join(outputDirectory, 'artifact-manifest.json'),
      report,
      inspection: {...inspection, mediaPath: video},
      warnings: collectLayoutWarnings(project),
    };
  } finally {
    await Promise.allSettled([staged.cleanup(), ...(committed ? [] : [rm(temporaryOutput, {recursive: true, force: true})])]);
  }
};
