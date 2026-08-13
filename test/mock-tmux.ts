/**
 * Test harness for the mock tmux: runs a command string through `/bin/sh`
 * with the fixture's mock `tmux` first on PATH, records the argv blocks it
 * received, and returns stdout/stderr/status.
 *
 * @module test/mock-tmux
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** Absolute path of the fixture mock. */
export const MOCK_TMUX = resolve(join(here, 'fixtures', 'mock-tmux.sh'));

export interface MockResult {
  stdout: string;
  stderr: string;
  status: number;
  /** One argv array per recorded invocation (decoded from the log). */
  argv: string[][];
}

export interface MockOptions {
  /** Extra environment for the command. */
  env?: Record<string, string>;
  /** When set, each entry becomes a canned argv block recorded BEFORE the command runs. */
  cannedArgs?: string[][];
}

/** Run one shell command against the mock tmux; returns stdout, status, and the recorded argv. */
export function runMock(command: string, options: MockOptions = {}): MockResult {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-tmuxctl-mock-'));
  try {
    const logPath = join(dir, 'argv.log');
    writeFileSync(logPath, '');
    // The mock must be found as `tmux` on PATH: symlink it into a temp bin dir.
    const binDir = join(dir, 'bin');
    mkdirSync(binDir);
    symlinkSync(MOCK_TMUX, join(binDir, 'tmux'));
    const env: Record<string, string> = {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH ?? ''}`,
      TMUXCTL_MOCK_LOG: logPath,
      ...options.env,
    };
    let status = 0;
    let stdout = '';
    let stderr = '';
    try {
      stdout = execFileSync('/bin/sh', ['-c', command], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      const failure = error as { status?: number; stdout?: string | Buffer; stderr?: string | Buffer };
      status = failure.status ?? 1;
      stdout = String(failure.stdout ?? '');
      stderr = String(failure.stderr ?? '');
    }
    return { stdout, stderr, status, argv: parseLog(logPath) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function parseLog(logPath: string): string[][] {
  const text = readFileSync(logPath, 'utf8');
  if (text.trim() === '') return [];
  const blocks: string[][] = [];
  let current: string[] | undefined;
  for (const line of text.split('\n')) {
    if (line === '__ARGV_BEGIN__') {
      current = [];
    } else if (line === '__ARGV_END__') {
      if (current !== undefined) blocks.push(current);
      current = undefined;
    } else if (current !== undefined && line !== '') {
      current.push(Buffer.from(line, 'base64').toString('utf8'));
    }
  }
  return blocks;
}

/** The args of the first recorded invocation, or `[]` when none ran. */
export function firstInvocation(result: MockResult): string[] {
  return result.argv[0] ?? [];
}
