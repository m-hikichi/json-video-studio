import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Speaker} from '../src/shared/video-types.js';
import {digestFile} from '../src/core/fs-safe.js';
import {IrodoriClient} from '../src/core/irodori.js';
import {silentWav} from './support/wav.js';

const roots: string[] = [];
const baseUrl = 'http://127.0.0.1:8080';
const speaker: Speaker = {id: 'narrator', displayName: 'Editable project alias', voice: {provider: 'irodori', voice: 'metan', speedScale: 1.1}};
const sentences = [{startMs: 0, endMs: 100, heard: 'j e: s o N'}];

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(resolve(tmpdir(), 'json-video-irodori-'));
  roots.push(root);
  return root;
}

/** Irodori-TTS stand-in; returns the paths requested and the synthesis bodies received. */
function stubServer(): {paths: string[]; bodies: Array<Record<string, unknown>>} {
  const paths: string[] = [];
  const bodies: Array<Record<string, unknown>> = [];
  const voices = ['metan', 'tsumugi', 'zundamon'];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const {pathname} = new URL(String(input));
    paths.push(`${init?.method} ${pathname}`);
    if (pathname === '/voices') return Response.json({version: 'test-engine', voices});
    if (init?.method === 'PUT') {
      voices.push(pathname.slice('/voices/'.length));
      return Response.json({});
    }
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return Response.json({audio: silentWav().toString('base64'), sentences});
  }));
  return {paths, bodies};
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(roots.splice(0).map((root) => rm(root, {recursive: true, force: true})));
});

describe('Irodori-TTS client', () => {
  it('allows only local endpoints', async () => {
    const root = await temporaryRoot();
    expect(() => new IrodoriClient({baseUrl: 'https://example.com', cacheRoot: root, workspaceRoot: root}))
      .toThrowError(expect.objectContaining({code: 'IRODORI_URL_REJECTED'}));
  });

  it('retries a transient server response and asks for the voices once', async () => {
    const root = await temporaryRoot();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('temporarily unavailable', {status: 503}))
      .mockResolvedValueOnce(Response.json({version: 'v', voices: []}));
    vi.stubGlobal('fetch', fetchMock);
    const client = new IrodoriClient({baseUrl, cacheRoot: root, workspaceRoot: root});
    await expect(client.voices()).resolves.toMatchObject({version: 'v'});
    await client.voices();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not send a request again after it timed out', async () => {
    const root = await temporaryRoot();
    const fetchMock = vi.fn((_input: unknown, init: RequestInit) => new Promise((_, reject) => { init.signal!.addEventListener('abort', () => reject(init.signal!.reason)); }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new IrodoriClient({baseUrl, cacheRoot: root, workspaceRoot: root, timeoutMs: 20});
    await expect(client.voices()).rejects.toMatchObject({code: 'IRODORI_UNAVAILABLE'});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('synthesizes once, keys on the spoken text, and regenerates damaged cache entries', async () => {
    const root = await temporaryRoot();
    const {bodies} = stubServer();
    const client = new IrodoriClient({baseUrl, cacheRoot: root, workspaceRoot: root});
    const first = await client.synthesize('ジェーソン', speaker);
    expect(first).toMatchObject({voice: 'metan', speakerName: '四国めたん', durationMs: 100, sentences, cacheHit: false});
    expect(bodies[0]).toEqual({text: 'ジェーソン', voice: 'metan', style: '', speed: 1.1, volume: 1, seed: 0});
    expect((await client.plan('JSON', speaker)).cacheKey).not.toBe(first.cacheKey);
    await expect(client.synthesize('ジェーソン', speaker)).resolves.toMatchObject({cacheHit: true, durationMs: 100, sentences});
    expect(bodies).toHaveLength(1);

    const metadataPath = resolve(root, `${first.cacheKey}.json`);
    const metadata = await readFile(metadataPath, 'utf8');
    await writeFile(metadataPath, JSON.stringify({...JSON.parse(metadata), cacheKey: '../escaped'}));
    await expect(client.plan('ジェーソン', speaker)).resolves.toMatchObject({cacheHit: false});
    await writeFile(metadataPath, metadata);
    await writeFile(first.path, 'truncated');
    await expect(client.synthesize('ジェーソン', speaker)).resolves.toMatchObject({cacheHit: false});
    expect(bodies).toHaveLength(2);
  });

  it('speaks as zundamon by default and rejects unknown voices', async () => {
    const root = await temporaryRoot();
    stubServer();
    const client = new IrodoriClient({baseUrl, cacheRoot: root, workspaceRoot: root});
    await expect(client.plan('a', {...speaker, voice: {provider: 'irodori'}})).resolves.toMatchObject({voice: 'zundamon', speakerName: 'ずんだもん'});
    await expect(client.plan('a', {...speaker, voice: {provider: 'irodori', voice: 'nobody'}})).rejects.toMatchObject({code: 'VOICE_NOT_FOUND'});
  });

  it('registers reference audio once, under the hash of the file', async () => {
    const root = await temporaryRoot();
    const {paths, bodies} = stubServer();
    const reference = resolve(root, 'me.wav');
    await writeFile(reference, silentWav());
    const client = new IrodoriClient({baseUrl, cacheRoot: resolve(root, 'cache'), workspaceRoot: root, referencePath: async () => reference});
    const own: Speaker = {...speaker, voice: {provider: 'irodori', referenceAssetId: 'me'}};
    const voice = await digestFile(reference);
    await expect(client.synthesize('一', own)).resolves.toMatchObject({voice, speakerName: 'Editable project alias'});
    await client.synthesize('二', own);
    expect(paths.filter((path) => path.startsWith('PUT'))).toEqual([`PUT /voices/${voice}`]);
    expect(bodies.map((body) => body.voice)).toEqual([voice, voice]);
  });
});
