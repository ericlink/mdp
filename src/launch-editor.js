const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// These editors are terminal programs. Launching them from a GUI with no
// terminal makes nvim sit there with no window, because stdout is not a tty.
const TERMINAL_EDITOR_NAMES = new Set([
  'nvim',
  'vim',
  'vi',
  'nano',
  'micro',
  'hx',
  'helix',
  'fresh'
]);

const TERMINAL_CANDIDATES = [
  {
    name: 'omarchy-launch-tui',
    args: (editorPath, filePath) => [editorPath, '--', filePath],
    omarchy: true
  },
  {
    name: 'xdg-terminal-exec',
    args: (editorPath, filePath) => ['--', editorPath, '--', filePath]
  },
  {
    name: 'foot',
    args: (editorPath, filePath) => [editorPath, '--', filePath]
  },
  {
    name: 'ghostty',
    args: (editorPath, filePath) => ['-e', editorPath, '--', filePath]
  },
  {
    name: 'kitty',
    args: (editorPath, filePath) => [editorPath, '--', filePath]
  },
  {
    name: 'alacritty',
    args: (editorPath, filePath) => ['-e', editorPath, '--', filePath]
  },
  {
    name: 'gnome-terminal',
    args: (editorPath, filePath) => ['--', editorPath, '--', filePath]
  },
  {
    name: 'konsole',
    args: (editorPath, filePath) => ['-e', editorPath, '--', filePath]
  },
  {
    name: 'xterm',
    args: (editorPath, filePath) => ['-e', editorPath, '--', filePath]
  }
];

const EXTRA_BIN_DIRS = ['/usr/local/bin', '/usr/bin', '/bin'];

const editorCommandName = (editorPath) => {
  const base = String(editorPath).split(/[/\\]/).pop() || editorPath;
  return base.replace(/\.exe$/i, '').toLowerCase();
};

const pathsFor = (platform) => {
  return platform === 'win32' ? path.win32 : path.posix;
};

const isTerminalEditor = (editorPath) => {
  return TERMINAL_EDITOR_NAMES.has(editorCommandName(editorPath));
};

const canRun = (filePath) => {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch (error) {
    return false;
  }
};

const findExecutable = (name, env = process.env) => {
  const dirs = (env.PATH || '').split(path.delimiter).filter(Boolean);

  for (const extra of EXTRA_BIN_DIRS) {
    if (!dirs.includes(extra)) {
      dirs.push(extra);
    }
  }

  for (const dir of dirs) {
    const candidate = path.join(dir, name);
    if (canRun(candidate)) {
      return candidate;
    }
  }

  return null;
};

const shellQuote = (value) => {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
};

const appleScriptString = (value) => {
  const escaped = String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
};

const isMacAppBundle = (editorPath, pathExists = fs.existsSync) => {
  if (editorPath.endsWith('.app')) {
    return true;
  }

  return pathExists(path.join(editorPath, 'Contents', 'Info.plist'));
};

const withOmarchyPath = (env, pathExists) => {
  if (env.OMARCHY_PATH || !pathExists('/usr/share/omarchy')) {
    return env;
  }

  return {
    ...env,
    OMARCHY_PATH: '/usr/share/omarchy'
  };
};

const macTerminalScript = (editorPath, filePath) => {
  const command = `exec ${shellQuote(editorPath)} -- ${shellQuote(filePath)}`;

  return [
    'tell application "Terminal"',
    'activate',
    `do script ${appleScriptString(command)}`,
    'end tell'
  ].join('\n');
};

const planEditorLaunch = ({
  editorPath,
  filePath,
  platform = process.platform,
  env = process.env,
  findCommand = findExecutable,
  pathExists = fs.existsSync,
  canExecute = canRun
} = {}) => {
  if (!editorPath) {
    throw new Error('Choose a markdown editor first.');
  }

  if (!filePath) {
    throw new Error('No markdown file is open.');
  }

  const macApp = platform === 'darwin' && isMacAppBundle(editorPath, pathExists);
  if (!canExecute(editorPath) && !macApp) {
    throw new Error(`Editor not found: ${editorPath}`);
  }

  const cwd = pathsFor(platform).dirname(filePath);

  if (isTerminalEditor(editorPath)) {
    if (platform === 'darwin') {
      return {
        command: 'osascript',
        args: ['-e', macTerminalScript(editorPath, filePath)],
        cwd
      };
    }

    if (platform === 'win32') {
      return {
        command: editorPath,
        args: [filePath],
        cwd,
        windowsHide: false
      };
    }

    for (const candidate of TERMINAL_CANDIDATES) {
      const launcher = findCommand(candidate.name, env);
      if (!launcher) {
        continue;
      }

      return {
        command: launcher,
        args: candidate.args(editorPath, filePath),
        cwd,
        env: candidate.omarchy ? withOmarchyPath(env, pathExists) : env
      };
    }

    const name = editorCommandName(editorPath);
    throw new Error(`No terminal is available to open ${name}. Choose a graphical editor, or install a terminal.`);
  }

  if (macApp) {
    return {
      command: 'open',
      args: ['-a', editorPath, filePath]
    };
  }

  return {
    command: editorPath,
    args: [filePath],
    cwd,
    windowsHide: platform === 'win32'
  };
};

const runEditorLaunch = (spec, {
  spawnProcess = spawn,
  readyDelayMs = 500
} = {}) => {
  return new Promise((resolve, reject) => {
    let child;

    try {
      child = spawnProcess(spec.command, spec.args, {
        cwd: spec.cwd,
        env: spec.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
        windowsHide: spec.windowsHide === true
      });
    } catch (error) {
      reject(error);
      return;
    }

    let settled = false;
    let output = '';

    const finish = (error) => {
      if (settled) {
        return;
      }

      settled = true;
      if (error) {
        reject(error);
        return;
      }

      resolve(true);
    };

    const collect = (chunk) => {
      if (settled || !chunk) {
        return;
      }

      output += chunk.toString();
      if (output.length > 4000) {
        output = output.slice(-4000);
      }
    };

    if (child.stdout) {
      child.stdout.on('data', collect);
      if (typeof child.stdout.unref === 'function') {
        child.stdout.unref();
      }
    }

    if (child.stderr) {
      child.stderr.on('data', collect);
      if (typeof child.stderr.unref === 'function') {
        child.stderr.unref();
      }
    }

    child.once('error', (error) => {
      finish(error);
    });

    child.once('exit', (code, signal) => {
      if (code === 0) {
        finish(null);
        return;
      }

      const detail = output.trim();
      const reason = signal ? `signal ${signal}` : `code ${code}`;
      finish(new Error(detail || `${spec.command} exited with ${reason}`));
    });

    child.once('spawn', () => {
      setTimeout(() => {
        if (settled) {
          return;
        }

        if (typeof child.unref === 'function') {
          child.unref();
        }

        finish(null);
      }, readyDelayMs);
    });
  });
};

module.exports = {
  editorCommandName,
  isTerminalEditor,
  planEditorLaunch,
  runEditorLaunch,
  shellQuote
};
