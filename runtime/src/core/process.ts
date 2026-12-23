import {execFile} from 'node:child_process';
import {AppError} from './errors.js';

export interface ProcessResult {
  stdout: string;
  stderr: string;
}

export function runProcess(
  command: string,
  args: readonly string[],
  options: {cwd?: string; timeoutMs?: number; maxBuffer?: number; category?: 'dependency' | 'render'} = {},
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    execFile(command, [...args], {
      cwd: options.cwd,
      windowsHide: true,
      timeout: options.timeoutMs ?? 30_000,
      maxBuffer: options.maxBuffer ?? 8 * 1024 * 1024,
      encoding: 'utf8',
    }, (error, stdout, stderr) => {
      if (error) {
        reject(new AppError('PROCESS_FAILED', `${command} failed: ${stderr.trim() || error.message}`, {
          category: options.category ?? 'dependency',
          hint: `Command: ${command} ${args.join(' ')}`,
          cause: error,
        }));
        return;
      }
      resolve({stdout, stderr});
    });
  });
}
