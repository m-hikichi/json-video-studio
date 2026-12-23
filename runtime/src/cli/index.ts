#!/usr/bin/env node
import {Command, CommanderError} from 'commander';
import {basename, resolve} from 'node:path';
import {stat} from 'node:fs/promises';
import {AppError, asAppError} from '../core/errors.js';
import {doctor} from '../core/doctor.js';
import {readJson, resolveInside} from '../core/fs-safe.js';
import {defaultProject, ProjectService} from '../core/project.js';
import {resolveProject} from '../core/resolver.js';
import {INSPECTION_TEXT_KEYS, portableWorkspaceResult, RENDER_TEXT_KEYS, RuntimeService, STORYBOARD_TEXT_KEYS} from '../core/runtime.js';
import {inspectArtifactOutput, inspectOutput, renderProject, storyboardProject} from '../render/api.js';
import type {VideoProject} from '../shared/video-types.js';

interface GlobalOptions {
  workspace: string;
  schema?: string;
}

function globalOptions(command: Command): GlobalOptions {
  const options = command.optsWithGlobals<GlobalOptions>();
  return {...options, schema: process.env.JSON_VIDEO_SCHEMA_PATH};
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function progress(event: {progress: number; message: string}): void {
  process.stderr.write(`[${Math.round(event.progress * 100)}%] ${event.message}\n`);
}

function workspace(options: GlobalOptions): string {
  return resolve(options.workspace || process.env.JSON_VIDEO_WORKSPACE_ROOT || process.cwd());
}

function runtime(options: GlobalOptions): RuntimeService {
  return new RuntimeService({
    workspaceRoot: workspace(options),
    ...(process.env.JSON_VIDEO_DATA_ROOT === undefined ? {} : {dataRoot: process.env.JSON_VIDEO_DATA_ROOT}),
    ...(options.schema === undefined ? {} : {schemaPath: options.schema}),
  });
}

function service(options: GlobalOptions): ProjectService {
  return new ProjectService({
    workspaceRoot: workspace(options),
    ...(options.schema === undefined ? {} : {schemaPath: options.schema}),
  });
}

const program = new Command()
  .name('json-video')
  .description('JSON Video Studio CLI')
  .option('-w, --workspace <directory>', 'workspace root', process.env.JSON_VIDEO_WORKSPACE_ROOT ?? process.cwd())
  .showHelpAfterError()
  .exitOverride();

program.command('init')
  .description('create a starter video-project.json')
  .argument('[project]', 'project path', 'video-project.json')
  .option('--id <id>', 'project id')
  .option('--title <title>', 'project title', 'はじめての動画')
  .action(async (projectPath: string, local: {id?: string; title: string}, command: Command) => {
    const options = globalOptions(command);
    const id = local.id ?? basename(projectPath, '.json').replace(/[^a-zA-Z0-9_-]+/gu, '-').toLowerCase();
    const {digest, lockState} = await service(options).create(projectPath, defaultProject(id || 'my-video', local.title));
    print({created: projectPath, projectId: id || 'my-video', digest, lockState});
  });

program.command('doctor')
  .description('check runtime dependencies')
  .action(async (_local: unknown, command: Command) => {
    const options = globalOptions(command);
    const report = await doctor({
      workspaceRoot: workspace(options),
      dataRoot: process.env.JSON_VIDEO_DATA_ROOT,
      ...(options.schema === undefined ? {} : {schemaPath: options.schema}),
    });
    print(report);
    if (!report.ok) process.exitCode = 3;
  });

program.command('validate')
  .description('validate a project')
  .argument('[project]', 'project path', 'video-project.json')
  .action(async (projectPath: string, _local: unknown, command: Command) => {
    const {project, digest, lockState} = await service(globalOptions(command)).get(projectPath);
    print({valid: true, projectId: project.meta.id, digest, lockState});
  });

program.command('lint')
  .description('report advisory quality findings (subtitle size, repeated text, uniform layouts, brief)')
  .argument('[project]', 'project path', 'video-project.json')
  .action(async (projectPath: string, _local: unknown, command: Command) => {
    print(await runtime(globalOptions(command)).lintProjectPath(projectPath));
  });

program.command('review-frames')
  .description('sample a rendered output directory into review sheets')
  .argument('<output>', 'render output directory (contains video.mp4 and project.lock.json)')
  .action(async (outputDirectory: string, _local: unknown, command: Command) => {
    print(await runtime(globalOptions(command)).reviewFrames(outputDirectory));
  });

program.command('speakers')
  .description('list the VOICEVOX speakers and styles (speakerUuid, styleId)')
  .action(async (_local: unknown, command: Command) => {
    print(await runtime(globalOptions(command)).listSpeakers());
  });

const UUID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/u;
/** Parse an optional numeric option and keep it inside the range VOICEVOX accepts. */
function scale(name: string, value: string | undefined, minimum: number, maximum: number): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new AppError('SPEECH_INPUT_INVALID', `--${name} must be a number from ${minimum} to ${maximum}.`, {category: 'schema'});
  }
  return parsed;
}

program.command('speech')
  .description('synthesize one utterance without a project; prints the WAV path, the Engine kana reading and the duration')
  .requiredOption('--text <text>', 'exact synthesis text (no pronunciation dictionary is applied)')
  .requiredOption('--speaker-uuid <uuid>', 'VOICEVOX speaker UUID')
  .requiredOption('--style-id <id>', 'VOICEVOX style id')
  .option('--speed <scale>', 'speedScale, 0.5 to 2')
  .option('--volume <scale>', 'volumeScale, 0 to 2')
  .option('--pitch <scale>', 'pitchScale, -0.15 to 0.15')
  .option('--intonation <scale>', 'intonationScale, 0 to 2')
  .action(async (local: {text: string; speakerUuid: string; styleId: string; speed?: string; volume?: string; pitch?: string; intonation?: string}, command: Command) => {
    const styleId = Number(local.styleId);
    if (!local.text.trim() || local.text.length > 2000 || !UUID.test(local.speakerUuid) || !Number.isInteger(styleId) || styleId < 0) {
      throw new AppError('SPEECH_INPUT_INVALID', '--text (1 to 2000 characters), --speaker-uuid (UUID) and --style-id (integer >= 0) are required.', {category: 'schema'});
    }
    print(await runtime(globalOptions(command)).synthesizeSpeech({
      text: local.text,
      speakerUuid: local.speakerUuid,
      styleId,
      speedScale: scale('speed', local.speed, 0.5, 2),
      volumeScale: scale('volume', local.volume, 0, 2),
      pitchScale: scale('pitch', local.pitch, -0.15, 0.15),
      intonationScale: scale('intonation', local.intonation, 0, 2),
    }));
  });

program.command('resolve')
  .description('inspect assets, synthesize speech, and create project.lock.json')
  .argument('[project]', 'project path', 'video-project.json')
  .option('--dry-run', 'show provider operations without writing')
  .action(async (projectPath: string, local: {dryRun?: boolean}, command: Command) => {
    const options = globalOptions(command);
    const result = await resolveProject({
      projectPath,
      workspaceRoot: workspace(options),
      dryRun: local.dryRun ?? false,
      cacheRoot: resolve(process.env.JSON_VIDEO_DATA_ROOT ?? resolve(workspace(options), '.json-video-work'), 'cache', 'voicevox'),
      ...(options.schema === undefined ? {} : {schemaPath: options.schema}),
      onProgress: progress,
    });
    const output = result.dryRun ? result : {
      lockPath: result.lockPath,
      lockHash: result.lock.lockHash,
      totalFrames: result.lock.totalFrames,
      captionsPath: result.captionsPath,
      chaptersPath: result.chaptersPath,
      creditsPath: result.creditsPath,
    };
    print(await portableWorkspaceResult(workspace(options), output));
  });

program.command('storyboard')
  .description('render scene stills and a contact sheet')
  .argument('[project]', 'project path', 'video-project.json')
  .option('-o, --output <directory>', 'output directory')
  .action(async (projectPath: string, local: {output?: string}, command: Command) => {
    const options = globalOptions(command);
    const absolute = await service(options).projectPath(projectPath, true);
    const outputDir = local.output === undefined ? undefined : await resolveInside(workspace(options), local.output);
    const result = await storyboardProject({
      projectPath: absolute,
      ...(outputDir === undefined ? {} : {outputDir}),
      onProgress: progress,
    });
    print(await portableWorkspaceResult(workspace(options), result, STORYBOARD_TEXT_KEYS));
  });

program.command('render')
  .description('render MP4 and thumbnail from a current lock')
  .argument('[project]', 'project path', 'video-project.json')
  .option('-o, --output <directory>', 'output directory')
  .action(async (projectPath: string, local: {output?: string}, command: Command) => {
    const options = globalOptions(command);
    const projects = service(options);
    const absolute = await projects.projectPath(projectPath, true);
    const project = await readJson<VideoProject>(absolute);
    const lockPath = await projects.safeLockPath(absolute, project.meta.id, true);
    const outputDir = local.output === undefined ? undefined : await resolveInside(workspace(options), local.output);
    const result = await renderProject({
      projectPath: absolute,
      lockPath,
      frozenLock: true,
      ...(outputDir === undefined ? {} : {outputDir}),
      onProgress: progress,
    });
    print(await portableWorkspaceResult(workspace(options), result, RENDER_TEXT_KEYS));
  });

program.command('inspect')
  .description('inspect a rendered media file or complete output directory')
  .argument('<path>', 'media file or output directory')
  .option('--lock-hash <sha256>', 'expected frozen lock hash')
  .action(async (inputPath: string, local: {lockHash?: string}, command: Command) => {
    const options = globalOptions(command);
    const inspectedPath = await resolveInside(workspace(options), inputPath, {mustExist: true});
    const result = (await stat(inspectedPath)).isDirectory()
      ? await inspectArtifactOutput({outputDirectory: inspectedPath, ...(local.lockHash ? {expectedLockHash: local.lockHash} : {})})
      : await inspectOutput({mediaPath: inspectedPath});
    print(await portableWorkspaceResult(workspace(options), result, INSPECTION_TEXT_KEYS));
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  if (error instanceof CommanderError && ['commander.helpDisplayed', 'commander.version'].includes(error.code)) return;
  const appError = asAppError(error);
  process.stderr.write(`${JSON.stringify(appError.toJSON(), null, 2)}\n`);
  process.exitCode = appError.exitCode;
});
