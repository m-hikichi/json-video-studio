import {basename, dirname, resolve} from 'node:path';
import type {ProjectEnvelope} from '../shared/contracts.js';
import {BUNDLED_FONT_FAMILY, type ProjectLock, type VideoProject} from '../shared/video-types.js';
import {atomicWriteJson, digestJson, ensureSafeDirectory, readJson, resolveInside} from './fs-safe.js';
import {validateProject, validateProjectLock} from './schema.js';

export interface ProjectServiceOptions {
  workspaceRoot: string;
  schemaPath?: string;
}

export function defaultProject(id = 'my-video', title = 'はじめての動画'): VideoProject {
  return {
    schemaVersion: '1.0.0',
    meta: {id, title, description: '', language: 'ja-JP'},
    canvas: {preset: 'youtube-1080p', fps: 30},
    theme: {
      backgroundColor: '#101827',
      foregroundColor: '#f8fafc',
      accentColor: '#38bdf8',
      fontFamily: BUNDLED_FONT_FAMILY,
      spacing: 'comfortable',
      subtitleStyle: {fontSize: 52, maxLines: 2, backgroundColor: '#000000cc', color: '#ffffff'},
    },
    assets: [],
    speakers: [],
    sections: [{
      id: 'intro',
      title: 'イントロ',
      scenes: [{
        id: 'intro-1',
        durationMs: 3000,
        visual: {type: 'title', title, subtitle: 'JSON Video Studio'},
      }],
    }],
    thumbnail: {textLines: [title], layout: 'center'},
    outputs: {video: true, captions: true, chapters: true, thumbnail: true, storyboard: true},
    policies: {allowUnknownRights: false, maxDurationMinutes: 30},
  };
}

export class ProjectService {
  readonly workspaceRoot: string;
  readonly schemaPath?: string;
  readonly workRoot: string;

  constructor(options: ProjectServiceOptions) {
    this.workspaceRoot = resolve(options.workspaceRoot);
    this.schemaPath = options.schemaPath;
    this.workRoot = resolve(this.workspaceRoot, '.json-video-work');
  }

  async initialize(): Promise<void> {
    await ensureSafeDirectory(this.workspaceRoot, '.json-video-work');
  }

  async projectPath(input: string, mustExist = true): Promise<string> {
    return resolveInside(this.workspaceRoot, input, {mustExist});
  }

  async create(
    input: string,
    initial: unknown = defaultProject(basename(input, '.json')),
  ): Promise<ProjectEnvelope<VideoProject>> {
    await this.initialize();
    const path = await this.projectPath(input, false);
    const project = await validateProject(initial, this.schemaPath === undefined ? {} : {schemaPath: this.schemaPath});
    await atomicWriteJson(path, project);
    return {project, digest: digestJson(project), lockState: 'missing'};
  }

  async get(input: string): Promise<ProjectEnvelope<VideoProject>> {
    const path = await this.projectPath(input, true);
    const project = await validateProject(
      await readJson<unknown>(path),
      this.schemaPath === undefined ? {} : {schemaPath: this.schemaPath},
    );
    const digest = digestJson(project);
    return {project, digest, lockState: await this.lockState(path, project, digest)};
  }

  lockPath(projectPath: string, projectId: string): string {
    return resolve(dirname(projectPath), '.json-video-work', projectId, 'project.lock.json');
  }

  async safeLockPath(projectPath: string, projectId: string, mustExist: boolean): Promise<string> {
    const root = dirname(projectPath);
    return resolveInside(root, `.json-video-work/${projectId}/project.lock.json`, {mustExist});
  }

  private async lockState(path: string, project: VideoProject, digest: string): Promise<'missing' | 'current' | 'stale'> {
    try {
      const lock = await validateProjectLock(await readJson<unknown>(await this.safeLockPath(path, project.meta.id, true)), {
        projectSchemaPath: this.schemaPath,
      });
      const selfHash = digestJson({...lock, lockHash: '', generatedAt: ''});
      return lock.projectDigest === digest && lock.lockHash === selfHash ? 'current' : 'stale';
    } catch {
      return 'missing';
    }
  }
}
