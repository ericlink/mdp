const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { planEditorLaunch, runEditorLaunch, shellQuote } = require('../src/launch-editor');

const installed = { canExecute: () => true };

test('shellQuote keeps spaces and apostrophes literal', () => {
  assert.equal(shellQuote("/tmp/it's a file.md"), "'/tmp/it'\\''s a file.md'");
});

test('linux nvim opens through omarchy-launch-tui when it is installed', () => {
  const spec = planEditorLaunch({
    editorPath: '/usr/bin/nvim',
    filePath: '/tmp/notes.md',
    platform: 'linux',
    env: { PATH: '/usr/bin' },
    pathExists: (target) => target === '/usr/share/omarchy',
    ...installed,
    findCommand: (name) => {
      return name === 'omarchy-launch-tui' ? '/usr/bin/omarchy-launch-tui' : null;
    }
  });

  assert.equal(spec.command, '/usr/bin/omarchy-launch-tui');
  assert.deepEqual(spec.args, ['/usr/bin/nvim', '--', '/tmp/notes.md']);
  assert.equal(spec.cwd, '/tmp');
  assert.equal(spec.env.OMARCHY_PATH, '/usr/share/omarchy');
});

test('linux nvim prefers omarchy over xdg-terminal-exec and foot', () => {
  const seen = [];
  const spec = planEditorLaunch({
    editorPath: '/usr/bin/nvim',
    filePath: '/tmp/notes.md',
    platform: 'linux',
    env: { PATH: '/usr/bin', OMARCHY_PATH: '/usr/share/omarchy' },
    pathExists: () => false,
    ...installed,
    findCommand: (name) => {
      seen.push(name);
      if (name === 'foot') {
        return '/usr/bin/foot';
      }
      if (name === 'xdg-terminal-exec') {
        return '/usr/bin/xdg-terminal-exec';
      }
      if (name === 'omarchy-launch-tui') {
        return '/usr/bin/omarchy-launch-tui';
      }
      return null;
    }
  });

  assert.equal(spec.command, '/usr/bin/omarchy-launch-tui');
  assert.deepEqual(seen, ['omarchy-launch-tui']);
});

test('linux nvim uses xdg-terminal-exec when Omarchy is absent', () => {
  const spec = planEditorLaunch({
    editorPath: '/home/elink/bin/vim',
    filePath: '/tmp/notes.md',
    platform: 'linux',
    env: { PATH: '/usr/bin' },
    pathExists: () => false,
    ...installed,
    findCommand: (name) => {
      return name === 'xdg-terminal-exec' ? '/usr/bin/xdg-terminal-exec' : null;
    }
  });

  assert.equal(spec.command, '/usr/bin/xdg-terminal-exec');
  assert.deepEqual(spec.args, ['--', '/home/elink/bin/vim', '--', '/tmp/notes.md']);
});

test('linux nvim falls back to foot', () => {
  const spec = planEditorLaunch({
    editorPath: '/usr/bin/hx',
    filePath: '/tmp/notes.md',
    platform: 'linux',
    env: { PATH: '/usr/bin' },
    pathExists: () => false,
    ...installed,
    findCommand: (name) => name === 'foot' ? '/usr/bin/foot' : null
  });

  assert.equal(spec.command, '/usr/bin/foot');
  assert.deepEqual(spec.args, ['/usr/bin/hx', '--', '/tmp/notes.md']);
});

test('linux graphical editors launch directly', () => {
  const spec = planEditorLaunch({
    editorPath: '/usr/bin/code',
    filePath: '/tmp/notes.md',
    platform: 'linux',
    env: { PATH: '/usr/bin' },
    pathExists: () => false,
    ...installed,
    findCommand: () => {
      throw new Error('graphical editors do not need a terminal');
    }
  });

  assert.equal(spec.command, '/usr/bin/code');
  assert.deepEqual(spec.args, ['/tmp/notes.md']);
});

test('linux nvim explains when no terminal exists', () => {
  assert.throws(() => planEditorLaunch({
    editorPath: '/usr/bin/nvim',
    filePath: '/tmp/notes.md',
    platform: 'linux',
    env: { PATH: '/usr/bin' },
    pathExists: () => false,
    ...installed,
    findCommand: () => null
  }), /No terminal is available to open nvim/);
});

test('mac nvim opens in Terminal.app', () => {
  const spec = planEditorLaunch({
    editorPath: '/opt/homebrew/bin/nvim',
    filePath: "/tmp/it's a file.md",
    platform: 'darwin',
    env: {},
    pathExists: () => false,
    ...installed,
    findCommand: () => null
  });

  assert.equal(spec.command, 'osascript');
  assert.match(spec.args[1], /tell application "Terminal"/);
  assert.match(spec.args[1], /exec '\/opt\/homebrew\/bin\/nvim' -- '\/tmp\/it'\\\\''s a file.md'/);
});

test('mac app bundles use open -a', () => {
  const spec = planEditorLaunch({
    editorPath: '/Applications/MacVim.app',
    filePath: '/tmp/notes.md',
    platform: 'darwin',
    env: {},
    pathExists: () => false,
    canExecute: () => false,
    findCommand: () => null
  });

  assert.equal(spec.command, 'open');
  assert.deepEqual(spec.args, ['-a', '/Applications/MacVim.app', '/tmp/notes.md']);
});

test('windows nvim keeps its console window', () => {
  const spec = planEditorLaunch({
    editorPath: 'C:\\Program Files\\nvim\\nvim.exe',
    filePath: 'C:\\notes\\today.md',
    platform: 'win32',
    env: {},
    pathExists: () => false,
    ...installed,
    findCommand: () => null
  });

  assert.equal(spec.command, 'C:\\Program Files\\nvim\\nvim.exe');
  assert.deepEqual(spec.args, ['C:\\notes\\today.md']);
  assert.equal(spec.cwd, 'C:\\notes');
  assert.equal(spec.windowsHide, false);
});

test('missing editor is rejected before launch', () => {
  assert.throws(() => planEditorLaunch({
    editorPath: '/missing/editor',
    filePath: '/tmp/notes.md',
    platform: 'linux',
    env: { PATH: '/usr/bin' },
    pathExists: () => false,
    canExecute: () => false
  }), /Editor not found/);
});

const fakeSpawn = (mode) => {
  const calls = [];
  const spawnProcess = (command, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdout.unref = () => {};
    child.stderr.unref = () => {};
    child.unref = () => {
      child.unrefCalled = true;
    };
    calls.push({ command, args, options, child });
    queueMicrotask(() => {
      if (mode === 'error') {
        child.emit('error', new Error('spawn failed'));
        return;
      }

      child.emit('spawn');
      if (mode === 'exit-error') {
        child.stderr.emit('data', 'terminal failed');
        child.emit('exit', 1, null);
      }
    });
    return child;
  };

  return { spawnProcess, calls };
};

test('a launcher that stays running resolves without waiting for it to exit', async () => {
  const { spawnProcess, calls } = fakeSpawn('stay');
  const ok = await runEditorLaunch({
    command: '/usr/bin/omarchy-launch-tui',
    args: ['/usr/bin/nvim', '--', '/tmp/notes.md']
  }, {
    spawnProcess,
    readyDelayMs: 10
  });

  assert.equal(ok, true);
  assert.equal(calls[0].child.unrefCalled, true);
  assert.equal(calls[0].options.detached, true);
});

test('a launcher that exits immediately reports its error output', async () => {
  const { spawnProcess } = fakeSpawn('exit-error');

  await assert.rejects(runEditorLaunch({
    command: '/usr/bin/omarchy-launch-tui',
    args: ['/usr/bin/nvim', '--', '/tmp/notes.md']
  }, {
    spawnProcess,
    readyDelayMs: 50
  }), /terminal failed/);
});
