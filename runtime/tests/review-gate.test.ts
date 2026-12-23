import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {defaultProject} from '../src/core/project.js';
import {resolveProject} from '../src/core/resolver.js';
import {assertPassingReview, renderProject} from '../src/render/api.js';
import {passingReviewGates} from '../src/shared/review.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, {recursive: true, force: true})));
});

describe('render review gate', () => {
  it('stops before bundling when the second contact sheet is missing', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'json-video-preflight-'));
    roots.push(root);
    const project = defaultProject();
    const section = project.sections[0]!;
    section.scenes = Array.from({length: 13}, (_, i) => ({...section.scenes[0]!, id: 'scene-' + i}));
    const projectPath = path.join(root, 'video.json');
    await writeFile(projectPath, JSON.stringify(project));
    const resolved = await resolveProject({workspaceRoot: root, projectPath: 'video.json'});
    if (resolved.dryRun) throw new Error('unexpected dry run');
    const folder = path.dirname(resolved.lockPath);
    const review = {projectId: project.meta.id, lockHash: resolved.lock.lockHash, status: 'pass'};
    await writeFile(path.join(folder, 'review.json'), JSON.stringify({...review, iteration: 1, gates: passingReviewGates(), issues: []}));
    await writeFile(path.join(folder, 'narration-review.json'), JSON.stringify({
      ...review, method: 'recognized-phonemes', listeningPerformed: false, unresolvedReadings: [], evidence: [],
    }));
    const board = path.join(folder, 'storyboard', review.lockHash);
    await mkdir(board, {recursive: true});
    const names = section.scenes.map((scene, i) => String(i + 1).padStart(3, '0') + '-' + scene.id + '.png');
    for (const name of [...names, 'contact-sheet.png', 'thumbnail-preview.png']) await writeFile(path.join(board, name), 'frame');
    const stages: string[] = [];
    await expect(renderProject({projectPath, onProgress: ({stage}) => stages.push(stage)})).rejects.toMatchObject({
      code: 'STORYBOARD_MISSING', message: expect.stringContaining('contact-sheet-002.png'),
    });
    expect(stages).not.toContain('bundle');
  });

  it('requires a pass for the exact current project and lock', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'json-video-review-gate-'));
    roots.push(root);
    const projectId = 'reviewed-video';
    const lockHash = 'a'.repeat(64);
    const reviewDirectory = path.join(root, '.json-video-work', projectId);
    await mkdir(reviewDirectory, {recursive: true});

    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_REQUIRED'});
    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash,
      iteration: 1,
      status: 'fail',
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_NOT_PASSED'});

    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash: 'b'.repeat(64),
      iteration: 1,
      status: 'pass',
      gates: passingReviewGates(),
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_LOCK_MISMATCH'});

    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash,
      iteration: 4,
      status: 'pass',
      gates: passingReviewGates(),
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_INVALID'});

    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash,
      iteration: 2,
      status: 'pass',
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_GATES_NOT_PASSED'});

    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash,
      iteration: 2,
      status: 'pass',
      gates: {...passingReviewGates(), thumbnailReadable: false},
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_GATES_NOT_PASSED'});

    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash,
      iteration: 2,
      status: 'pass',
      gates: {...passingReviewGates(), misspelledGate: true},
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_GATES_NOT_PASSED'});

    await writeFile(path.join(reviewDirectory, 'review.json'), 'null');
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_INVALID'});

    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash,
      iteration: 2,
      status: 'pass',
      gates: passingReviewGates(),
      issues: [{severity: 'error', problem: 'clipped title'}],
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_ISSUES_PRESENT'});

    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash,
      iteration: 2,
      status: 'pass',
      gates: passingReviewGates(),
      issues: [{severity: 'warning', problem: 'minor spacing difference'}],
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).rejects.toMatchObject({code: 'REVIEW_ISSUES_PRESENT'});

    await writeFile(path.join(reviewDirectory, 'review.json'), JSON.stringify({
      projectId,
      lockHash,
      iteration: 2,
      status: 'pass',
      gates: passingReviewGates(),
      issues: [{severity: 'warning', problem: 'minor spacing difference', fix: 'Increase the title gap by 4px.'}],
    }));
    await expect(assertPassingReview(root, projectId, lockHash)).resolves.toBeUndefined();
  });
});
