import {execFile} from 'node:child_process';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {promisify} from 'node:util';
import {afterEach, describe, expect, it} from 'vitest';

const run = promisify(execFile);
const runtimeRoot = resolve(import.meta.dirname, '..');
const schemaPath = resolve(import.meta.dirname, '../../schemas/video-project.schema.json');
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, {recursive: true, force: true})));
});

function silentWav(): Buffer {
  const sampleRate = 8_000;
  const dataSize = 800 * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write('WAVEfmt ', 8, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataSize, 40);
  return wav;
}

describe('json-video CLI', () => {
  it('creates a project, validates a direct edit, lists speakers and synthesizes one utterance through the shared cache', async () => {
    const root = await mkdtemp(resolve(tmpdir(), 'json-video-cli-'));
    roots.push(root);
    const workspaceRoot = resolve(root, 'workspace');
    const dataRoot = resolve(root, 'data');
    await Promise.all([mkdir(workspaceRoot, {recursive: true}), mkdir(dataRoot, {recursive: true})]);

    const speakerUuid = '11111111-2222-4333-8444-555555555555';
    const requests: string[] = [];
    const voicevox: Server = createServer((request, response) => {
      request.resume();
      const {pathname} = new URL(request.url ?? '/', 'http://127.0.0.1');
      requests.push(pathname);
      const json = (value: unknown) => {
        response.writeHead(200, {'content-type': 'application/json'});
        response.end(JSON.stringify(value));
      };
      if (pathname === '/version') json('test-engine');
      else if (pathname === '/speakers') json([{speaker_uuid: speakerUuid, name: '話者', styles: [{id: 3, name: 'ノーマル'}]}]);
      else if (pathname === '/audio_query') json({kana: "/コンニチワ'"});
      else if (pathname === '/synthesis') {
        response.writeHead(200, {'content-type': 'audio/wav'});
        setTimeout(() => response.end(silentWav()), 300);
      } else {
        response.writeHead(404);
        response.end();
      }
    });
    await new Promise<void>((done) => voicevox.listen(0, '127.0.0.1', done));
    const {port} = voicevox.address() as AddressInfo;
    const cli = async <T>(...args: string[]): Promise<T> => {
      const {stdout} = await run(process.execPath, ['--import', 'tsx', 'src/cli/index.ts', ...args], {
        cwd: runtimeRoot,
        env: {...process.env, JSON_VIDEO_WORKSPACE_ROOT: workspaceRoot, JSON_VIDEO_DATA_ROOT: dataRoot, JSON_VIDEO_SCHEMA_PATH: schemaPath, VOICEVOX_URL: `http://127.0.0.1:${port}`},
      });
      return JSON.parse(stdout) as T;
    };

    try {
      await expect(cli('init', 'demo/video-project.json', '--id', 'demo')).resolves.toMatchObject({projectId: 'demo', lockState: 'missing'});
      // The project is a plain file: it is edited directly and checked with validate.
      const projectFile = resolve(workspaceRoot, 'demo/video-project.json');
      const project = JSON.parse(await readFile(projectFile, 'utf8')) as {meta: {title: string}; unknownField?: boolean};
      project.meta.title = '直接編集した題名';
      await writeFile(projectFile, JSON.stringify(project));
      const first = await cli<{digest: string}>('validate', 'demo/video-project.json');
      expect(first).toMatchObject({valid: true, projectId: 'demo', lockState: 'missing'});
      project.unknownField = true;
      await writeFile(projectFile, JSON.stringify(project));
      await expect(cli('validate', 'demo/video-project.json')).rejects.toMatchObject({code: 2});

      await expect(cli('speakers')).resolves.toEqual({
        engineVersion: 'test-engine',
        speakers: [{speakerUuid, name: '話者', styles: [{id: 3, name: 'ノーマル'}]}],
      });

      // A leading slash must stay text, never be treated as a path.
      const speech = ['speech', '--text', '/こんにちは', '--speaker-uuid', speakerUuid, '--style-id', '3', '--speed', '1.2'];
      const results = await Promise.all([0, 1].map(() => cli<{audioPath: string; cacheKey: string; cacheHit: boolean}>(...speech)));
      expect(results.map((r) => r.cacheHit).sort()).toEqual([false, true]);
      const spoken = results.find((r) => !r.cacheHit)!;
      expect(spoken).toMatchObject({
        synthesisText: '/こんにちは', kana: "/コンニチワ'", durationMs: 100, cacheHit: false,
        engineVersion: 'test-engine', speakerName: '話者', styleName: 'ノーマル',
      });
      expect(spoken.audioPath).toBe(`.json-video-work/speech/${spoken.cacheKey}.wav`);
      expect((await readFile(resolve(workspaceRoot, spoken.audioPath))).equals(silentWav())).toBe(true);
      await expect(cli(...speech)).resolves.toMatchObject({cacheHit: true, audioPath: spoken.audioPath});
      expect(requests.filter((path) => path === '/synthesis')).toHaveLength(1);

      await expect(cli(...speech.slice(0, 4), '99999999-2222-4333-8444-555555555555', ...speech.slice(5))).rejects.toMatchObject({code: 3});
      await expect(cli(...speech, '--pitch', '9')).rejects.toMatchObject({code: 2});
    } finally {
      await new Promise((done) => voicevox.close(done));
    }
  }, 60_000);
});
