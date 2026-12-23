import {readFile} from 'node:fs/promises';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {describe, expect, it, vi} from 'vitest';
import {validateProject} from '../src/core/schema.js';
import {boardPaceWarnings, sceneContinuity} from '../src/render/layout.js';
import {BoardBody, thumbnailFontSize} from '../src/render/board.js';
import type {ResolvedScene, VideoProject} from '../src/shared/video-types.js';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (original) => ({...await original<typeof import('remotion')>(), useCurrentFrame: () => clock.frame, Img: 'img'}));

const board = (show: number, extra: object = {}) => ({type: 'board', title: '台本が動画になる', mark: '動画', show, rows: [[{kind: 'icon', icon: 'file', label: '台本', id: 'a'}, {kind: 'arrow', step: 1}, {kind: 'card', title: '完成', step: 1}]], ...extra});
const project = async (visual: object, style = 'board'): Promise<Record<string, any>> => {
  const value = JSON.parse(await readFile(new URL('../../examples/dialogue.video-project.json', import.meta.url), 'utf8'));
  value.theme.frame = {style};
  value.speakers.push({...value.speakers[0], id: 'partner', displayName: '聞き手'});
  value.sections = [{id: 's', title: '章', scenes: [
    {id: 'one', speakerId: 'narrator', text: '台本です。', visual: board(0)},
    {id: 'two', speakerId: 'partner', text: '完成ですね。', visual},
  ]}];
  return value;
};
const scene = (value: Record<string, any>, index: number): ResolvedScene => ({...value.sections[0].scenes[index], sectionId: 's', startFrame: 0, durationInFrames: 60, audioDurationMs: 0, subtitleText: '字幕'}) as unknown as ResolvedScene;

describe('board frame', () => {
  it('accepts one or two narrators and rejects broken boards', async () => {
    await expect(validateProject(await project(board(1)))).resolves.toBeTruthy();
    await expect(validateProject(await project(board(1, {mark: '別の語'})))).rejects.toMatchObject({code: 'EMPHASIS_NOT_FOUND'});
    await expect(validateProject(await project(board(1, {focus: ['nope']})))).rejects.toMatchObject({code: 'FOCUS_NOT_FOUND'});
    await expect(validateProject(await project(board(1), 'deck'))).rejects.toMatchObject({code: 'BOARD_VISUAL_MISMATCH'});
    await expect(validateProject(await project({type: 'statement', text: 'x'}))).rejects.toMatchObject({code: 'BOARD_VISUAL_MISMATCH'});
  });

  it('keeps the board while parts are added', async () => {
    const value = await project(board(1));
    expect(sceneContinuity([scene(value, 0), scene(value, 1)])[1]?.fromPrevious).toBe(true);
  });

  it('hides parts that are not due and outlines each narrator differently', async () => {
    const value = await project(board(1));
    const html = (index: number) => renderToStaticMarkup(createElement(BoardBody, {scene: scene(value, index), project: value as unknown as VideoProject, assetUrls: {}, staticPreview: true, continuing: false, fade: 1, showSubtitle: true, frame: 0}));
    expect(html(0).match(/visibility:hidden/gu)).toHaveLength(2);
    expect(html(1)).not.toContain('visibility:hidden');
    expect(html(0)).toContain('0 #1B5270');
    expect(html(1)).toContain('0 #B63A08');
  });

  it('draws arrows open and grows bars only when they arrive', async () => {
    const value = await project({...board(1), rows: [[{kind: 'arrow'}], [{kind: 'bars', items: [{label: 'a', value: 0.5, text: '5', step: 1}]}]]});
    value.sections[0].scenes[0].visual = {...value.sections[0].scenes[1].visual, show: 0};
    const at = (frame: number) => {
      clock.frame = frame;
      return renderToStaticMarkup(createElement(BoardBody, {scene: scene(value, 1), project: value as unknown as VideoProject, assetUrls: {}, staticPreview: false, continuing: true, previousVisual: scene(value, 0).visual, fade: 1, showSubtitle: true, frame}));
    };
    expect(at(0)).toContain('width:0;height:74px');
    expect(at(0)).toContain('inset(-10px 0% -10px 0)');
    expect(at(60)).toContain('width:380px;height:74px');
  });

  it('swaps a picture in place while the heading stays', async () => {
    const picture = (assetId: string, title: string) => ({type: 'board', title, show: 0, rows: [[{kind: 'image', assetId}]]});
    const value = await project(picture('b', '同じ'));
    clock.frame = 0;
    const from = (title: string) => renderToStaticMarkup(createElement(BoardBody, {scene: scene(value, 1), project: value as unknown as VideoProject, assetUrls: {b: '/b.png'}, staticPreview: false, continuing: false, previousVisual: picture('a', title) as never, fade: 1, showSubtitle: true, frame: 0}));
    expect(from('同じ')).not.toContain('scale(0.72');
    expect(from('別')).toContain('scale(0.72');
    expect(from('別')).toContain('border:4px solid');
    value.sections[0].scenes[1].visual.rows[0][0].frame = false;
    await expect(validateProject({...value, assets: [{id: 'b', type: 'image', path: 'assets/b.png', rights: {status: 'owned', author: 'a', source: 's'}}]})).resolves.toBeTruthy();
    expect(from('別')).not.toContain('border:4px solid');
  });

  it('reports boards that stay too long, stand still or point at nothing yet', async () => {
    const value = await project(board(1));
    const paced = (seconds: number[], visuals: object[], assets: object[] = []) => boardPaceWarnings(visuals.map((visual, index) => ({...scene(value, 0), id: `s${index}`, visual, durationInFrames: seconds[index]! * 30})) as unknown as ResolvedScene[], {canvas: {fps: 30}, assets} as unknown as VideoProject).map((item) => `${item.sceneId} ${item.message.slice(0, 4)}`);
    expect(paced([9, 9], [board(0), board(1)])).toEqual([]);
    expect(paced([6, 6], [board(0), board(0)])).toEqual(['s0 画面が約']);
    expect(paced([9, 9, 9, 9], [0, 1, 2, 3].map((show) => board(show)))).toEqual(['s0 この板は']);
    expect(paced([12], [board(0, {rows: [[{kind: 'image', assetId: 'clip'}]]})], [{id: 'clip', type: 'video'}])).toEqual([]);
    const early = board(0, {rows: [[{kind: 'icon', icon: 'file', label: '台本'}, {kind: 'arrow'}, {kind: 'card', title: '完成', step: 1}]]});
    expect(paced([5], [early])).toEqual(['s0 矢印の先']);
  });

  it('shrinks a long thumbnail line instead of cutting it off', () => {
    expect(thumbnailFontSize('短い題名', 150)).toBe(150);
    expect(thumbnailFontSize('あ'.repeat(40), 150)).toBe(29);
  });

  it('shows, swaps and hides the speakers\' characters', async () => {
    const value = await project(board(1));
    const asset = (id: string) => ({id, type: 'image', path: `assets/${id}.png`, rights: {status: 'owned', author: 'a', source: 's'}});
    value.assets = ['left', 'left-open', 'right'].map(asset);
    value.theme.frame.characters = 'sides';
    await expect(validateProject(value)).rejects.toMatchObject({code: 'CHARACTER_MISSING'});
    value.speakers[0].character = {assetId: 'left', speakingAssetId: 'left-open'};
    value.speakers[1].character = {assetId: 'right'};
    await expect(validateProject(value)).resolves.toBeTruthy();
    const at = (frame: number) => renderToStaticMarkup(createElement(BoardBody, {scene: scene(value, 0), project: value as unknown as VideoProject, assetUrls: {left: '/L.png', 'left-open': '/O.png', right: '/R.png'}, staticPreview: false, continuing: false, fade: 1, showSubtitle: true, speaking: true, frame}));
    expect(at(0)).toContain('/O.png');
    expect(at(6)).toContain('/L.png');
    expect(at(6)).not.toContain('/R.png');
    const drawn = value.sections[0].scenes[0].visual;
    value.sections[0].scenes[0].visual = {type: 'title', title: '題名'};
    expect(at(0)).toMatch(/\/O\.png[\s\S]*\/R\.png/u);
    value.sections[0].scenes[0].visual = drawn;
    value.theme.frame.characters = 'none';
    expect(at(0)).not.toMatch(/\/[LOR]\.png/u);
    value.theme.frame = {style: 'deck', characters: 'sides'};
    value.sections[0].scenes.forEach((item: {visual: object}) => { item.visual = {type: 'statement', text: 'x'}; });
    await expect(validateProject(value)).rejects.toMatchObject({code: 'CHARACTERS_NEED_BOARD'});
  });
});
