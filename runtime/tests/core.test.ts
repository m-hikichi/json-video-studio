import {mkdtemp, readFile, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {VideoProject} from '../src/shared/video-types.js';
import {atomicWrite, resolveInside} from '../src/core/fs-safe.js';
import {claimProjectDirectory, projectIdFromPath, ProjectService} from '../src/core/project.js';
import {clearSchemaCacheForTests, validateProject} from '../src/core/schema.js';
import {VoicevoxClient} from '../src/core/voicevox.js';

const roots: string[] = [];
const schemaPath = resolve(import.meta.dirname, '../../schemas/video-project.schema.json');
const examplePath = resolve(import.meta.dirname, '../../examples/minimal.video-project.json');

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(resolve(tmpdir(), 'json-video-core-'));
  roots.push(root);
  return root;
}

async function minimal(): Promise<VideoProject> {
  return JSON.parse(await readFile(examplePath, 'utf8')) as VideoProject;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  clearSchemaCacheForTests();
  await Promise.all(roots.splice(0).map((root) => rm(root, {recursive: true, force: true})));
});

describe('core project contract', () => {
  it('allows exactly one writer when publishing a new file', async () => {
    const target = resolve(await temporaryRoot(), 'project.json');
    const results = await Promise.allSettled(['one', 'two'].map((text) => atomicWrite(target, text)));
    const winner = results.findIndex((result) => result.status === 'fulfilled');
    expect(results[1 - winner]).toMatchObject({status: 'rejected', reason: {code: 'OUTPUT_EXISTS'}});
    expect(await readFile(target, 'utf8')).toBe(['one', 'two'][winner]);
  });

  it('keeps separate scripts from sharing one work directory', async () => {
    const root = await temporaryRoot();
    const claim = (name: string) => claimProjectDirectory(resolve(root, name), 'demo');
    await claim('a.json');
    await claim('a.json');
    await expect(claim('b.json')).rejects.toMatchObject({code: 'PROJECT_ID_CONFLICT'});
  });

  it.each(['my_video.json', '2026-demo.json', '動画.json', 'a'.repeat(80)])('derives a valid ID for %s', (name) => {
    expect(projectIdFromPath(name)).toMatch(/^[a-z][a-z0-9-]{0,63}$/u);
  });

  it('validates the minimal canonical example with strict Ajv', async () => {
    await expect(validateProject(await minimal(), {schemaPath})).resolves.toMatchObject({schemaVersion: '1.0.0'});
  });

  it('rejects traversal and absolute paths', async () => {
    const root = await temporaryRoot();
    await expect(resolveInside(root, '../outside.json')).rejects.toMatchObject({code: 'PATH_ESCAPE'});
    await expect(resolveInside(root, resolve(root, 'absolute.json'))).rejects.toMatchObject({code: 'UNSAFE_PATH'});
  });

  it('rejects a symlinked internal write directory', async () => {
    const root = await temporaryRoot();
    const outside = await temporaryRoot();
    await symlink(outside, resolve(root, '.json-video-work'), process.platform === 'win32' ? 'junction' : 'dir');
    const projects = new ProjectService({workspaceRoot: root, schemaPath});
    await expect(projects.create('video-project.json', await minimal())).rejects.toMatchObject({code: 'SYMLINK_ESCAPE'});
  });
});

describe('VOICEVOX client boundary', () => {
  it('allows only local endpoints and caches metadata requests', async () => {
    const root = await temporaryRoot();
    expect(() => new VoicevoxClient({baseUrl: 'https://example.com', cacheRoot: root, workspaceRoot: root}))
      .toThrowError(expect.objectContaining({code: 'VOICEVOX_URL_REJECTED'}));
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/version')) return new Response(JSON.stringify('test-1'), {status: 200});
      return new Response(JSON.stringify([{speaker_uuid: 'uuid', name: 'test', styles: [{id: 1, name: 'normal'}]}]), {status: 200});
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new VoicevoxClient({baseUrl: 'http://127.0.0.1:50021', cacheRoot: root, workspaceRoot: root});
    await client.version();
    await client.version();
    await client.speakers();
    await client.speakers();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
