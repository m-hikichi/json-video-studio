import {execFile} from 'node:child_process';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {promisify} from 'node:util';
import {afterEach, describe, expect, it} from 'vitest';
import {silentWav} from './support/wav.js';

const run = promisify(execFile);
const runtimeRoot = resolve(import.meta.dirname, '..');
const schemaPath = resolve(import.meta.dirname, '../../schemas/video-project.schema.json');
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, {recursive: true, force: true})));
});

describe('json-video CLI', () => {
  it('creates a project, validates a direct edit, lists speakers and synthesizes one utterance through the shared cache', async () => {
    const root = await mkdtemp(resolve(tmpdir(), 'json-video-cli-'));
    roots.push(root);
    const workspaceRoot = resolve(root, 'workspace');
    const dataRoot = resolve(root, 'data');
    await Promise.all([mkdir(workspaceRoot, {recursive: true}), mkdir(dataRoot, {recursive: true})]);

    const requests: string[] = [];
    const irodori: Server = createServer((request, response) => {
      request.resume();
      const {pathname} = new URL(request.url ?? '/', 'http://127.0.0.1');
      requests.push(pathname);
      const json = (value: unknown) => {
        response.writeHead(200, {'content-type': 'application/json'});
        response.end(JSON.stringify(value));
      };
      if (pathname === '/voices') json({version: 'test-engine', voices: ['a'.repeat(64), 'zundamon']});
      else if (pathname === '/synthesis') json({audio: silentWav().toString('base64'), sentences: [{startMs: 0, endMs: 100, heard: '/k o N n i ch i w a'}]});
      else {
        response.writeHead(404);
        response.end();
      }
    });
    await new Promise<void>((done) => irodori.listen(0, '127.0.0.1', done));
    const {port} = irodori.address() as AddressInfo;
    const cli = async <T>(...args: string[]): Promise<T> => {
      const {stdout} = await run(process.execPath, ['--import', 'tsx', 'src/cli/index.ts', ...args], {
        cwd: runtimeRoot,
        env: {...process.env, JSON_VIDEO_WORKSPACE_ROOT: workspaceRoot, JSON_VIDEO_DATA_ROOT: dataRoot, JSON_VIDEO_SCHEMA_PATH: schemaPath, JSON_VIDEO_IRODORI_URL: `http://127.0.0.1:${port}`},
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
        speakers: [{voice: 'zundamon', name: 'ずんだもん'}],
      });

      // A leading slash must stay text, never be treated as a path.
      const speech = ['speech', '--text', '/こんにちは', '--speed', '1.2'];
      const spoken = await cli<{audioPath: string; cacheKey: string}>(...speech);
      expect(spoken).toMatchObject({
        synthesisText: '/こんにちは', heard: '/k o N n i ch i w a', durationMs: 100, cacheHit: false,
        engineVersion: 'test-engine', speakerName: 'ずんだもん',
      });
      expect(spoken.audioPath).toBe(`.json-video-work/speech/${spoken.cacheKey}.wav`);
      expect((await readFile(resolve(workspaceRoot, spoken.audioPath))).equals(silentWav())).toBe(true);
      await expect(cli(...speech)).resolves.toMatchObject({cacheHit: true, audioPath: spoken.audioPath});
      expect(requests.filter((path) => path === '/synthesis')).toHaveLength(1);

      await expect(cli('inspect', spoken.audioPath)).resolves.toMatchObject({mediaPath: spoken.audioPath, audio: {channels: 1}});
      await expect(cli('inspect', 'demo')).rejects.toMatchObject({code: 2});
      await expect(cli('inspect', '../data')).rejects.toMatchObject({code: 5});

      await expect(cli(...speech, '--voice', 'metan')).rejects.toMatchObject({code: 3});
      await expect(cli(...speech, '--volume', '9')).rejects.toMatchObject({code: 2});
    } finally {
      await new Promise((done) => irodori.close(done));
    }
  }, 60_000);
});
