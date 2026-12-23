import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {VERSION as REMOTION_VERSION} from 'remotion/version';
import {BUNDLED_FONT_FAMILY} from '../shared/video-types.js';
import {lockValidator, projectValidator, resolveSchemaPath} from './schema.js';
import {irodoriUrl, VOICE_NAMES} from './irodori.js';
import {toolVersion} from './media.js';

export interface DoctorCheck {
  name: string;
  ok: boolean;
  value?: string;
  hint?: string;
}

export interface DoctorReport {
  ok: boolean;
  checkedAt: string;
  checks: DoctorCheck[];
}

export interface DoctorOptions {
  schemaPath?: string;
  workspaceRoot?: string;
  dataRoot?: string;
}

async function capture(name: string, work: () => Promise<string>, hint: string): Promise<DoctorCheck> {
  try {
    return {name, ok: true, value: await work()};
  } catch (error) {
    return {name, ok: false, value: error instanceof Error ? error.message : String(error), hint};
  }
}

async function assertWritable(root: string): Promise<string> {
  await mkdir(root, {recursive: true});
  const temporary = await mkdtemp(resolve(root, '.json-video-doctor-'));
  try {
    const probe = resolve(temporary, 'write-test');
    await writeFile(probe, 'ok', {encoding: 'utf8', flag: 'wx'});
    if (await readFile(probe, 'utf8') !== 'ok') throw new Error('write verification failed');
    return root;
  } finally {
    await rm(temporary, {recursive: true, force: true});
  }
}

export async function doctor(options: DoctorOptions = {}): Promise<DoctorReport> {
  const workspaceRoot = resolve(options.workspaceRoot ?? process.env.JSON_VIDEO_WORKSPACE_ROOT ?? process.cwd());
  const dataRoot = resolve(options.dataRoot ?? process.env.JSON_VIDEO_DATA_ROOT ?? resolve(workspaceRoot, '.json-video-work'));
  const chrome = process.env.CHROME_BIN ?? process.env.REMOTION_BROWSER_EXECUTABLE ?? 'chromium';
  const checks = await Promise.all([
    capture('node', async () => process.version, 'Use the Docker image.'),
    capture('workspace-write', () => assertWritable(workspaceRoot), 'Check the /workspace Docker mount and permissions. On Linux, run with --user <uid>:<gid>.'),
    capture('plugin-data-write', () => assertWritable(dataRoot), 'Check the /data Docker volume. If an older version made it, remove json-video-studio-data; it only holds a cache.'),
    capture('schemas', async () => {
      const schemaPath = await resolveSchemaPath(options.schemaPath);
      await Promise.all([projectValidator(schemaPath), lockValidator(schemaPath)]);
      return `${schemaPath} (project 1.0.0 + lock 1.0.0)`;
    }, 'Set JSON_VIDEO_SCHEMA_PATH to the bundled video-project.schema.json.'),
    capture('ffmpeg', () => toolVersion(process.env.FFMPEG_PATH ?? 'ffmpeg'), 'Install FFmpeg or use the Docker image.'),
    capture('ffprobe', () => toolVersion(process.env.FFPROBE_PATH ?? 'ffprobe'), 'Install ffprobe or use the Docker image.'),
    capture('chrome', () => toolVersion(chrome, ['--version']), 'Use the image-bundled Chromium.'),
    capture('remotion', async () => REMOTION_VERSION, 'Rebuild the json-video-studio image.'),
    capture('font', () => toolVersion('fc-match', ['--format=%{family} %{version}\n', BUNDLED_FONT_FAMILY]), `Use the image-bundled ${BUNDLED_FONT_FAMILY} font.`),
    capture('irodori-tts', async () => {
      const response = await fetch(`${irodoriUrl()}/voices`, {signal: AbortSignal.timeout(5000)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const {version, voices} = await response.json() as {version: string; voices: string[]};
      const missing = Object.keys(VOICE_NAMES).filter((name) => !voices.includes(name));
      if (missing.length) throw new Error(`Missing voices: ${missing.join(', ')}`);
      return `${version} (${voices.length} voices)`;
    }, 'Start the json-video-studio-irodori container.'),
  ]);
  return {ok: checks.every((check) => check.ok), checkedAt: new Date().toISOString(), checks};
}
