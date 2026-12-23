import type {ProjectLock} from './video-types.js';

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Bind the pronunciation review to the exact synthesis inputs and audio, not just the project title. */
export function hasPassingNarrationReview(value: unknown, projectId: string, lock: ProjectLock): boolean {
  if (!record(value) || value.projectId !== projectId || value.lockHash !== lock.lockHash || value.status !== 'pass') return false;
  if (value.method !== 'recognized-phonemes' && value.method !== 'listening-and-recognized-phonemes') return false;
  if (value.listeningPerformed !== (value.method === 'listening-and-recognized-phonemes')) return false;
  if (!Array.isArray(value.unresolvedReadings) || value.unresolvedReadings.length !== 0) return false;
  if (!Array.isArray(value.evidence)) return false;
  const voices = lock.assets.filter(asset => asset.voice);
  if (value.evidence.length !== voices.length) return false;
  return voices.every(asset => {
    const matches = (value.evidence as unknown[]).filter(item => record(item) && item.assetId === asset.id);
    const item = matches[0];
    return matches.length === 1 && record(item)
      && item.readingsConfirmed === true
      && item.coverage === 'full-utterance'
      && item.sha256 === asset.sha256
      && Boolean(asset.voice?.synthesisText) && item.synthesisText === asset.voice?.synthesisText
      && Boolean(asset.voice?.heard) && item.heard === asset.voice?.heard;
  });
}
