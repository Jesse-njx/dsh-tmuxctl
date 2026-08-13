import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TmuxClient, TmuxError, isNoServerError, shq } from '../src/tmux.ts';
import type { ShellExecutor } from '../src/tmux.ts';
import { firstInvocation, runMock, MOCK_TMUX } from './mock-tmux.ts';

/** A TmuxClient whose executor is the mock tmux on PATH. */
function client(socket = 'default'): TmuxClient {
  const executor: ShellExecutor = async (command) => {
    const result = runMock(command);
    return {
      exitCode: result.status,
      signal: null,
      timedOut: false,
      aborted: false,
      timeoutMs: 60_000,
      stdout: { text: result.stdout, truncated: false },
      stderr: { text: result.stderr, truncated: false },
    };
  };
  return new TmuxClient(executor, socket);
}

test('shq single-quotes every arg so no metacharacter survives', () => {
  assert.equal(shq('plain'), "'plain'");
  assert.equal(shq("it's"), `'it'\\''s'`);
  assert.equal(shq('a b'), "'a b'");
  assert.equal(shq('$(rm -rf /)'), "'$(rm -rf /)'");
  assert.equal(shq('`id`'), "'`id`'");
  assert.equal(shq('a;b|c&d'), "'a;b|c&d'");
});

test('the command string prefixes -L <socket> only when a socket is configured', () => {
  const def = client('default');
  const sock = client('mysock');
  assert.equal(def.command('list-sessions'), "'tmux' 'list-sessions'");
  assert.equal(sock.command('list-sessions'), "'tmux' '-L' 'mysock' 'list-sessions'");
});

test('listSessions/listWindows/listPanes parse the -F output into typed rows', async () => {
  const c = client();
  const sessions = await c.listSessions();
  assert.deepEqual(sessions, [{ name: 'dshtest', windows: 2, attached: false }]);
  const windows = await c.listWindows();
  assert.deepEqual(windows, [{ target: 'dshtest:0', name: 'bash', active: true, panes: 2, layout: 'tiled' }]);
  const panes = await c.listPanes();
  assert.deepEqual(panes, [
    { target: 'dshtest:0.0', paneId: '%11', size: '80x24', command: 'bash', active: true, createdByUs: false },
    { target: 'dshtest:0.1', paneId: '%12', size: '80x24', command: 'top', active: false, createdByUs: false },
  ]);
});

test('no server running renders as an empty list, not an error', async () => {
  const executor: ShellExecutor = async (command) => {
    const result = runMock(command, { env: { TMUXCTL_MOCK_NO_SERVER: '1' } });
    return {
      exitCode: result.status,
      signal: null,
      timedOut: false,
      aborted: false,
      timeoutMs: 60_000,
      stdout: { text: result.stdout, truncated: false },
      stderr: { text: result.stderr, truncated: false },
    };
  };
  const c = new TmuxClient(executor, 'default');
  assert.deepEqual(await c.listSessions(), []);
  assert.deepEqual(await c.listPanes(), []);
  assert.equal(await c.serverRunning(), false);
});

test('a missing tmux binary surfaces as a clear error, not an empty list', async () => {
  const executor: ShellExecutor = async (command) => {
    // A PATH with no tmux at all: the shell reports "command not found" (127).
    const result = runMock(command, { env: { PATH: '/nonexistent-bin' } });
    return {
      exitCode: result.status,
      signal: null,
      timedOut: false,
      aborted: false,
      timeoutMs: 60_000,
      stdout: { text: result.stdout, truncated: false },
      stderr: { text: result.stderr, truncated: false },
    };
  };
  const c = new TmuxClient(executor, 'default');
  await assert.rejects(() => c.listSessions(), (error: unknown) => {
    assert.ok(error instanceof TmuxError);
    assert.ok(error.binaryMissing);
    return true;
  });
});

test('capturePane runs `tmux capture-pane -p -t <target>` and returns stdout', async () => {
  const c = client();
  const text = await c.capturePane('dshtest:0.1');
  assert.match(text, /line one of the pane/);
});

test('capturePane with lines adds -S -<lines>', async () => {
  const result = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.capturePane('dshtest:0.1', 200);
  });
  assert.deepEqual(result[0], ['capture-pane', '-p', '-t', 'dshtest:0.1', '-S', '-200']);
});

test('capturePane without lines omits -S', async () => {
  const result = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.capturePane('dshtest:0.1');
  });
  assert.deepEqual(result[0], ['capture-pane', '-p', '-t', 'dshtest:0.1']);
});

test('sendKeys sends literal text with -l -- and Enter as a separate explicit key', async () => {
  const result = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.sendKeys('dshtest:0.1', 'echo hello', true);
  });
  assert.deepEqual(result, [
    ['send-keys', '-t', 'dshtest:0.1', '-l', '--', 'echo hello'],
    ['send-keys', '-t', 'dshtest:0.1', 'Enter'],
  ]);
});

test('literal-escaping golden: text that looks like tmux key-names or commands stays one literal arg', async () => {
  const dangerous = "C-c; rm -rf / && echo 'pwned' | sh";
  const result = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.sendKeys('%1', dangerous, false);
  });
  // Exactly one invocation; the text is a SINGLE argv element after `--`.
  assert.equal(result.length, 1);
  const argv = result[0]!;
  assert.deepEqual(argv.slice(0, 5), ['send-keys', '-t', '%1', '-l', '--']);
  assert.equal(argv[5], dangerous);
  assert.equal(argv.length, 6); // nothing after the literal text
});

test('literal-escaping golden: $, backticks, quotes, and spaces survive intact', async () => {
  const text = 'echo "$HOME" `id` it\'s fine';
  const result = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.sendKeys('s:0.1', text, true);
  });
  assert.equal(result[0]![5], text);
  assert.equal(result[1]![3], 'Enter');
});

test('splitWindow returns the new pane id and address from -P -F', async () => {
  const c = client();
  const created = await c.splitWindow('dshtest:0.1', 'v', undefined);
  assert.deepEqual(created, { paneId: '%100', target: 's:0.1' });
});

test('splitWindow with percent adds -p <percent> and -h/-v flags', async () => {
  const result = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.splitWindow('%1', 'h', 33);
  });
  assert.deepEqual(result[0], ['split-window', '-t', '%1', '-h', '-p', '33', '-P', '-F', '#{pane_id}\t#{session_name}:#{window_index}.#{pane_index}']);
});

test('createPane without a target creates a new window when a server exists, else a new session', async () => {
  const result = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.createPane(undefined);
  });
  // 1: list-sessions (server probe), 2: new-window
  assert.deepEqual(result[0], ['list-sessions']);
  assert.equal(result[1]![0], 'new-window');
  assert.equal(result[1]!.length, 4); // new-window -P -F <fmt>
});

test('createPane with a target splits that target', async () => {
  const result = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.createPane('s:0.1');
  });
  assert.deepEqual(result[0]![0], 'split-window');
  assert.deepEqual(result[0]!.slice(0, 3), ['split-window', '-t', 's:0.1']);
});

test('currentCommand / paneDead read display-message formats', async () => {
  const c = client();
  assert.equal(await c.currentCommand('%11'), 'bash');
  assert.equal(await c.paneDead('%11'), false);
  const deadClient = new TmuxClient(
    (async (command) => {
      const result = runMock(command, { env: { TMUXCTL_MOCK_PANE_DEAD: '1' } });
      return {
        exitCode: result.status,
        signal: null,
        timedOut: false,
        aborted: false,
        timeoutMs: 60_000,
        stdout: { text: result.stdout, truncated: false },
        stderr: { text: result.stderr, truncated: false },
      };
    }) as ShellExecutor,
    'default',
  );
  assert.equal(await deadClient.paneDead('%11'), true);
  assert.equal(await deadClient.paneExists('%11'), true);
});

test('resolvePaneId returns the %paneId for an address target', async () => {
  const c = client();
  assert.equal(await c.resolvePaneId('s:0.1'), '%77'); // mock resolves non-% targets to %77
  assert.equal(await c.resolvePaneId('%11'), '%11');
});

test('kill runs the right tmux subcommand per scope', async () => {
  const server = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.kill('server', undefined);
  });
  assert.deepEqual(server[0], ['kill-server']);

  const session = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.kill('session', 's');
  });
  assert.deepEqual(session[0], ['kill-session', '-t', 's']);

  const pane = await runAgainstLog((executor) => {
    const cc = new TmuxClient(executor, 'default');
    return cc.kill('pane', '%1');
  });
  assert.deepEqual(pane[0], ['kill-pane', '-t', '%1']);
});

test('TmuxError carries stderr and the no-server classifier works', () => {
  const error = new TmuxError("tmux 'list-sessions'", {
    exitCode: 1,
    signal: null,
    stderr: { text: 'no server running on /tmp/tmux-501/default', truncated: false },
  });
  assert.ok(isNoServerError(error));
  assert.match(error.message, /no server running/);
  assert.equal(error.exitCode, 1);
});

/** Run a closure that issues tmux commands against the mock and return the recorded argv blocks. */
async function runAgainstLog(run: (executor: ShellExecutor) => Promise<unknown>): Promise<string[][]> {
  // The mock writes its log per process; we capture it by pointing TMUXCTL_MOCK_LOG at a temp file.
  const { mkdtempSync, readFileSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'dsh-tmuxctl-argv-'));
  const logPath = join(dir, 'argv.log');
  writeFileSync(logPath, '');
  try {
    const executor: ShellExecutor = async (command) => {
      const result = runMock(command, { env: { TMUXCTL_MOCK_LOG: logPath } });
      return {
        exitCode: result.status,
        signal: null,
        timedOut: false,
        aborted: false,
        timeoutMs: 60_000,
        stdout: { text: result.stdout, truncated: false },
        stderr: { text: result.stderr, truncated: false },
      };
    };
    await run(executor);
    // Re-parse the log file directly.
    const text = readFileSync(logPath, 'utf8');
    const blocks: string[][] = [];
    let current: string[] | undefined;
    for (const line of text.split('\n')) {
      if (line === '__ARGV_BEGIN__') current = [];
      else if (line === '__ARGV_END__') {
        if (current !== undefined) blocks.push(current);
        current = undefined;
      } else if (current !== undefined && line !== '') {
        current.push(Buffer.from(line, 'base64').toString('utf8'));
      }
    }
    return blocks;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('mock fixture resolves on PATH (sanity)', () => {
  assert.ok(MOCK_TMUX.endsWith('mock-tmux.sh'));
  const probe = runMock("tmux 'list-sessions'");
  assert.equal(probe.status, 0);
  assert.match(probe.stdout, /dshtest/);
  assert.deepEqual(firstInvocation(probe), ['list-sessions']);
});
