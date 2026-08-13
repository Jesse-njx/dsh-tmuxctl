/**
 * Shared test stubs: a TmuxClient backed by the mock tmux on PATH, a default
 * resolved config, and the tool set wired against them.
 *
 * @module test/stubs
 */
import { CONFIG_DEFAULTS, resolveConfig, type Config } from '../src/config.ts';
import { TmuxClient, type ShellExecutor } from '../src/tmux.ts';
import { CreatedByUs } from '../src/safety.ts';
import { buildToolDefinitions, type ToolDeps } from '../src/tools.ts';
import { runMock } from './mock-tmux.ts';

/** The mock-tmux executor: runs the exact command string through /bin/sh with the mock on PATH. */
export const mockExecutor: ShellExecutor = async (command, options) => {
  const result = runMock(command, { env: options?.signal !== undefined ? {} : {} });
  return {
    exitCode: result.status,
    signal: null,
    timedOut: false,
    aborted: options?.signal?.aborted ?? false,
    timeoutMs: 60_000,
    stdout: { text: result.stdout, truncated: false },
    stderr: { text: result.stderr, truncated: false },
  };
};

/** A config with the documented defaults, optionally overridden. */
export function testConfig(overrides: Partial<Config> = {}): Config {
  return resolveConfig({ ...CONFIG_DEFAULTS, ...overrides } as Config);
}

export interface StubbedTools {
  deps: ToolDeps;
  client: TmuxClient;
  created: CreatedByUs;
  config: Config;
  tools: ReturnType<typeof buildToolDefinitions>['tools'];
  emitted: Array<{ paneId: string; target: string }>;
  notices: string[];
  crosstalkSent: Array<{ text: string; summary: string }>;
}

/** Build the full tool set against the mock executor. */
export function stubTools(overrides: Partial<Config> = {}): StubbedTools {
  const config = testConfig(overrides);
  const client = new TmuxClient(mockExecutor, config.socket);
  const created = new CreatedByUs();
  const emitted: StubbedTools['emitted'] = [];
  const notices: string[] = [];
  const crosstalkSent: StubbedTools['crosstalkSent'] = [];
  const deps: ToolDeps = {
    client,
    created,
    config,
    getJobs: () => undefined,
    emitCapture: (_agent, data) => emitted.push({ paneId: data.paneId, target: data.target }),
    injectNotice: (_agent, text) => notices.push(text),
    crosstalkSend: async (text, summary) => {
      crosstalkSent.push({ text, summary });
    },
  };
  const { tools } = buildToolDefinitions(deps);
  return { deps, client, created, config, tools, emitted, notices, crosstalkSent };
}

/** The stub tool deps with a jobs registry injected (for watch tests). */
export function stubToolsWithJobs(overrides: Partial<Config> = {}, jobs?: NonNullable<ToolDeps['getJobs']>): StubbedTools {
  const stubbed = stubTools(overrides);
  stubbed.deps.getJobs = jobs;
  return stubbed;
}

/** A minimal fake exec for direct `execute` calls. */
export function fakeExec(agent?: unknown) {
  return {
    signal: new AbortController().signal,
    agent,
  };
}

export { runMock };
