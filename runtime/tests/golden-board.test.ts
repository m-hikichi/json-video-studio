import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {resolveProject} from '../src/core/resolver.js';
import {storyboardProject} from '../src/render/api.js';
import {comparePngs} from './support/png-compare.js';
import {silentWav} from './support/wav.js';

// The chapter card and the finished board of the default frame, without and
// with characters. JSON_VIDEO_UPDATE_GOLDEN=1 rewrites the images instead.
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, {recursive: true, force: true})));
});

describe('board frame golden frames', () => {
  it.each([
    {characters: false, names: ['board-001-card.png', 'board-002-board.png']},
    {characters: true, names: ['board-003-card-characters.png', 'board-004-board-characters.png']},
  ])('renders the board example within the golden tolerance (characters: $characters)', async ({characters, names}) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'json-video-board-'));
    roots.push(root);
    const project = JSON.parse(await readFile(path.resolve(import.meta.dirname, '..', '..', 'examples', 'board.video-project.json'), 'utf8'));
    const [card, , , board] = project.sections[0].scenes;
    project.sections[0].scenes = [card, board];
    if (characters) {
      // Any picture will do: the real characters may not be redistributed.
      await mkdir(path.join(root, 'assets'));
      await copyFile(path.resolve(import.meta.dirname, 'fixtures', 'all-templates-media.png'), path.join(root, 'assets', 'picture.png'));
      await writeFile(path.join(root, 'assets', 'silence.wav'), silentWav(2_000));
      const rights = {status: 'owned', author: 'test', source: 'test'};
      project.theme.frame.characters = 'sides';
      project.assets = [
        {id: 'picture', type: 'image', path: 'assets/picture.png', rights},
        {id: 'silence', type: 'audio', path: 'assets/silence.wav', rights},
      ];
      project.speakers = ['zundamon', 'metan'].map((id) => ({id, displayName: id, voice: {provider: 'irodori', voice: id}, character: {assetId: 'picture'}}));
      // Only a scene with audio may name its speaker, and the face needs one.
      for (const [index, scene] of [card, board].entries()) {
        delete scene.durationMs;
        Object.assign(scene, {audioAssetId: 'silence', speakerId: ['zundamon', 'metan'][index]});
      }
    }
    const projectPath = path.join(root, 'video-project.json');
    await writeFile(projectPath, JSON.stringify(project));
    const resolved = await resolveProject({
      projectPath: 'video-project.json',
      workspaceRoot: root,
      cacheRoot: path.join(root, 'cache'),
      ...(process.env.JSON_VIDEO_SCHEMA_PATH ? {schemaPath: process.env.JSON_VIDEO_SCHEMA_PATH} : {}),
    });
    if (resolved.dryRun) throw new Error('Golden resolve unexpectedly ran as dry-run.');
    const result = await storyboardProject({projectPath, lockPath: resolved.lockPath, outputDir: path.join(root, '.json-video-work', 'golden')});
    expect(result.storyboard).toHaveLength(names.length);
    for (const [index, name] of names.entries()) {
      const golden = path.resolve(import.meta.dirname, 'fixtures', 'golden', name);
      if (process.env.JSON_VIDEO_UPDATE_GOLDEN === '1') await copyFile(result.storyboard![index]!, golden);
      const comparison = await comparePngs(result.storyboard![index]!, golden);
      expect(comparison.sameSize, `${name} dimensions`).toBe(true);
      expect(comparison.meanAbsoluteError, `${name} mean pixel error`).toBeLessThanOrEqual(0.75);
      expect(comparison.changedPixelRatio, `${name} changed pixel ratio`).toBeLessThanOrEqual(0.015);
    }
  }, 300_000);
});
