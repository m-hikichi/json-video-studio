import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Speaker} from '../src/shared/video-types.js';
import {digestFile} from '../src/core/fs-safe.js';
import {VoicevoxClient} from '../src/core/voicevox.js';

const roots: string[] = [];

async function temporaryRoot(prefix: string): Promise<string> {
  const root = await mkdtemp(resolve(tmpdir(), prefix));
  roots.push(root);
  return root;
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await Promise.all(roots.splice(0).map((root) => rm(root, {recursive: true, force: true})));
});

describe('VOICEVOX retry and cache resilience', () => {
  const speaker: Speaker = {
    id: 'narrator',
    displayName: 'Editable project alias',
    voice: {
      provider: 'voicevox',
      speakerUuid: 'speaker-uuid',
      styleId: 7,
      speedScale: 1.1,
      volumeScale: 0.9,
    },
  };

  it('retries a transient server response and then resolves the engine version', async () => {
    const root = await temporaryRoot('json-video-voicevox-retry-');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('temporarily unavailable', {status: 503}))
      .mockResolvedValueOnce(new Response(JSON.stringify('0.25.1'), {status: 200}));
    vi.stubGlobal('fetch', fetchMock);
    const client = new VoicevoxClient({
      baseUrl: 'http://127.0.0.1:50021',
      cacheRoot: root,
      workspaceRoot: root,
      timeoutMs: 1_000,
    });

    await expect(client.version()).resolves.toBe('0.25.1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses a verified cache entry without audio-query or synthesis requests', async () => {
    const root = await temporaryRoot('json-video-voicevox-cache-');
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/version')) return new Response(JSON.stringify('test-engine'), {status: 200});
      if (url.endsWith('/speakers')) {
        return new Response(JSON.stringify([{
          speaker_uuid: 'speaker-uuid',
          name: 'Authoritative Engine speaker',
          styles: [{id: 7, name: 'Normal'}],
        }]), {status: 200});
      }
      throw new Error(`Unexpected VOICEVOX request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new VoicevoxClient({
      baseUrl: 'http://127.0.0.1:50021',
      cacheRoot: root,
      workspaceRoot: root,
    });
    const initial = await client.plan('cache me', speaker);
    expect(initial.cacheHit).toBe(false);
    expect(initial).toMatchObject({speakerName: 'Authoritative Engine speaker', styleName: 'Normal'});
    const audioPath = resolve(root, `${initial.cacheKey}.wav`);
    const bytes = Buffer.from('RIFF-cache-test');
    await writeFile(audioPath, bytes);
    await writeFile(resolve(root, `${initial.cacheKey}.json`), JSON.stringify({
      sha256: await digestFile(audioPath),
      sizeBytes: bytes.byteLength,
      durationMs: 875,
      engineVersion: initial.engineVersion,
      cacheKey: initial.cacheKey,
      synthesisText: 'cache me',
      kana: 'キャッシュミー',
    }));

    await expect(client.plan('cache me', speaker)).resolves.toMatchObject({
      cacheHit: true,
      cacheKey: initial.cacheKey,
      durationMs: 875,
      speakerName: 'Authoritative Engine speaker',
      styleName: 'Normal',
    });
    await expect(client.synthesize('cache me', speaker)).resolves.toMatchObject({
      cacheHit: true,
      cacheKey: initial.cacheKey,
      durationMs: 875,
      path: audioPath,
      synthesisText: 'cache me',
      kana: 'キャッシュミー',
      speakerName: 'Authoritative Engine speaker',
      styleName: 'Normal',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not trust a cache sidecar that replaces the computed cache key', async () => {
    const root = await temporaryRoot('json-video-voicevox-poisoned-');
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/version')) return new Response(JSON.stringify('test-engine'), {status: 200});
      if (url.endsWith('/speakers')) {
        return new Response(JSON.stringify([{
          speaker_uuid: 'speaker-uuid',
          name: 'Authoritative Engine speaker',
          styles: [{id: 7, name: 'Normal'}],
        }]), {status: 200});
      }
      if (url.includes('/audio_query?')) return new Response('invalid poisoned cache', {status: 400});
      throw new Error(`Unexpected VOICEVOX request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new VoicevoxClient({
      baseUrl: 'http://127.0.0.1:50021',
      cacheRoot: root,
      workspaceRoot: root,
    });
    const initial = await client.plan('poison me', speaker);
    const audioPath = resolve(root, `${initial.cacheKey}.wav`);
    const bytes = Buffer.from('RIFF-poisoned-cache-test');
    await writeFile(audioPath, bytes);
    await writeFile(resolve(root, `${initial.cacheKey}.json`), JSON.stringify({
      sha256: await digestFile(audioPath),
      sizeBytes: bytes.byteLength,
      durationMs: 875,
      engineVersion: initial.engineVersion,
      cacheKey: '../escaped',
    }));

    await expect(client.synthesize('poison me', speaker)).rejects.toMatchObject({code: 'VOICEVOX_REQUEST_FAILED'});
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/audio_query?'))).toBe(true);
  });
});
