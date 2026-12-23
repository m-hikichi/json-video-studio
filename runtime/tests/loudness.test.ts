import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {runProcess} from '../src/core/process.js';
import {inspectOutput} from '../src/render/api.js';

describe('media inspection loudness', () => {
  it('reports the integrated loudness of the audio track', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'jvs-loudness-'));
    try {
      const mediaPath = path.join(directory, 'tone.mp4');
      // A quiet 3 s tone: far below the -14 LUFS that video sites play at.
      await runProcess(process.env.FFMPEG_PATH ?? 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-af', 'volume=0.05', '-c:a', 'aac', mediaPath], {timeoutMs: 60_000, category: 'render'});
      const inspection = await inspectOutput({mediaPath});
      expect(inspection.audio?.integratedLufs).toBeLessThan(-20);
      expect(inspection.audio?.integratedLufs).toBeGreaterThan(-70);
    } finally {
      await rm(directory, {recursive: true, force: true});
    }
  });
});
