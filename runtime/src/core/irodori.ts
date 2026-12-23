import {mkdir, mkdtemp, readFile, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import type {IrodoriVoice, Speaker} from '../shared/video-types.js';
import {AppError, throwIfAborted} from './errors.js';
import {atomicWrite, atomicWriteJson, digestFile, digestJson, ensureSafeDirectory, readJson, relativePortable, resolveInside} from './fs-safe.js';
import {probeMedia} from './media.js';
import {runProcess} from './process.js';

export const DEFAULT_VOICE = 'zundamon';
/** Voices bundled in the Irodori-TTS image; their reference clips are VOICEVOX audio, which must be credited. */
export const VOICE_NAMES: Readonly<Record<string, string>> = {zundamon: 'ずんだもん', metan: '四国めたん', tsumugi: '春日部つむぎ'};

export interface SpokenSentence {startMs: number; endMs: number; heard: string}

interface VoiceCacheMetadata {
  sha256: string;
  sizeBytes: number;
  durationMs: number;
  engineVersion: string;
  cacheKey: string;
  synthesisText: string;
  sentences: SpokenSentence[];
}

export interface VoiceSynthesisPlan {
  engineVersion: string;
  /** Bundled voice id, or the SHA-256 of the reference audio. */
  voice: string;
  speakerName: string;
  cacheKey: string;
  cacheHit: boolean;
  durationMs?: number;
}

export interface SynthesizedVoice extends Omit<VoiceCacheMetadata, 'synthesisText'> {
  voice: string;
  speakerName: string;
  path: string;
  relativePath: string;
  cacheHit: boolean;
}

export interface IrodoriClientOptions {
  baseUrl?: string;
  cacheRoot: string;
  workspaceRoot: string;
  timeoutMs?: number;
  /** Absolute path of an audio asset used as reference audio. */
  referencePath?: (assetId: string) => Promise<string>;
}

export function irodoriUrl(value = process.env.JSON_VIDEO_IRODORI_URL ?? 'http://irodori:8080'): string {
  const parsed = new URL(value);
  if (parsed.protocol !== 'http:' || !['irodori', 'localhost', '127.0.0.1', '::1', 'host.docker.internal'].includes(parsed.hostname)) {
    throw new AppError('IRODORI_URL_REJECTED', `Irodori-TTS URL must use a trusted local host: ${value}`, {category: 'policy'});
  }
  return value.replace(/\/$/u, '');
}

function validSentences(value: unknown): value is SpokenSentence[] {
  return Array.isArray(value) && value.length > 0 && value.every((item: Partial<SpokenSentence> | null) => typeof item?.heard === 'string'
    && Number.isFinite(item.startMs) && Number.isFinite(item.endMs) && item.endMs! >= item.startMs!);
}

function validMetadata(value: Partial<VoiceCacheMetadata> | null, expected: {engineVersion: string; cacheKey: string; text: string}): value is VoiceCacheMetadata {
  return typeof value?.sha256 === 'string' && /^[a-f0-9]{64}$/u.test(value.sha256)
    && Number.isSafeInteger(value.sizeBytes) && value.sizeBytes! > 0
    && Number.isFinite(value.durationMs) && value.durationMs! > 0
    && value.engineVersion === expected.engineVersion
    && value.cacheKey === expected.cacheKey
    && value.synthesisText === expected.text
    && validSentences(value.sentences);
}

/** Every parameter that changes the audio, with its default filled in. */
export function voiceParameters(speaker: Speaker): Required<Pick<IrodoriVoice, 'speedScale' | 'volumeScale' | 'seed'>> & {style: string} {
  const voice = speaker.voice;
  return {
    style: voice?.style ?? '',
    speedScale: voice?.speedScale ?? speaker.speed ?? 1,
    volumeScale: voice?.volumeScale ?? speaker.volume ?? 1,
    seed: voice?.seed ?? 0,
  };
}

export class IrodoriClient {
  private readonly baseUrl: string;
  private readonly cacheRoot: string;
  private readonly workspaceRoot: string;
  private readonly timeoutMs: number;
  private readonly referencePath: IrodoriClientOptions['referencePath'];
  private voicesPromise?: Promise<{version: string; voices: string[]}>;

  constructor(options: IrodoriClientOptions) {
    this.baseUrl = irodoriUrl(options.baseUrl);
    this.cacheRoot = options.cacheRoot;
    this.workspaceRoot = options.workspaceRoot;
    // Synthesis runs on the CPU, and requests wait for the one before them.
    this.timeoutMs = options.timeoutMs ?? 600_000;
    this.referencePath = options.referencePath;
  }

  async voices(signal?: AbortSignal): Promise<{version: string; voices: string[]}> {
    this.voicesPromise ??= this.request('/voices', {method: 'GET'}, signal).then(async (response) => await response.json() as {version: string; voices: string[]});
    try {
      return await this.voicesPromise;
    } catch (error) {
      this.voicesPromise = undefined;
      throw error;
    }
  }

  async synthesize(text: string, speaker: Speaker, signal?: AbortSignal): Promise<SynthesizedVoice> {
    const plan = await this.plan(text, speaker, signal);
    const {engineVersion, cacheKey, voice, speakerName} = plan;
    const {audioPath, metadataPath} = await this.cachePaths(cacheKey, true);
    const result = (metadata: VoiceCacheMetadata, cacheHit: boolean): SynthesizedVoice => ({
      sha256: metadata.sha256, sizeBytes: metadata.sizeBytes, durationMs: metadata.durationMs, sentences: metadata.sentences,
      engineVersion, cacheKey, voice, speakerName, path: audioPath, relativePath: relativePortable(this.workspaceRoot, audioPath), cacheHit,
    });
    const cached = await this.cached(audioPath, metadataPath, {engineVersion, cacheKey, text});
    if (cached) return result(cached, true);

    if (speaker.voice?.referenceAssetId) await this.registerReference(speaker.voice.referenceAssetId, voice, signal);
    const {style, speedScale, volumeScale, seed} = voiceParameters(speaker);
    const response = await this.request('/synthesis', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({text, voice, style, speed: speedScale, volume: volumeScale, seed}),
    }, signal);
    const spoken = await response.json() as {audio?: unknown; sentences?: unknown};
    const bytes = Buffer.from(typeof spoken.audio === 'string' ? spoken.audio : '', 'base64');
    if (bytes.byteLength === 0 || !validSentences(spoken.sentences)) {
      throw new AppError('IRODORI_INVALID_AUDIO', 'Irodori-TTS returned no usable audio.', {category: 'dependency', retryable: true});
    }
    await atomicWrite(audioPath, bytes, {overwrite: true});
    const media = await probeMedia(audioPath, signal === undefined ? {} : {signal});
    if (media.durationMs === undefined) {
      throw new AppError('IRODORI_AUDIO_DURATION_MISSING', 'Generated WAV has no measurable duration.', {category: 'dependency'});
    }
    const metadata: VoiceCacheMetadata = {
      sha256: await digestFile(audioPath), sizeBytes: bytes.byteLength, durationMs: media.durationMs,
      engineVersion, cacheKey, synthesisText: text, sentences: spoken.sentences,
    };
    await atomicWriteJson(metadataPath, metadata, {overwrite: true});
    return result(metadata, false);
  }

  async plan(text: string, speaker: Speaker, signal?: AbortSignal): Promise<VoiceSynthesisPlan> {
    throwIfAborted(signal);
    if (!speaker.voice) throw new AppError('VOICE_NOT_CONFIGURED', `Speaker ${speaker.id} has no Irodori-TTS voice.`, {category: 'schema'});
    const {version: engineVersion, voices} = await this.voices(signal);
    const {referenceAssetId} = speaker.voice;
    const voice = referenceAssetId ? await digestFile(await this.reference(referenceAssetId)) : speaker.voice.voice ?? DEFAULT_VOICE;
    if (!referenceAssetId && !voices.includes(voice)) {
      throw new AppError('VOICE_NOT_FOUND', `Irodori-TTS has no voice named ${voice}.`, {
        category: 'dependency',
        hint: `Available voices: ${voices.join(', ')}. For another voice, set referenceAssetId to an audio asset.`,
      });
    }
    const cacheKey = digestJson({text, voice, engineVersion, ...voiceParameters(speaker)});
    const {audioPath, metadataPath} = await this.cachePaths(cacheKey, false);
    const cached = await this.cached(audioPath, metadataPath, {engineVersion, cacheKey, text});
    return {
      engineVersion, voice, cacheKey, cacheHit: cached !== undefined,
      speakerName: referenceAssetId ? speaker.displayName : VOICE_NAMES[voice] ?? voice,
      ...(cached ? {durationMs: cached.durationMs} : {}),
    };
  }

  private async cached(audioPath: string, metadataPath: string, expected: {engineVersion: string; cacheKey: string; text: string}): Promise<VoiceCacheMetadata | undefined> {
    try {
      const metadata = await readJson<Partial<VoiceCacheMetadata> | null>(metadataPath);
      if (validMetadata(metadata, expected) && (await stat(audioPath)).size === metadata.sizeBytes && await digestFile(audioPath) === metadata.sha256) return metadata;
    } catch {
      // A missing or corrupt cache entry is a miss.
    }
    return undefined;
  }

  private async cachePaths(cacheKey: string, create: boolean): Promise<{audioPath: string; metadataPath: string}> {
    if (create) await mkdir(this.cacheRoot, {recursive: true});
    const cacheRelative = relativePortable(this.workspaceRoot, this.cacheRoot);
    const inside = cacheRelative !== '..' && !cacheRelative.startsWith('../') && !cacheRelative.startsWith('/');
    if (!create || !inside) return {audioPath: resolve(this.cacheRoot, `${cacheKey}.wav`), metadataPath: resolve(this.cacheRoot, `${cacheKey}.json`)};
    // A cache inside the workspace must not be reached through a symlink.
    const prefix = cacheRelative === '' ? '' : `${cacheRelative}/`;
    if (prefix) await ensureSafeDirectory(this.workspaceRoot, cacheRelative);
    return {
      audioPath: await resolveInside(this.workspaceRoot, `${prefix}${cacheKey}.wav`),
      metadataPath: await resolveInside(this.workspaceRoot, `${prefix}${cacheKey}.json`),
    };
  }

  private async reference(assetId: string): Promise<string> {
    if (!this.referencePath) throw new AppError('VOICE_REFERENCE_UNAVAILABLE', `Reference audio ${assetId} needs a project.`, {category: 'schema'});
    return this.referencePath(assetId);
  }

  private async registerReference(assetId: string, voice: string, signal?: AbortSignal): Promise<void> {
    if ((await this.voices(signal)).voices.includes(voice)) return;
    const directory = await mkdtemp(resolve(tmpdir(), 'json-video-reference-'));
    try {
      const wav = resolve(directory, 'reference.wav');
      // Two minutes is the longest reference the model takes.
      await runProcess(process.env.FFMPEG_PATH ?? 'ffmpeg', ['-v', 'error', '-i', await this.reference(assetId), '-vn', '-ac', '1', '-ar', '48000', '-t', '120', '-c:a', 'pcm_s16le', wav], signal === undefined ? {} : {signal});
      await this.request(`/voices/${voice}`, {method: 'PUT', headers: {'content-type': 'audio/wav'}, body: await readFile(wav)}, signal);
    } finally {
      await rm(directory, {recursive: true, force: true});
    }
    this.voicesPromise = undefined;
  }

  private async request(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      throwIfAborted(signal);
      const timeout = AbortSignal.timeout(this.timeoutMs);
      try {
        const response = await fetch(`${this.baseUrl}${path}`, {...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout});
        if (response.ok) return response;
        const detail = (await response.text()).slice(0, 1000);
        const retryable = response.status === 429 || response.status >= 500;
        if (!retryable || attempt === 2) {
          throw new AppError('IRODORI_REQUEST_FAILED', `Irodori-TTS returned HTTP ${response.status}: ${detail}`, {category: 'dependency', retryable});
        }
      } catch (error) {
        throwIfAborted(signal);
        if (error instanceof AppError) throw error;
        if (attempt === 2) {
          throw new AppError('IRODORI_UNAVAILABLE', `Unable to reach Irodori-TTS at ${this.baseUrl}.`, {
            category: 'dependency',
            hint: 'Start the json-video-studio-irodori container and retry.',
            retryable: true,
            cause: error,
          });
        }
      }
      await new Promise((done) => setTimeout(done, 200 * (attempt + 1)));
    }
  }
}
