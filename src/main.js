if (process.platform === 'linux' && !process.env.ELECTRON_OZONE_PLATFORM_HINT) {
  process.env.ELECTRON_OZONE_PLATFORM_HINT = 'auto';
}

const { app, BrowserWindow, dialog, ipcMain, nativeImage, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const menu = require('./menu.js');
const { planEditorLaunch, runEditorLaunch } = require('./launch-editor');
const path = require('path');
const tmp = require('tmp');
const { fileURLToPath, pathToFileURL } = require('url');
const windowStateKeeper = require('electron-window-state');
const {
  WINDOWS_APP_USER_MODEL_ID,
  createWindowsShortcut,
  getStartMenuShortcutPath
} = require('../scripts/create-win-shortcut');

const APP_NAME = 'mdp';
const appRoot = path.resolve(__dirname, '..');
const appIconCandidates = process.platform === 'win32'
  ? ['app-256.png', 'app.ico', 'app.png']
  : process.platform === 'linux'
    ? ['app-256.png', 'app.png']
    : ['app.png'];
const appIconPath = appIconCandidates
  .map((fileName) => path.join(appRoot, 'assets', fileName))
  .find((filePath) => fs.existsSync(filePath)) || path.join(appRoot, 'assets', 'app.png');
const appIconImage = nativeImage.createFromPath(appIconPath);
const preloadPath = path.join(__dirname, 'preload.js');
const rendererHtmlPath = path.join(__dirname, 'renderer', 'index.html');
const rendererUrl = pathToFileURL(rendererHtmlPath);
const mainLogPath = path.join(os.tmpdir(), 'mdp-main.log');
const nativeStderrLogPath = path.join(os.tmpdir(), 'mdp-native-stderr.log');
const windows = new Set();
const pendingFilesByWebContentsId = new Map();
const filesByWebContentsId = new Map();
const watchersByWebContentsId = new Map();
const PRESET_DISPLAY_THEMES = {
  alabaster: {
    backgroundColor: '#f8f4ed',
    foregroundColor: '#181410'
  },
  linen: {
    backgroundColor: '#f0e3d0',
    foregroundColor: '#23170f'
  },
  sage: {
    backgroundColor: '#e4ede6',
    foregroundColor: '#18211b'
  },
  dusk: {
    backgroundColor: '#1a2330',
    foregroundColor: '#e7edf5'
  },
  obsidian: {
    backgroundColor: '#090807',
    foregroundColor: '#f3ede3'
  }
};
const MIN_READER_FONT_SIZE = 12;
const MAX_READER_FONT_SIZE = 32;
const DEFAULT_READER_FONT_SIZE = 17;
const DEFAULT_DISPLAY_SETTINGS = {
  theme: 'linen',
  fontType: 'preset',
  fontValue: 'sans',
  fontSize: DEFAULT_READER_FONT_SIZE,
  backgroundColor: PRESET_DISPLAY_THEMES.linen.backgroundColor,
  foregroundColor: PRESET_DISPLAY_THEMES.linen.foregroundColor
};
const VALID_DISPLAY_THEMES = new Set([...Object.keys(PRESET_DISPLAY_THEMES), 'custom']);
const VALID_PRESET_FONTS = new Set(['sans', 'serif', 'humanist', 'mono']);
const VALID_FONT_TYPES = new Set(['preset', 'system']);
const FONT_FILE_PATTERN = /\.(ttf|ttc|otf|dfont)$/i;
let settingsCache = null;
let pendingOpenFilePath = null;
let lastOpenedFilePath = null;
let systemFontsPromise = null;
let isFinishingQuit = false;

app.setName(APP_NAME);

const isWindowsWslInteropPath = (value) => {
  return /\\\\wsl[.$]/i.test(value) || /wsl\.localhost/i.test(value);
};

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations');
}

if (process.platform === 'win32') {
  // Packaged Electron apps default to electron.app.<name>, which makes
  // Windows keep the stock Electron taskbar/shortcut icon.
  app.setAppUserModelId(WINDOWS_APP_USER_MODEL_ID);
  const launchedFromWslFilesystem = [process.execPath, process.cwd()].some(isWindowsWslInteropPath);

  if (launchedFromWslFilesystem || process.env.MDP_DISABLE_GPU === '1') {
    app.disableHardwareAcceleration();
    app.commandLine.appendSwitch('disable-gpu');
    app.commandLine.appendSwitch('in-process-gpu');
    app.commandLine.appendSwitch('disable-gpu-sandbox');
  }
}

const redirectNativeStderr = () => {
  if (process.platform !== 'darwin' || process.env.MDP_PASSTHROUGH_STDERR === '1') {
    return;
  }

  try {
    fs.closeSync(2);
    const redirectedFd = fs.openSync(nativeStderrLogPath, 'a');

    if (redirectedFd !== 2) {
      fs.closeSync(redirectedFd);
    }
  } catch (_error) {
    // Keep the default stderr stream if redirection is unavailable.
  }
};

redirectNativeStderr();

try {
  fs.writeFileSync(mainLogPath, '');
} catch (error) {
  console.error(error);
}

const formatLogValue = (value) => {
  if (value instanceof Error) {
    return value.stack || `${value.name}: ${value.message}`;
  }

  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value);
    } catch (error) {
      return Object.prototype.toString.call(value);
    }
  }

  return String(value);
};

const writeMainLog = (...args) => {
  const text = args.map(formatLogValue).join(' ');
  fs.appendFileSync(mainLogPath, `${text}\n`);
};

process.on('uncaughtException', (error) => {
  console.error(error);
  writeMainLog('uncaughtException', error);
});

process.on('unhandledRejection', (reason) => {
  console.error(reason);
  writeMainLog('unhandledRejection', reason);
});

const normalizeFileState = (filePath) => {
  const absoluteFilePath = resolveFilePath(filePath);

  return {
    name: absoluteFilePath,
    path: `${path.dirname(absoluteFilePath)}${path.sep}`,
    filePath: absoluteFilePath,
    fileUrl: pathToFileURL(absoluteFilePath).toString()
  };
};

const resolveFilePath = (filePath) => {
  if (!filePath) {
    return null;
  }

  if (path.isAbsolute(filePath)) {
    return filePath;
  }

  const cwdResolved = path.resolve(process.cwd(), filePath);
  if (fs.existsSync(cwdResolved)) {
    return cwdResolved;
  }

  return path.resolve(appRoot, filePath);
};

const resolveFileUrlPath = (fileUrl) => {
  if (!fileUrl) {
    return null;
  }

  try {
    return fileURLToPath(fileUrl);
  } catch (error) {
    return null;
  }
};

const resolveStartupFileArg = (candidate) => {
  if (!candidate || candidate.startsWith('-')) {
    return null;
  }

  let filePath = candidate;
  if (filePath.startsWith('file:')) {
    filePath = resolveFileUrlPath(filePath);
    if (!filePath) {
      return null;
    }
  }

  const resolvedFilePath = resolveFilePath(filePath);

  if (resolvedFilePath === path.resolve(__filename)) {
    return null;
  }

  try {
    const stats = fs.statSync(resolvedFilePath);
    return stats.isFile() ? resolvedFilePath : null;
  } catch (error) {
    return null;
  }
};

const getStartupFilePath = (argv = []) => {
  const candidateArgs = (app.isPackaged ? argv.slice(1) : argv.slice(2))
    .filter((arg) => arg && !arg.startsWith('-psn'))
    .map(resolveStartupFileArg)
    .filter(Boolean);

  if (candidateArgs.length > 0) {
    return candidateArgs[candidateArgs.length - 1];
  }

  if (process.env.MDP_DEFAULT_FILE) {
    return resolveStartupFileArg(process.env.MDP_DEFAULT_FILE);
  }

  switch (process.env.npm_lifecycle_event) {
    case 'dev-readme':
      return path.join(appRoot, 'README.md');
    case 'dev':
    case 'start':
      return path.join(appRoot, 'assets', 'example.md');
    default:
      return null;
  }
};

const getSettingsFilePath = () => {
  return path.join(app.getPath('userData'), 'settings.json');
};

const normalizeHexColor = (value, fallback) => {
  if (typeof value !== 'string') {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/i.test(normalized) ? normalized : fallback;
};

const normalizeFontSize = (value) => {
  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10);

  if (!Number.isFinite(parsed)) {
    return DEFAULT_READER_FONT_SIZE;
  }

  return Math.min(MAX_READER_FONT_SIZE, Math.max(MIN_READER_FONT_SIZE, Math.round(parsed)));
};

const normalizeFontValue = (fontType, fontValue) => {
  if (typeof fontValue !== 'string') {
    return DEFAULT_DISPLAY_SETTINGS.fontValue;
  }

  const normalized = fontValue.trim();
  if (!normalized) {
    return DEFAULT_DISPLAY_SETTINGS.fontValue;
  }

  if (fontType === 'preset') {
    return VALID_PRESET_FONTS.has(normalized) ? normalized : DEFAULT_DISPLAY_SETTINGS.fontValue;
  }

  return normalized.slice(0, 160);
};

const normalizeDisplaySettings = (displaySettings = {}) => {
  const theme = VALID_DISPLAY_THEMES.has(displaySettings.theme)
    ? displaySettings.theme
    : DEFAULT_DISPLAY_SETTINGS.theme;
  const fontType = displaySettings.fontType === 'custom'
    ? 'system'
    : VALID_FONT_TYPES.has(displaySettings.fontType)
      ? displaySettings.fontType
      : DEFAULT_DISPLAY_SETTINGS.fontType;
  const fontValue = normalizeFontValue(fontType, displaySettings.fontValue);
  const presetTheme = PRESET_DISPLAY_THEMES[theme] || PRESET_DISPLAY_THEMES[DEFAULT_DISPLAY_SETTINGS.theme];

  return {
    theme,
    fontType,
    fontValue,
    fontSize: normalizeFontSize(displaySettings.fontSize),
    backgroundColor: theme === 'custom'
      ? normalizeHexColor(displaySettings.backgroundColor, DEFAULT_DISPLAY_SETTINGS.backgroundColor)
      : presetTheme.backgroundColor,
    foregroundColor: theme === 'custom'
      ? normalizeHexColor(displaySettings.foregroundColor, DEFAULT_DISPLAY_SETTINGS.foregroundColor)
      : presetTheme.foregroundColor
  };
};

const getDisplaySettings = () => {
  return normalizeDisplaySettings(loadSettings().displaySettings);
};

const broadcastDisplaySettings = (displaySettings) => {
  windows.forEach((window) => {
    if (window.isDestroyed()) {
      return;
    }

    window.webContents.send('mdp:menu-action', {
      action: 'apply-display-settings',
      displaySettings
    });
  });
};

const broadcastMenuAction = (action, payload = {}) => {
  windows.forEach((window) => {
    if (window.isDestroyed()) {
      return;
    }

    window.webContents.send('mdp:menu-action', {
      action,
      ...payload
    });
  });
};

const saveDisplaySettings = (partialDisplaySettings = {}) => {
  const nextDisplaySettings = normalizeDisplaySettings({
    ...getDisplaySettings(),
    ...partialDisplaySettings
  });
  const nextSettings = saveSettings({
    displaySettings: nextDisplaySettings
  });
  const normalizedDisplaySettings = normalizeDisplaySettings(nextSettings.displaySettings);

  broadcastDisplaySettings(normalizedDisplaySettings);

  return normalizedDisplaySettings;
};

const getSystemFontDirectories = () => {
  if (process.platform === 'darwin') {
    return [
      '/System/Library/Fonts',
      '/Library/Fonts',
      path.join(app.getPath('home'), 'Library', 'Fonts')
    ];
  }

  if (process.platform === 'win32') {
    return [
      path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts')
    ];
  }

  return [
    '/usr/share/fonts',
    '/usr/local/share/fonts',
    path.join(app.getPath('home'), '.fonts'),
    path.join(app.getPath('home'), '.local', 'share', 'fonts')
  ];
};

const deriveFontFamilyName = (fileName) => {
  return path.basename(fileName, path.extname(fileName))
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
};

const walkFontDirectory = async (directoryPath, depth = 0) => {
  if (depth > 2) {
    return [];
  }

  let entries;

  try {
    entries = await fs.promises.readdir(directoryPath, { withFileTypes: true });
  } catch (error) {
    return [];
  }

  const fontFamilies = [];

  for (const entry of entries) {
    const entryPath = path.join(directoryPath, entry.name);

    if (entry.isDirectory()) {
      fontFamilies.push(...await walkFontDirectory(entryPath, depth + 1));
      continue;
    }

    if (entry.isFile() && FONT_FILE_PATTERN.test(entry.name)) {
      const familyName = deriveFontFamilyName(entry.name);
      if (familyName) {
        fontFamilies.push(familyName);
      }
    }
  }

  return fontFamilies;
};

const getSystemFonts = async () => {
  if (!systemFontsPromise) {
    systemFontsPromise = (async () => {
      const familyNames = [];

      for (const directoryPath of getSystemFontDirectories()) {
        familyNames.push(...await walkFontDirectory(directoryPath));
      }

      return Array.from(new Set(familyNames))
        .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' }));
    })().catch((error) => {
      systemFontsPromise = null;
      throw error;
    });
  }

  return systemFontsPromise;
};

const loadSettings = () => {
  if (settingsCache) {
    return settingsCache;
  }

  try {
    const contents = fs.readFileSync(getSettingsFilePath(), 'utf8');
    settingsCache = JSON.parse(contents);
  } catch (error) {
    settingsCache = {};
  }

  return settingsCache;
};

const saveSettings = (nextSettings) => {
  const filePath = getSettingsFilePath();
  const mergedSettings = { ...loadSettings(), ...nextSettings };

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(mergedSettings, null, 2));
  settingsCache = mergedSettings;

  return mergedSettings;
};

const isRendererEntryUrl = (value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === rendererUrl.protocol && parsed.pathname === rendererUrl.pathname;
  } catch (error) {
    return false;
  }
};

const isTrustedIpcSender = (event) => {
  const senderUrl = event.senderFrame?.url || event.sender.getURL();
  return isRendererEntryUrl(senderUrl);
};

const ensureTrustedIpcSender = (event) => {
  if (!isTrustedIpcSender(event)) {
    throw new Error('Untrusted IPC sender');
  }
};

const cleanupFileWatcher = (webContentsId) => {
  const watcher = watchersByWebContentsId.get(webContentsId);
  if (!watcher) {
    return;
  }

  fs.unwatchFile(watcher.filePath, watcher.listener);
  watchersByWebContentsId.delete(webContentsId);
};

const createMainWindow = (fileState = null) => {
  const mainWindowState = windowStateKeeper({
    defaultWidth: 1000,
    defaultHeight: 800
  });

  const window = new BrowserWindow({
    show: false,
    title: 'mdp',
    icon: appIconImage.isEmpty() ? appIconPath : appIconImage,
    x: mainWindowState.x,
    y: mainWindowState.y,
    width: mainWindowState.width,
    height: mainWindowState.height,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      // The preload currently uses Node-backed packages, so Electron's
      // default renderer sandbox would block it from initializing.
      sandbox: false,
      webSecurity: true
    }
  });

  const webContents = window.webContents;
  const webContentsId = webContents.id;
  windows.add(window);
  if (fileState) {
    pendingFilesByWebContentsId.set(webContentsId, fileState);
    filesByWebContentsId.set(webContentsId, fileState.filePath);
  }
  mainWindowState.manage(window);

  window.loadFile(rendererHtmlPath).catch((error) => {
    console.error(error);
    writeMainLog('loadFile', error);
  });
  window.once('ready-to-show', () => {
    if (!appIconImage.isEmpty()) {
      window.setIcon(appIconImage);
    }
    window.show();
  });
  window.on('closed', () => {
    cleanupFileWatcher(webContentsId);
    pendingFilesByWebContentsId.delete(webContentsId);
    filesByWebContentsId.delete(webContentsId);
    windows.delete(window);
  });
  webContents.on('render-process-gone', (_event, details) => {
    writeMainLog('render-process-gone', details);
  });
  webContents.on('did-fail-load', (_event, code, description, validatedURL) => {
    writeMainLog('did-fail-load', { code, description, validatedURL });
  });

  return window;
};

const openMarkdownFile = (filePath) => {
  if (!filePath) {
    if (!app.isReady()) {
      return null;
    }

    return createMainWindow(null);
  }

  const resolvedFilePath = resolveFilePath(filePath);

  if (!app.isReady()) {
    pendingOpenFilePath = resolvedFilePath;
    return null;
  }

  lastOpenedFilePath = resolvedFilePath;
  return createMainWindow(normalizeFileState(resolvedFilePath));
};

const windowHasOpenFile = (window) => {
  return Boolean(window && !window.isDestroyed() && filesByWebContentsId.get(window.webContents.id));
};

const promptAndOpenMarkdownFile = async (browserWindow) => {
  const targetWindow = browserWindow && !browserWindow.isDestroyed()
    ? browserWindow
    : BrowserWindow.getFocusedWindow();
  const result = await dialog.showOpenDialog(targetWindow || undefined, {
    title: 'Open Markdown',
    properties: ['openFile'],
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mdtxt'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  const filePath = result.filePaths[0];

  if (targetWindow && !windowHasOpenFile(targetWindow)) {
    lastOpenedFilePath = filePath;
    filesByWebContentsId.set(targetWindow.webContents.id, filePath);
    targetWindow.webContents.send('mdp:menu-action', {
      action: 'open-file',
      filePath
    });
    return targetWindow;
  }

  return openMarkdownFile(filePath);
};

const isSafeExternalUrl = (value) => {
  try {
    const url = new URL(value);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol);
  } catch (error) {
    return false;
  }
};

const openLocalPath = async (value) => {
  if (!value) {
    return false;
  }

  const resolvedFilePath = value.startsWith('file:')
    ? resolveFileUrlPath(value)
    : resolveFilePath(value);

  if (!resolvedFilePath) {
    return false;
  }

  const result = await shell.openPath(resolvedFilePath);
  return result === '';
};

const launchEditor = ({ editorPath, filePath }) => {
  const resolvedEditorPath = path.resolve(editorPath);
  const resolvedFilePath = resolveFilePath(filePath);
  let spec;

  try {
    spec = planEditorLaunch({
      editorPath: resolvedEditorPath,
      filePath: resolvedFilePath
    });
  } catch (error) {
    writeMainLog('launch-editor failed', error);
    return Promise.reject(error);
  }

  writeMainLog('launch-editor', spec.command, spec.args.join(' '));
  return runEditorLaunch(spec);
};

ipcMain.handle('mdp:consume-file', (event) => {
  ensureTrustedIpcSender(event);

  const fileState = pendingFilesByWebContentsId.get(event.sender.id) || null;
  if (fileState) {
    pendingFilesByWebContentsId.delete(event.sender.id);
  }

  return fileState;
});

ipcMain.handle('mdp:read-file', async (event, filePath) => {
  ensureTrustedIpcSender(event);

  const resolvedFilePath = resolveFilePath(filePath);
  return fs.promises.readFile(resolvedFilePath, 'utf8');
});

ipcMain.handle('mdp:watch-file', (event, filePath) => {
  ensureTrustedIpcSender(event);

  const webContentsId = event.sender.id;
  const resolvedFilePath = resolveFilePath(filePath);
  cleanupFileWatcher(webContentsId);

  const listener = (current, previous) => {
    if (current.mtimeMs === previous.mtimeMs && current.size === previous.size) {
      return;
    }

    if (!event.sender.isDestroyed()) {
      event.sender.send('mdp:file-changed', { filePath: resolvedFilePath });
    }
  };

  fs.watchFile(resolvedFilePath, { interval: 300 }, listener);
  watchersByWebContentsId.set(webContentsId, {
    filePath: resolvedFilePath,
    listener
  });

  return true;
});

ipcMain.handle('mdp:unwatch-file', (event) => {
  ensureTrustedIpcSender(event);
  cleanupFileWatcher(event.sender.id);
  return true;
});

const editorDialogDefaultPath = (editorPath) => {
  if (typeof editorPath !== 'string' || !editorPath.trim()) {
    return null;
  }

  const resolved = path.resolve(editorPath.trim());
  if (fs.existsSync(resolved)) {
    return resolved;
  }

  const parent = path.dirname(resolved);
  if (parent !== resolved && fs.existsSync(parent)) {
    return parent;
  }

  return null;
};

ipcMain.handle('mdp:select-editor', async (event, editorPath) => {
  ensureTrustedIpcSender(event);

  const window = BrowserWindow.fromWebContents(event.sender);
  const defaultPath = editorDialogDefaultPath(editorPath);
  const result = await dialog.showOpenDialog(window, {
    properties: process.platform === 'darwin' ? ['openFile', 'openDirectory'] : ['openFile'],
    message: 'Please select a markdown editor application',
    ...(defaultPath ? { defaultPath } : {})
  });

  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle('mdp:get-editor-path', (event) => {
  ensureTrustedIpcSender(event);
  return loadSettings().editorPath || null;
});

ipcMain.handle('mdp:set-editor-path', (event, editorPath) => {
  ensureTrustedIpcSender(event);

  const resolvedEditorPath = path.resolve(editorPath);
  saveSettings({ editorPath: resolvedEditorPath });
  return resolvedEditorPath;
});

ipcMain.handle('mdp:get-display-settings', (event) => {
  ensureTrustedIpcSender(event);
  return getDisplaySettings();
});

ipcMain.handle('mdp:get-system-fonts', async (event) => {
  ensureTrustedIpcSender(event);
  return getSystemFonts();
});

ipcMain.handle('mdp:set-display-settings', (event, displaySettings) => {
  ensureTrustedIpcSender(event);
  return saveDisplaySettings(displaySettings);
});

ipcMain.handle('mdp:launch-editor', async (event, payload) => {
  ensureTrustedIpcSender(event);
  return launchEditor(payload);
});

ipcMain.handle('mdp:open-path', async (event, value) => {
  ensureTrustedIpcSender(event);
  return openLocalPath(value);
});

ipcMain.handle('mdp:open-external', async (event, url) => {
  ensureTrustedIpcSender(event);

  if (!isSafeExternalUrl(url)) {
    return false;
  }

  await shell.openExternal(url);
  return true;
});

ipcMain.handle('mdp:export-html', async (event, payload = {}) => {
  ensureTrustedIpcSender(event);

  const html = typeof payload.html === 'string' ? payload.html : '';
  if (!html) {
    throw new Error('No HTML content available to export.');
  }

  const sourceFilePath = resolveFilePath(payload.filePath);
  const sourceFileName = sourceFilePath ? path.basename(sourceFilePath, path.extname(sourceFilePath)) : 'mdp-preview';
  const tempFile = tmp.fileSync({
    discardDescriptor: true,
    postfix: '.html',
    prefix: `${sourceFileName}-`
  });

  await fs.promises.writeFile(tempFile.name, html, 'utf8');
  const result = await shell.openPath(tempFile.name);

  if (result !== '') {
    throw new Error(result);
  }

  return tempFile.name;
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  openMarkdownFile(filePath);
});

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }

    return { action: 'deny' };
  });

  contents.on('will-navigate', (event, url) => {
    if (!isRendererEntryUrl(url)) {
      event.preventDefault();
    }
  });
});

const allowMultiInstance = process.env.MDP_ALLOW_MULTI_INSTANCE === '1';
const hasSingleInstanceLock = allowMultiInstance || app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  if (!allowMultiInstance) {
    app.on('second-instance', (_event, commandLine) => {
      const filePath = getStartupFilePath(commandLine);

      if (filePath) {
        openMarkdownFile(filePath);
        return;
      }

      const [window] = windows;
      if (window && !window.isDestroyed()) {
        if (window.isMinimized()) {
          window.restore();
        }

        window.focus();
      }
    });
  }

  app.whenReady().then(() => {
    writeMainLog('session-start', new Date().toISOString());
    if (process.platform === 'win32') {
      try {
        createWindowsShortcut({
          exePath: process.execPath,
          shortcutPath: getStartMenuShortcutPath()
        });
      } catch (error) {
        writeMainLog('create-win-shortcut', error);
      }
    }
    menu.setupMenu(app, {
      openFile: promptAndOpenMarkdownFile
    });
    openMarkdownFile(pendingOpenFilePath || getStartupFilePath(process.argv));
  });

  app.on('before-quit', (event) => {
    if (isFinishingQuit) {
      return;
    }

    event.preventDefault();
    isFinishingQuit = true;
    broadcastMenuAction('prepare-for-quit');

    setTimeout(() => {
      app.quit();
    }, 40);
  });

  app.on('activate', () => {
    if (windows.size > 0) {
      return;
    }

    openMarkdownFile(lastOpenedFilePath || getStartupFilePath(process.argv));
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
