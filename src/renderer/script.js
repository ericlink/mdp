const appApi = window.mdp;

if (!appApi) {
  throw new Error('Preload bridge is unavailable. Check BrowserWindow preload setup.');
}

const markdownContainer = document.querySelector('.md');
const findShell = document.querySelector('.find-shell');
const findInput = document.querySelector('#find-input');
const findStatus = document.querySelector('#find-status');
const findPreviousButton = document.querySelector('#find-previous-button');
const findNextButton = document.querySelector('#find-next-button');
const findCloseButton = document.querySelector('#find-close-button');
const readerSettingsShell = document.querySelector('.reader-settings-shell');
const readerSettingsDialog = document.querySelector('.reader-settings-dialog');
const readerSettingsForm = document.querySelector('.reader-settings-form');
const themeSelect = document.querySelector('#theme-select');
const themePresetGrid = document.querySelector('#theme-preset-grid');
const fontTypeRadios = Array.from(document.querySelectorAll('input[name="fontType"]'));
const fontSelect = document.querySelector('#font-select');
const fontSizeInput = document.querySelector('#font-size-input');
const editorPathInput = document.querySelector('#editor-path-input');
const chooseEditorButton = document.querySelector('#choose-editor-button');
const backgroundColorInput = document.querySelector('#background-color-input');
const foregroundColorInput = document.querySelector('#foreground-color-input');
const resetDisplaySettingsButton = document.querySelector('#reset-display-settings');
const saveDisplaySettingsButton = document.querySelector('#save-display-settings');
const contrastSummary = document.querySelector('#contrast-summary');
const previewSwatch = document.querySelector('.preview-swatch');
const previewLabel = document.querySelector('.preview-label');
const previewTitle = document.querySelector('.preview-title');
const previewBody = document.querySelector('.preview-body');
const markdownFilePattern = /\.(md|markdown|mdown|mkdn|mkd|mdtxt)$/i;
const assetLoaders = new Map();
const DISPLAY_THEME_PRESETS = [
  {
    value: 'alabaster',
    label: 'Alabaster',
    description: 'Neutral ivory with cool blue links.',
    mermaidTheme: 'default',
    backgroundColor: '#f8f4ed',
    foregroundColor: '#181410',
    accentColor: '#2d628d'
  },
  {
    value: 'linen',
    label: 'Linen',
    description: 'Warm editorial paper with russet accents.',
    mermaidTheme: 'default',
    backgroundColor: '#f0e3d0',
    foregroundColor: '#23170f',
    accentColor: '#8e4d31'
  },
  {
    value: 'sage',
    label: 'Sage',
    description: 'Soft eucalyptus tones for daytime reading.',
    mermaidTheme: 'default',
    backgroundColor: '#e4ede6',
    foregroundColor: '#18211b',
    accentColor: '#2f6f5b'
  },
  {
    value: 'dusk',
    label: 'Dusk',
    description: 'Slate blue dark mode with crisp contrast.',
    mermaidTheme: 'dark',
    backgroundColor: '#1a2330',
    foregroundColor: '#e7edf5',
    accentColor: '#8dc6ff'
  },
  {
    value: 'obsidian',
    label: 'Obsidian',
    description: 'Near-black canvas with amber navigation.',
    mermaidTheme: 'dark',
    backgroundColor: '#090807',
    foregroundColor: '#f3ede3',
    accentColor: '#e0b66d'
  }
];
const DISPLAY_FONTS = [
  {
    value: 'sans',
    label: 'Modern Sans',
    readerFont: '"Avenir Next", "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif'
  },
  {
    value: 'serif',
    label: 'Book Serif',
    readerFont: '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, serif'
  },
  {
    value: 'humanist',
    label: 'Humanist Sans',
    readerFont: '"Optima", "Segoe UI", Candara, "Trebuchet MS", sans-serif'
  },
  {
    value: 'mono',
    label: 'Technical Mono',
    readerFont: '"SFMono-Regular", "JetBrains Mono", "Cascadia Code", "Source Code Pro", Consolas, monospace'
  }
];
const MIN_READER_FONT_SIZE = 12;
const MAX_READER_FONT_SIZE = 32;
const DEFAULT_READER_FONT_SIZE = 17;
const DEFAULT_DISPLAY_SETTINGS = {
  theme: 'linen',
  fontType: 'preset',
  fontValue: 'sans',
  fontSize: DEFAULT_READER_FONT_SIZE,
  backgroundColor: '#f0e3d0',
  foregroundColor: '#23170f'
};
const state = {
  currentFile: null,
  currentFileUrl: null,
  currentRawContent: '',
  displaySettings: { ...DEFAULT_DISPLAY_SETTINGS },
  dialogDraftDisplaySettings: { ...DEFAULT_DISPLAY_SETTINGS },
  savedEditorPath: '',
  dialogDraftEditorPath: '',
  systemFonts: [],
  systemFontsPromise: null,
  appliedDocumentStyleProperties: {},
  markedApi: null,
  mermaidApi: null,
  markedConfigured: false,
  mermaidConfigKey: null,
  renderToken: 0,
  settingsReturnFocusTarget: null,
  findQuery: '',
  findMatchElements: [],
  activeFindMatchIndex: -1,
  findReturnFocusTarget: null
};

const displayFontMap = new Map(DISPLAY_FONTS.map((font) => [font.value, font]));
const displayThemeMap = new Map(DISPLAY_THEME_PRESETS.map((theme) => [theme.value, theme]));
const customThemeVariableNames = [
  'color-scheme',
  '--bg',
  '--bg-accent',
  '--panel',
  '--panel-strong',
  '--border',
  '--text',
  '--muted',
  '--link',
  '--link-hover',
  '--inline-code',
  '--inline-code-bg',
  '--quote-bg',
  '--quote-border',
  '--table-header-bg',
  '--pre-bg',
  '--pre-border',
  '--kbd-bg',
  '--kbd-text',
  '--kbd-border',
  '--mermaid-bg',
  '--shadow',
  '--focus-ring'
];

const createStateCard = (title, message, details) => {
  const wrapper = document.createElement('section');
  wrapper.className = 'state-card';

  const heading = document.createElement('h1');
  heading.textContent = title;
  wrapper.appendChild(heading);

  if (message) {
    const paragraph = document.createElement('p');
    paragraph.textContent = message;
    wrapper.appendChild(paragraph);
  }

  if (details) {
    const pre = document.createElement('pre');
    pre.textContent = details;
    wrapper.appendChild(pre);
  }

  return wrapper;
};

const showStateCard = (title, message, details) => {
  markdownContainer.replaceChildren(createStateCard(title, message, details));
};

const isEditableElement = (element) => {
  if (!(element instanceof HTMLElement)) {
    return false;
  }

  if (element.matches('input, textarea, select')) {
    return true;
  }

  return Boolean(element.closest('[contenteditable]:not([contenteditable="false"])'));
};

const isNodeInsideMarkdown = (node) => {
  if (!node) {
    return false;
  }

  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  return element instanceof HTMLElement && markdownContainer.contains(element);
};

const getSelectedMarkdownText = () => {
  const selection = window.getSelection();

  if (!selection || selection.isCollapsed) {
    return '';
  }

  if (!isNodeInsideMarkdown(selection.anchorNode) || !isNodeInsideMarkdown(selection.focusNode)) {
    return '';
  }

  return selection.toString().replace(/\s+/g, ' ').trim().slice(0, 160);
};

const updateFindStatus = () => {
  const matchCount = state.findMatchElements.length;

  if (!state.findQuery) {
    findStatus.textContent = 'Type to search';
  } else if (!matchCount) {
    findStatus.textContent = 'No matches';
  } else {
    findStatus.textContent = `${state.activeFindMatchIndex + 1} of ${matchCount}`;
  }

  const navigationDisabled = matchCount === 0;
  findPreviousButton.disabled = navigationDisabled;
  findNextButton.disabled = navigationDisabled;
};

const clearFindHighlights = () => {
  state.findMatchElements.forEach((match) => {
    if (!match.parentNode) {
      return;
    }

    const parent = match.parentNode;
    parent.replaceChild(document.createTextNode(match.textContent || ''), match);
    parent.normalize();
  });

  state.findMatchElements = [];
  state.activeFindMatchIndex = -1;
  updateFindStatus();
};

const setActiveFindMatch = (index, { scrollIntoView = true } = {}) => {
  state.findMatchElements.forEach((match) => {
    match.classList.remove('find-match-active');
  });

  if (!state.findMatchElements.length) {
    state.activeFindMatchIndex = -1;
    updateFindStatus();
    return;
  }

  const boundedIndex = Math.max(0, Math.min(index, state.findMatchElements.length - 1));
  const activeMatch = state.findMatchElements[boundedIndex];

  activeMatch.classList.add('find-match-active');
  state.activeFindMatchIndex = boundedIndex;
  updateFindStatus();

  if (scrollIntoView) {
    activeMatch.scrollIntoView({
      block: 'center',
      inline: 'nearest',
      behavior: 'smooth'
    });
  }
};

const collectFindMatches = (query) => {
  const matches = [];
  const normalizedQuery = query.toLocaleLowerCase();
  const textNodes = [];
  const walker = document.createTreeWalker(markdownContainer, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (!node.textContent || !node.textContent.trim()) {
        return NodeFilter.FILTER_REJECT;
      }

      const parent = node.parentElement;
      if (!parent || ['SCRIPT', 'STYLE'].includes(parent.tagName)) {
        return NodeFilter.FILTER_REJECT;
      }

      return NodeFilter.FILTER_ACCEPT;
    }
  });

  while (walker.nextNode()) {
    textNodes.push(walker.currentNode);
  }

  textNodes.forEach((node) => {
    const text = node.textContent || '';
    const normalizedText = text.toLocaleLowerCase();
    let searchStartIndex = 0;
    let matchIndex = normalizedText.indexOf(normalizedQuery, searchStartIndex);

    if (matchIndex < 0) {
      return;
    }

    const fragment = document.createDocumentFragment();

    while (matchIndex >= 0) {
      const nextMatchIndex = matchIndex + query.length;

      if (matchIndex > searchStartIndex) {
        fragment.appendChild(document.createTextNode(text.slice(searchStartIndex, matchIndex)));
      }

      const mark = document.createElement('mark');
      mark.className = 'find-match';
      mark.textContent = text.slice(matchIndex, nextMatchIndex);
      fragment.appendChild(mark);
      matches.push(mark);

      searchStartIndex = nextMatchIndex;
      matchIndex = normalizedText.indexOf(normalizedQuery, searchStartIndex);
    }

    if (searchStartIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(searchStartIndex)));
    }

    if (node.parentNode) {
      node.parentNode.replaceChild(fragment, node);
    }
  });

  return matches;
};

const applyFindQuery = (query, { preferredIndex = 0, scrollIntoView = true } = {}) => {
  clearFindHighlights();
  state.findQuery = query;

  if (!query) {
    findInput.value = '';
    updateFindStatus();
    return;
  }

  state.findMatchElements = collectFindMatches(query);

  if (!state.findMatchElements.length) {
    updateFindStatus();
    return;
  }

  const nextIndex = Math.max(0, Math.min(preferredIndex, state.findMatchElements.length - 1));
  setActiveFindMatch(nextIndex, { scrollIntoView });
};

const rerunFindQuery = () => {
  if (!state.findQuery) {
    clearFindHighlights();
    return;
  }

  const preferredIndex = state.activeFindMatchIndex >= 0 ? state.activeFindMatchIndex : 0;
  applyFindQuery(state.findQuery, {
    preferredIndex,
    scrollIntoView: false
  });
};

const jumpToFindMatch = (direction) => {
  if (!state.findMatchElements.length) {
    return;
  }

  const nextIndex = state.activeFindMatchIndex < 0
    ? (direction >= 0 ? 0 : state.findMatchElements.length - 1)
    : (state.activeFindMatchIndex + direction + state.findMatchElements.length) % state.findMatchElements.length;

  setActiveFindMatch(nextIndex);
};

const openFindBar = ({ prefillFromSelection = true } = {}) => {
  if (!readerSettingsShell.hidden) {
    return;
  }

  const selectedText = prefillFromSelection ? getSelectedMarkdownText() : '';
  const shouldReplaceQuery = Boolean(selectedText) && selectedText !== state.findQuery;

  state.findReturnFocusTarget = document.activeElement instanceof HTMLElement &&
    !findShell.contains(document.activeElement)
    ? document.activeElement
    : null;

  findShell.hidden = false;

  if (shouldReplaceQuery) {
    findInput.value = selectedText;
    applyFindQuery(selectedText);
  } else {
    findInput.value = state.findQuery;
    updateFindStatus();
  }

  window.requestAnimationFrame(() => {
    findInput.focus();
    findInput.select();
  });
};

const closeFindBar = ({ restoreFocus = true } = {}) => {
  if (findShell.hidden) {
    return;
  }

  if (document.activeElement instanceof HTMLElement && findShell.contains(document.activeElement)) {
    document.activeElement.blur();
  }

  findShell.hidden = true;

  const focusTarget = restoreFocus &&
    state.findReturnFocusTarget &&
    state.findReturnFocusTarget.isConnected &&
    typeof state.findReturnFocusTarget.focus === 'function'
      ? state.findReturnFocusTarget
      : markdownContainer;

  state.findReturnFocusTarget = null;

  window.requestAnimationFrame(() => {
    if (typeof focusTarget.focus === 'function') {
      focusTarget.focus();
    }
  });
};

const getFilePathFromLocation = () => {
  const params = new URLSearchParams(window.location.search);
  return params.get('file');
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
    return displayFontMap.has(normalized) ? normalized : DEFAULT_DISPLAY_SETTINGS.fontValue;
  }

  return normalized.slice(0, 160);
};

const normalizeDisplaySettings = (displaySettings = {}) => {
  const theme = displayThemeMap.has(displaySettings.theme) || displaySettings.theme === 'custom'
    ? displaySettings.theme
    : DEFAULT_DISPLAY_SETTINGS.theme;
  const presetTheme = displayThemeMap.get(theme) || displayThemeMap.get(DEFAULT_DISPLAY_SETTINGS.theme);
  const fontType = displaySettings.fontType === 'custom'
    ? 'system'
    : ['preset', 'system'].includes(displaySettings.fontType)
      ? displaySettings.fontType
      : DEFAULT_DISPLAY_SETTINGS.fontType;
  const fontValue = normalizeFontValue(fontType, displaySettings.fontValue);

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

const hexToRgb = (hexColor) => {
  const normalized = normalizeHexColor(hexColor, '#000000').slice(1);
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16)
  ];
};

const rgbToHex = (rgb) => {
  return `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
};

const mixHexColors = (leftHex, rightHex, rightWeight) => {
  const leftRgb = hexToRgb(leftHex);
  const rightRgb = hexToRgb(rightHex);

  return rgbToHex(leftRgb.map((channel, index) => {
    return Math.round((channel * (1 - rightWeight)) + (rightRgb[index] * rightWeight));
  }));
};

const toRgba = (hexColor, alpha) => {
  const [red, green, blue] = hexToRgb(hexColor);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
};

const getRelativeLuminance = (hexColor) => {
  const transformChannel = (value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };

  const [red, green, blue] = hexToRgb(hexColor).map(transformChannel);
  return (0.2126 * red) + (0.7152 * green) + (0.0722 * blue);
};

const getContrastRatio = (leftHex, rightHex) => {
  const leftLuminance = getRelativeLuminance(leftHex);
  const rightLuminance = getRelativeLuminance(rightHex);
  const lighter = Math.max(leftLuminance, rightLuminance);
  const darker = Math.min(leftLuminance, rightLuminance);

  return (lighter + 0.05) / (darker + 0.05);
};

const isDarkColor = (hexColor) => {
  return getRelativeLuminance(hexColor) < 0.35;
};

const escapeCssString = (value) => {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
};

const buildSystemFontStack = (fontFamily) => {
  return `"${escapeCssString(fontFamily)}", sans-serif`;
};

const getReaderFontFamily = (displaySettings) => {
  if (displaySettings.fontType === 'preset') {
    return (displayFontMap.get(displaySettings.fontValue) || displayFontMap.get(DEFAULT_DISPLAY_SETTINGS.fontValue)).readerFont;
  }

  if (displaySettings.fontType === 'system') {
    return buildSystemFontStack(displaySettings.fontValue);
  }

  return displaySettings.fontValue;
};

const buildCustomThemeVariables = (displaySettings) => {
  const backgroundColor = displaySettings.backgroundColor;
  const foregroundColor = displaySettings.foregroundColor;
  const darkSurface = isDarkColor(backgroundColor);
  const accentBase = darkSurface ? '#8fd3ff' : '#005ea2';
  const warningBase = darkSurface ? '#fef08a' : '#8f1d2c';
  const linkColor = mixHexColors(foregroundColor, accentBase, 0.72);
  const preBackground = mixHexColors(backgroundColor, foregroundColor, darkSurface ? 0.1 : 0.04);

  return {
    'color-scheme': darkSurface ? 'dark' : 'light',
    '--bg': mixHexColors(backgroundColor, foregroundColor, darkSurface ? 0.12 : 0.02),
    '--bg-accent': toRgba(foregroundColor, darkSurface ? 0.16 : 0.1),
    '--panel': toRgba(backgroundColor, 0.92),
    '--panel-strong': mixHexColors(backgroundColor, foregroundColor, darkSurface ? 0.05 : 0.03),
    '--border': toRgba(foregroundColor, darkSurface ? 0.18 : 0.2),
    '--text': foregroundColor,
    '--muted': mixHexColors(foregroundColor, backgroundColor, 0.35),
    '--link': linkColor,
    '--link-hover': mixHexColors(linkColor, darkSurface ? '#ffffff' : '#000000', darkSurface ? 0.18 : 0.12),
    '--inline-code': mixHexColors(foregroundColor, warningBase, 0.55),
    '--inline-code-bg': toRgba(foregroundColor, 0.1),
    '--quote-bg': toRgba(foregroundColor, darkSurface ? 0.08 : 0.09),
    '--quote-border': toRgba(foregroundColor, 0.5),
    '--table-header-bg': toRgba(foregroundColor, 0.08),
    '--pre-bg': preBackground,
    '--pre-border': toRgba(foregroundColor, 0.14),
    '--kbd-bg': toRgba(foregroundColor, 0.08),
    '--kbd-text': foregroundColor,
    '--kbd-border': toRgba(foregroundColor, 0.15),
    '--mermaid-bg': toRgba(foregroundColor, 0.04),
    '--shadow': darkSurface
      ? '0 24px 64px rgba(0, 0, 0, 0.32)'
      : '0 20px 48px rgba(30, 30, 30, 0.12)',
    '--focus-ring': toRgba(foregroundColor, 0.28)
  };
};

const getMermaidTheme = (displaySettings) => {
  if (displaySettings.theme === 'custom') {
    return isDarkColor(displaySettings.backgroundColor) ? 'dark' : 'default';
  }

  return (displayThemeMap.get(displaySettings.theme) || displayThemeMap.get(DEFAULT_DISPLAY_SETTINGS.theme)).mermaidTheme;
};

const serializeInlineStyleProperties = (properties) => {
  return Object.entries(properties)
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ');
};

const getPreviewPalette = (displaySettings) => {
  const nextSettings = normalizeDisplaySettings(displaySettings);
  const fontFamily = getReaderFontFamily(nextSettings);

  if (nextSettings.theme === 'custom') {
    const customTheme = buildCustomThemeVariables(nextSettings);

    return {
      backgroundColor: nextSettings.backgroundColor,
      borderColor: customTheme['--border'],
      foregroundColor: customTheme['--text'],
      mutedColor: customTheme['--muted'],
      accentColor: customTheme['--link'],
      fontFamily
    };
  }

  const presetTheme = displayThemeMap.get(nextSettings.theme) || displayThemeMap.get(DEFAULT_DISPLAY_SETTINGS.theme);
  const darkSurface = isDarkColor(presetTheme.backgroundColor);

  return {
    backgroundColor: presetTheme.backgroundColor,
    borderColor: toRgba(presetTheme.foregroundColor, darkSurface ? 0.2 : 0.16),
    foregroundColor: presetTheme.foregroundColor,
    mutedColor: mixHexColors(presetTheme.foregroundColor, presetTheme.backgroundColor, 0.35),
    accentColor: presetTheme.accentColor,
    fontFamily
  };
};

const applyPreviewTheme = (displaySettings) => {
  if (!previewSwatch) {
    return;
  }

  const palette = getPreviewPalette(displaySettings);

  previewSwatch.style.background = palette.backgroundColor;
  previewSwatch.style.color = palette.foregroundColor;
  previewSwatch.style.borderColor = palette.borderColor;
  previewSwatch.style.fontFamily = palette.fontFamily;
  previewSwatch.style.fontSize = `${normalizeDisplaySettings(displaySettings).fontSize}px`;

  if (previewLabel) {
    previewLabel.style.color = palette.accentColor;
  }

  if (previewTitle) {
    previewTitle.style.color = palette.foregroundColor;
  }

  if (previewBody) {
    previewBody.style.color = palette.foregroundColor;
  }

  contrastSummary.style.color = palette.mutedColor;
};

const applyDisplaySettings = (displaySettings) => {
  const nextSettings = normalizeDisplaySettings(displaySettings);
  const htmlElement = document.documentElement;
  const fontFamily = getReaderFontFamily(nextSettings);
  const inlineStyleProperties = {
    '--reader-font': fontFamily,
    '--reader-font-size': `${nextSettings.fontSize}px`
  };

  state.displaySettings = nextSettings;
  htmlElement.dataset.theme = nextSettings.theme;
  htmlElement.dataset.font = nextSettings.fontType === 'preset' ? nextSettings.fontValue : 'custom';
  htmlElement.style.setProperty('--reader-font', fontFamily);
  htmlElement.style.setProperty('--reader-font-size', `${nextSettings.fontSize}px`);

  if (nextSettings.theme === 'custom') {
    Object.assign(inlineStyleProperties, buildCustomThemeVariables(nextSettings));
  }

  customThemeVariableNames.forEach((propertyName) => {
    if (Object.prototype.hasOwnProperty.call(inlineStyleProperties, propertyName)) {
      htmlElement.style.setProperty(propertyName, inlineStyleProperties[propertyName]);
      return;
    }

    htmlElement.style.removeProperty(propertyName);
  });

  state.appliedDocumentStyleProperties = inlineStyleProperties;
  return nextSettings;
};

const getMermaidConfig = () => {
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: getMermaidTheme(state.displaySettings),
    fontFamily: getReaderFontFamily(state.displaySettings),
    flowchart: {
      useMaxWidth: false,
      htmlLabels: true
    },
    sequence: {
      useMaxWidth: false,
      htmlLabels: true
    }
  };
};

const getBaseFileUrl = () => {
  return state.currentFileUrl || window.location.href;
};

const updateHistory = (filePath, mode) => {
  if (!mode) {
    return;
  }

  const currentLocationFile = getFilePathFromLocation();
  if (currentLocationFile === filePath && mode === 'push') {
    return;
  }

  const url = new URL(window.location.href);
  url.searchParams.set('file', filePath);
  window.history[mode === 'push' ? 'pushState' : 'replaceState']({ filePath }, '', url);
};

const getFileName = (filePath) => {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
};

const escapeHtml = (value) => {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
};

const getCodeLanguage = (codeBlock) => {
  for (const className of codeBlock.classList) {
    if (className.startsWith('language-')) {
      return className.slice('language-'.length);
    }

    if (className.startsWith('lang-')) {
      return className.slice('lang-'.length);
    }
  }

  return null;
};

const isMarkdownFile = (filePath) => {
  return markdownFilePattern.test(filePath || '');
};

// URL parsers ignore ASCII whitespace, so a tab or newline inside the scheme
// is still javascript:.
const SCHEME_CHECK_WHITESPACE = /[\t\n\v\f\r ]+/g;
const UNSAFE_URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);

const urlHasScheme = (value, schemes) => {
  if (!value || typeof value !== 'string') {
    return false;
  }

  const normalized = value.replace(SCHEME_CHECK_WHITESPACE, '').toLowerCase();
  return schemes.some((scheme) => normalized.startsWith(`${scheme}:`));
};

const isUnsafeUrl = (value) => {
  return urlHasScheme(value, ['javascript', 'vbscript']);
};

const isDisallowedLinkHref = (value) => {
  return isUnsafeUrl(value) || urlHasScheme(value, ['data']);
};

const resolveMarkdownHref = (value) => {
  if (!value || value.startsWith('#')) {
    return value;
  }

  try {
    return new URL(value, getBaseFileUrl()).toString();
  } catch (error) {
    return value;
  }
};

const sanitizeRenderedContent = (root) => {
  root.querySelectorAll('script, iframe, object, embed, link[rel="import"], meta[http-equiv="refresh"]').forEach((node) => {
    node.remove();
  });

  root.querySelectorAll('*').forEach((element) => {
    Array.from(element.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();

      if (name.startsWith('on')) {
        element.removeAttribute(attribute.name);
        return;
      }

      if (UNSAFE_URL_ATTRIBUTES.has(name) && isUnsafeUrl(value)) {
        element.removeAttribute(attribute.name);
        return;
      }

      if (name === 'href' && urlHasScheme(value, ['data'])) {
        element.removeAttribute(attribute.name);
      }
    });
  });
};

const rewriteRelativeResources = (root) => {
  root.querySelectorAll('a[href]').forEach((link) => {
    const href = link.getAttribute('href');

    if (!href || href.startsWith('#')) {
      return;
    }

    if (isDisallowedLinkHref(href)) {
      link.removeAttribute('href');
      return;
    }

    const resolvedHref = resolveMarkdownHref(href);
    if (isDisallowedLinkHref(resolvedHref)) {
      link.removeAttribute('href');
      return;
    }

    link.setAttribute('href', resolvedHref);

    if (/^(https?:|mailto:)/i.test(resolvedHref)) {
      link.rel = 'noopener noreferrer';
    }
  });

  root.querySelectorAll('img[src], source[src]').forEach((element) => {
    const src = element.getAttribute('src');

    if (!src) {
      return;
    }

    if (isUnsafeUrl(src)) {
      element.removeAttribute('src');
      return;
    }

    const resolvedSrc = resolveMarkdownHref(src);
    if (isUnsafeUrl(resolvedSrc)) {
      element.removeAttribute('src');
      return;
    }

    element.setAttribute('src', resolvedSrc);
  });
};

const loadAsset = (asset) => {
  if (!asset) {
    return Promise.resolve(null);
  }

  if (assetLoaders.has(asset.url)) {
    return assetLoaders.get(asset.url);
  }

  let loader;

  if (asset.type === 'module') {
    loader = import(asset.url);
  } else if (asset.type === 'style') {
    loader = new Promise((resolve, reject) => {
      const existing = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
        .find((element) => element.dataset.mdpAssetUrl === asset.url);

      if (existing) {
        resolve(existing);
        return;
      }

      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = asset.url;
      link.dataset.mdpAssetUrl = asset.url;
      link.onload = () => resolve(link);
      link.onerror = () => reject(new Error(`Failed to load ${asset.url}`));
      document.head.appendChild(link);
    });
  } else {
    loader = new Promise((resolve, reject) => {
      const existing = Array.from(document.querySelectorAll('script'))
        .find((element) => element.dataset.mdpAssetUrl === asset.url);

      if (existing) {
        resolve(existing);
        return;
      }

      const script = document.createElement('script');
      script.src = asset.url;
      script.dataset.mdpAssetUrl = asset.url;
      script.onload = () => resolve(script);
      script.onerror = () => reject(new Error(`Failed to load ${asset.url}`));
      document.head.appendChild(script);
    });
  }

  assetLoaders.set(asset.url, loader);
  return loader;
};

const resolveMarkedApi = async () => {
  if (state.markedApi) {
    return state.markedApi;
  }

  const asset = appApi.assets?.marked;
  if (!asset) {
    return null;
  }

  const loaded = await loadAsset(asset);
  const candidates = [
    loaded?.marked,
    loaded?.default,
    loaded,
    window.marked
  ];

  state.markedApi = candidates.find((candidate) => {
    return candidate && (typeof candidate === 'function' || typeof candidate.parse === 'function');
  }) || null;

  if (state.markedApi && !state.markedConfigured) {
    const options = {
      breaks: true,
      gfm: true
    };

    if (typeof state.markedApi.setOptions === 'function') {
      state.markedApi.setOptions(options);
    } else if (typeof state.markedApi.use === 'function') {
      state.markedApi.use(options);
    }

    state.markedConfigured = true;
  }

  return state.markedApi;
};

const resolveMermaidApi = async () => {
  if (state.mermaidApi) {
    return state.mermaidApi;
  }

  const asset = appApi.assets?.mermaid;
  if (!asset) {
    return null;
  }

  const loaded = await loadAsset(asset);
  const candidates = [
    loaded?.default,
    loaded?.mermaid,
    loaded,
    window.mermaid
  ];

  state.mermaidApi = candidates.find((candidate) => {
    return candidate && (typeof candidate.run === 'function' || typeof candidate.init === 'function');
  }) || null;

  if (state.mermaidApi && typeof state.mermaidApi.initialize === 'function') {
    const config = getMermaidConfig();
    const configKey = JSON.stringify(config);

    if (configKey !== state.mermaidConfigKey) {
      state.mermaidApi.initialize(config);
      state.mermaidConfigKey = configKey;
    }
  }

  return state.mermaidApi;
};

const highlightCodeBlocks = (root) => {
  root.querySelectorAll('pre > code').forEach((codeBlock) => {
    const language = getCodeLanguage(codeBlock);

    if (language === 'mermaid') {
      return;
    }

    const result = appApi.highlightCode(codeBlock.textContent || '', language);
    if (!result || !result.html) {
      return;
    }

    codeBlock.innerHTML = result.html;
    codeBlock.classList.add('hljs');

    if (result.language) {
      codeBlock.classList.add(`language-${result.language}`);
    }
  });
};

const renderMermaidBlocks = async (root) => {
  const mermaid = await resolveMermaidApi();
  if (!mermaid) {
    return;
  }

  const blocks = Array.from(root.querySelectorAll('pre > code.language-mermaid, pre > code.lang-mermaid'))
    .map((codeBlock) => {
      const source = codeBlock.textContent || '';
      const wrapper = document.createElement('div');
      wrapper.className = 'mermaid-block';

      const diagram = document.createElement('div');
      diagram.className = 'mermaid';
      diagram.textContent = source;

      wrapper.appendChild(diagram);
      codeBlock.closest('pre').replaceWith(wrapper);

      return {
        source,
        wrapper,
        diagram
      };
    });

  if (blocks.length === 0) {
    return;
  }

  try {
    const nodes = blocks.map((block) => block.diagram);

    if (typeof mermaid.run === 'function') {
      await mermaid.run({ nodes });
      return;
    }

    if (typeof mermaid.init === 'function') {
      mermaid.init(undefined, nodes);
    }
  } catch (error) {
    console.error(error);
    blocks.forEach((block) => {
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.className = 'language-mermaid';
      code.textContent = block.source;
      pre.appendChild(code);
      block.wrapper.replaceWith(pre);
    });
  }
};


// GitHub-style heading anchors, so in-document links such as [Title](#title)
// find their target. Matches github-slugger: lowercase, drop punctuation
// (keep letters, marks, numbers, underscores, hyphens), spaces become hyphens,
// and repeated slugs get -1, -2, and so on.
const HEADING_SLUG_STRIP = /[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu;

const createHeadingSlugger = () => {
  const occurrences = new Map();

  const slug = (value) => {
    const base = String(value || '')
      .trim()
      .toLowerCase()
      .replace(HEADING_SLUG_STRIP, '')
      .replace(/ /g, '-');
    let candidate = base;

    while (occurrences.has(candidate)) {
      const next = (occurrences.get(base) || 0) + 1;
      occurrences.set(base, next);
      candidate = base + '-' + next;
    }

    occurrences.set(candidate, 0);
    return candidate;
  };

  const reserve = (id) => {
    if (id && !occurrences.has(id)) {
      occurrences.set(id, 0);
    }
  };

  return { slug, reserve };
};

const addHeadingIds = (root) => {
  const slugger = createHeadingSlugger();
  const headings = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'));

  headings.forEach((heading) => {
    if (heading.hasAttribute('id')) {
      slugger.reserve(heading.getAttribute('id'));
    }
  });

  headings.forEach((heading) => {
    if (!heading.hasAttribute('id')) {
      heading.setAttribute('id', slugger.slug(heading.textContent));
    }
  });
};

const findFragmentTarget = (fragment) => {
  let id = fragment;

  try {
    id = decodeURIComponent(fragment);
  } catch (error) {
    id = fragment;
  }

  if (!id) {
    return null;
  }

  const byId = document.getElementById(id);
  if (byId) {
    return byId;
  }

  return Array.from(markdownContainer.querySelectorAll('a[name]'))
    .find((anchor) => anchor.getAttribute('name') === id) || null;
};

// Scrolls to the target of an in-document "#fragment" link. Returns true when
// the link was handled (including a bare "#" link, which scrolls to the top).
const scrollToFragmentLink = (href) => {
  if (!href || !href.startsWith('#')) {
    return false;
  }

  const fragment = href.slice(1);
  if (!fragment) {
    window.scrollTo({ top: 0, left: 0 });
    return true;
  }

  const target = findFragmentTarget(fragment);
  if (!target) {
    return false;
  }

  target.scrollIntoView();
  return true;
};

const parseMarkdown = async (content) => {
  const markedApi = await resolveMarkedApi();

  if (!markedApi) {
    return null;
  }

  if (typeof markedApi.parse === 'function') {
    return markedApi.parse(content);
  }

  if (typeof markedApi === 'function') {
    return markedApi(content);
  }

  return null;
};

const renderPlainText = (content) => {
  const pre = document.createElement('pre');
  pre.textContent = content;
  markdownContainer.replaceChildren(pre);
};

const renderDocumentContent = async (rawContent, renderToken) => {
  const emojified = appApi.emojify(rawContent);
  const renderedHtml = await parseMarkdown(emojified);

  if (renderToken !== state.renderToken) {
    return;
  }

  if (!renderedHtml) {
    renderPlainText(rawContent);
    return;
  }

  markdownContainer.innerHTML = renderedHtml;
  sanitizeRenderedContent(markdownContainer);
  addHeadingIds(markdownContainer);
  rewriteRelativeResources(markdownContainer);
  highlightCodeBlocks(markdownContainer);
  await renderMermaidBlocks(markdownContainer);
};

const populatePresetFontOptions = () => {
  fontSelect.replaceChildren();
  fontSelect.disabled = false;

  DISPLAY_FONTS.forEach((font) => {
    const option = document.createElement('option');
    option.value = font.value;
    option.textContent = font.label;
    fontSelect.appendChild(option);
  });
};

const populateSystemFontOptions = (systemFonts) => {
  fontSelect.replaceChildren();

  if (!systemFonts || systemFonts.length === 0) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No system fonts found';
    fontSelect.appendChild(option);
    fontSelect.disabled = true;
    return;
  }

  fontSelect.disabled = false;

  systemFonts.forEach((fontFamily) => {
    const option = document.createElement('option');
    option.value = fontFamily;
    option.textContent = fontFamily;
    fontSelect.appendChild(option);
  });
};

const ensureSystemFontsLoaded = async () => {
  if (!state.systemFontsPromise) {
    state.systemFontsPromise = appApi.getSystemFonts()
      .then((systemFonts) => {
        state.systemFonts = Array.isArray(systemFonts) ? systemFonts : [];
        populateSystemFontOptions(state.systemFonts);
        return state.systemFonts;
      })
      .catch((error) => {
        console.error(error);
        state.systemFonts = [];
        populateSystemFontOptions([]);
        return [];
      });
  }

  return state.systemFontsPromise;
};

const getSelectedFontType = () => {
  return fontTypeRadios.find((radio) => radio.checked)?.value || DEFAULT_DISPLAY_SETTINGS.fontType;
};

const syncFontSelectOptions = async (fontType, selectedValue) => {
  if (fontType === 'system') {
    await ensureSystemFontsLoaded();
    populateSystemFontOptions(state.systemFonts);

    if (selectedValue && !Array.from(fontSelect.options).some((option) => option.value === selectedValue)) {
      const option = document.createElement('option');
      option.value = selectedValue;
      option.textContent = selectedValue;
      fontSelect.appendChild(option);
    }

    fontSelect.value = selectedValue || fontSelect.options[0]?.value || '';
    return;
  }

  populatePresetFontOptions();
  fontSelect.value = displayFontMap.has(selectedValue) ? selectedValue : DEFAULT_DISPLAY_SETTINGS.fontValue;
};

const getDialogDisplaySettings = () => {
  const theme = themeSelect.value;
  const fontType = getSelectedFontType();
  const fontValue = fontSelect.value;

  return normalizeDisplaySettings({
    theme,
    fontType,
    fontValue,
    fontSize: fontSizeInput.value,
    backgroundColor: backgroundColorInput.value,
    foregroundColor: foregroundColorInput.value
  });
};

const updateDialogPreview = () => {
  const draftSettings = getDialogDisplaySettings();
  const contrastRatio = getContrastRatio(draftSettings.backgroundColor, draftSettings.foregroundColor);

  applyPreviewTheme(draftSettings);

  contrastSummary.textContent = `Contrast ${contrastRatio.toFixed(2)}:1${contrastRatio >= 4.5 ? ' meets WCAG AA for body text.' : ' is below WCAG AA for body text.'}`;
  contrastSummary.dataset.contrastState = contrastRatio >= 4.5 ? 'pass' : 'warn';
  if (contrastRatio < 4.5) {
    contrastSummary.style.color = '#ffb4a2';
  }

  state.dialogDraftDisplaySettings = draftSettings;
  updateThemePresetSelection(draftSettings.theme);
};

const buildThemeCardStyleProperties = (theme) => {
  const darkSurface = isDarkColor(theme.backgroundColor);

  return {
    '--theme-card-bg': theme.backgroundColor,
    '--theme-card-panel': mixHexColors(theme.backgroundColor, theme.foregroundColor, darkSurface ? 0.14 : 0.04),
    '--theme-card-text': theme.foregroundColor,
    '--theme-card-muted': mixHexColors(theme.foregroundColor, theme.backgroundColor, 0.34),
    '--theme-card-accent': theme.accentColor,
    '--theme-card-border': toRgba(theme.foregroundColor, darkSurface ? 0.18 : 0.14),
    '--theme-card-shadow': darkSurface
      ? '0 18px 36px rgba(0, 0, 0, 0.28)'
      : '0 14px 28px rgba(37, 31, 24, 0.12)'
  };
};

const populateThemeOptions = () => {
  themeSelect.replaceChildren();

  DISPLAY_THEME_PRESETS.forEach((theme) => {
    const option = document.createElement('option');
    option.value = theme.value;
    option.textContent = theme.label;
    themeSelect.appendChild(option);
  });

  const customOption = document.createElement('option');
  customOption.value = 'custom';
  customOption.textContent = 'Custom';
  themeSelect.appendChild(customOption);
};

const updateThemePresetSelection = (selectedTheme) => {
  if (!themePresetGrid) {
    return;
  }

  const selectedValue = displayThemeMap.has(selectedTheme) ? selectedTheme : null;

  themePresetGrid.querySelectorAll('.theme-preset-card').forEach((card) => {
    const isSelected = card.dataset.themeValue === selectedValue;
    card.dataset.selected = isSelected ? 'true' : 'false';
    card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
  });
};

const renderThemePresetCards = () => {
  if (!themePresetGrid) {
    return;
  }

  themePresetGrid.replaceChildren();

  DISPLAY_THEME_PRESETS.forEach((theme) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'theme-preset-card';
    card.dataset.themeValue = theme.value;
    card.setAttribute('aria-pressed', 'false');

    Object.entries(buildThemeCardStyleProperties(theme)).forEach(([name, value]) => {
      card.style.setProperty(name, value);
    });

    const surface = document.createElement('span');
    surface.className = 'theme-preset-card-surface';

    const eyebrow = document.createElement('span');
    eyebrow.className = 'theme-preset-card-eyebrow';
    eyebrow.textContent = theme.label;

    const title = document.createElement('span');
    title.className = 'theme-preset-card-title';
    title.textContent = 'Readable markdown';

    const body = document.createElement('span');
    body.className = 'theme-preset-card-body';
    body.textContent = theme.description;

    const accent = document.createElement('span');
    accent.className = 'theme-preset-card-accent';
    accent.textContent = 'Inline code, quotes, and links stay distinct.';

    const meta = document.createElement('span');
    meta.className = 'theme-preset-card-meta';
    meta.textContent = `${theme.backgroundColor} / ${theme.foregroundColor}`;

    surface.append(eyebrow, title, body, accent);
    card.append(surface, meta);
    card.addEventListener('click', () => {
      themeSelect.value = theme.value;
      handleThemeSelectionChange();
    });

    themePresetGrid.appendChild(card);
  });
};

const syncDialogControls = (displaySettings) => {
  const nextSettings = normalizeDisplaySettings(displaySettings);

  themeSelect.value = nextSettings.theme;
  fontTypeRadios.forEach((radio) => {
    radio.checked = radio.value === nextSettings.fontType;
  });
  backgroundColorInput.value = nextSettings.backgroundColor;
  foregroundColorInput.value = nextSettings.foregroundColor;
  fontSizeInput.value = String(nextSettings.fontSize);
  state.dialogDraftDisplaySettings = nextSettings;

  return syncFontSelectOptions(nextSettings.fontType, nextSettings.fontValue)
    .then(() => {
      updateDialogPreview();
    });
};

const setEditorPathField = (editorPath) => {
  const nextPath = typeof editorPath === 'string' ? editorPath : '';
  state.dialogDraftEditorPath = nextPath;
  editorPathInput.value = nextPath;
};

const openReaderSettingsDialog = async () => {
  const editorPath = await appApi.getEditorPath();
  state.savedEditorPath = typeof editorPath === 'string' ? editorPath : '';
  setEditorPathField(state.savedEditorPath);
  await syncDialogControls(state.displaySettings);
  state.settingsReturnFocusTarget = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
  document.documentElement.dataset.settingsOpen = 'true';
  readerSettingsShell.hidden = false;
  window.requestAnimationFrame(() => {
    themeSelect.focus();
  });
};

const focusReaderSurface = () => {
  if (typeof markdownContainer.focus === 'function') {
    markdownContainer.focus();
  }
};

const closeReaderSettingsDialog = ({ restoreFocus = true } = {}) => {
  if (!readerSettingsShell.hidden) {
    if (
      document.activeElement instanceof HTMLElement &&
      readerSettingsShell.contains(document.activeElement) &&
      typeof document.activeElement.blur === 'function'
    ) {
      document.activeElement.blur();
    }

    readerSettingsShell.hidden = true;
    delete document.documentElement.dataset.settingsOpen;

    const focusTarget = restoreFocus &&
      state.settingsReturnFocusTarget &&
      state.settingsReturnFocusTarget.isConnected &&
      !readerSettingsShell.contains(state.settingsReturnFocusTarget) &&
      typeof state.settingsReturnFocusTarget.focus === 'function'
      ? state.settingsReturnFocusTarget
      : markdownContainer;

    state.settingsReturnFocusTarget = null;

    window.requestAnimationFrame(() => {
      if (typeof focusTarget.focus === 'function') {
        focusTarget.focus();
        return;
      }

      focusReaderSurface();
    });
    return;
  }

  state.settingsReturnFocusTarget = null;

  if (!restoreFocus) {
    focusReaderSurface();
  }
};

const prepareForQuit = () => {
  closeFindBar({ restoreFocus: false });
  closeReaderSettingsDialog({ restoreFocus: false });

  if (document.activeElement instanceof HTMLElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }

  window.requestAnimationFrame(() => {
    focusReaderSurface();
  });
};

const handleThemeSelectionChange = () => {
  if (themeSelect.value !== 'custom') {
    const presetTheme = displayThemeMap.get(themeSelect.value) || displayThemeMap.get(DEFAULT_DISPLAY_SETTINGS.theme);
    backgroundColorInput.value = presetTheme.backgroundColor;
    foregroundColorInput.value = presetTheme.foregroundColor;
  }

  updateDialogPreview();
};

const handleColorInputChange = () => {
  themeSelect.value = 'custom';
  updateDialogPreview();
};

const handleFontTypeChange = async () => {
  const nextFontType = getSelectedFontType();
  const selectedValue = state.dialogDraftDisplaySettings.fontType === nextFontType
    ? state.dialogDraftDisplaySettings.fontValue
    : nextFontType === 'preset'
      ? DEFAULT_DISPLAY_SETTINGS.fontValue
      : '';

  await syncFontSelectOptions(nextFontType, selectedValue);
  updateDialogPreview();
};

const restoreDefaultDisplaySettings = () => {
  void syncDialogControls(DEFAULT_DISPLAY_SETTINGS);
};

const initReaderSettingsDialog = async () => {
  populateThemeOptions();
  populatePresetFontOptions();
  renderThemePresetCards();

  readerSettingsShell.addEventListener('click', (event) => {
    if (event.target === readerSettingsShell) {
      closeReaderSettingsDialog();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || readerSettingsShell.hidden) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    closeReaderSettingsDialog();
  }, true);

  readerSettingsDialog.querySelectorAll('[data-dialog-close]').forEach((button) => {
    button.addEventListener('click', () => {
      closeReaderSettingsDialog();
    });
  });

  themeSelect.addEventListener('change', () => {
    handleThemeSelectionChange();
  });

  fontTypeRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      void handleFontTypeChange();
    });
  });

  fontSelect.addEventListener('change', () => {
    updateDialogPreview();
  });

  fontSizeInput.addEventListener('input', () => {
    updateDialogPreview();
  });

  backgroundColorInput.addEventListener('input', () => {
    handleColorInputChange();
  });

  foregroundColorInput.addEventListener('input', () => {
    handleColorInputChange();
  });

  resetDisplaySettingsButton.addEventListener('click', () => {
    restoreDefaultDisplaySettings();
  });

  chooseEditorButton.addEventListener('click', async () => {
    chooseEditorButton.disabled = true;

    try {
      const files = await appApi.selectEditor(state.dialogDraftEditorPath);
      if (readerSettingsShell.hidden || files.length === 0) {
        return;
      }

      setEditorPathField(files[0]);
    } finally {
      chooseEditorButton.disabled = false;
    }
  });

  readerSettingsForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    saveDisplaySettingsButton.disabled = true;

    try {
      if (state.dialogDraftEditorPath && state.dialogDraftEditorPath !== state.savedEditorPath) {
        state.savedEditorPath = await appApi.setEditorPath(state.dialogDraftEditorPath);
        state.dialogDraftEditorPath = state.savedEditorPath;
      }

      await appApi.setDisplaySettings(getDialogDisplaySettings());
      closeReaderSettingsDialog();
    } finally {
      saveDisplaySettingsButton.disabled = false;
    }
  });
};

const initFindBar = () => {
  findInput.addEventListener('input', () => {
    applyFindQuery(findInput.value);
  });

  findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      jumpToFindMatch(event.shiftKey ? -1 : 1);

      if (state.findMatchElements.length > 0) {
        window.requestAnimationFrame(() => {
          focusReaderSurface();
        });
      }

      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      closeFindBar();
    }
  });

  findPreviousButton.addEventListener('click', () => {
    jumpToFindMatch(-1);
  });

  findNextButton.addEventListener('click', () => {
    jumpToFindMatch(1);
  });

  findCloseButton.addEventListener('click', () => {
    closeFindBar();
  });

  updateFindStatus();
};

const initKeyboardShortcuts = () => {
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) {
      return;
    }

    const key = event.key.toLowerCase();
    const editableTarget = isEditableElement(event.target);
    const hasPrimaryModifier = event.metaKey || event.ctrlKey;

    if (hasPrimaryModifier && !event.altKey && key === 'f') {
      event.preventDefault();
      openFindBar({ prefillFromSelection: true });
      return;
    }

    if (!readerSettingsShell.hidden) {
      return;
    }

    if (event.key === 'Escape' && !findShell.hidden) {
      event.preventDefault();
      closeFindBar();
      return;
    }

    if (event.metaKey || event.ctrlKey || event.altKey || editableTarget) {
      return;
    }

    if (event.key === '/') {
      event.preventDefault();
      openFindBar({ prefillFromSelection: false });
      return;
    }

    if (key === 'n' && state.findQuery) {
      event.preventDefault();
      jumpToFindMatch(event.shiftKey ? -1 : 1);
    }
  });
};

// The exported file lives in the temp folder, so a <base href> pointing at the
// Markdown folder makes "#fragment" links resolve to that folder. Resolve any
// URL that is still relative against the Markdown folder, then omit <base>.
const RELATIVE_URL_ATTRIBUTES = ['href', 'src', 'poster', 'data', 'action', 'formaction'];

const resolveExportUrl = (value, baseHref) => {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return value;
  }

  try {
    return new URL(trimmed, baseHref).toString();
  } catch (error) {
    return value;
  }
};

const resolveExportSrcset = (value, baseHref) => {
  return String(value || '').split(',').map((candidate) => {
    const parts = candidate.trim().split(/\s+/);
    if (!parts[0]) {
      return candidate.trim();
    }
    parts[0] = resolveExportUrl(parts[0], baseHref);
    return parts.join(' ');
  }).join(', ');
};

const resolveExportCssUrls = (css, baseHref) => {
  return String(css || '').replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, quote, url) => {
    return 'url(' + quote + resolveExportUrl(url, baseHref) + quote + ')';
  });
};

const makeExportUrlsAbsolute = (root, baseHref) => {
  root.querySelectorAll('*').forEach((element) => {
    RELATIVE_URL_ATTRIBUTES.forEach((name) => {
      if (element.hasAttribute(name)) {
        element.setAttribute(name, resolveExportUrl(element.getAttribute(name), baseHref));
      }
    });

    if (element.hasAttribute('srcset')) {
      element.setAttribute('srcset', resolveExportSrcset(element.getAttribute('srcset'), baseHref));
    }

    if (element.hasAttribute('style')) {
      element.setAttribute('style', resolveExportCssUrls(element.getAttribute('style'), baseHref));
    }
  });
};

const buildStandaloneHtml = () => {
  const title = state.currentFile ? `${getFileName(state.currentFile)} · mdp` : 'mdp';
  const baseHref = state.currentFileUrl ? new URL('.', state.currentFileUrl).toString() : window.location.href;
  const htmlAttributes = [
    `data-theme="${escapeHtml(state.displaySettings.theme)}"`,
    `data-font="${escapeHtml(state.displaySettings.fontType === 'preset' ? state.displaySettings.fontValue : 'custom')}"`
  ].join(' ');
  const inlineStyle = serializeInlineStyleProperties(state.appliedDocumentStyleProperties);
  const styles = Array.from(document.styleSheets)
    .map((styleSheet) => {
      try {
        return Array.from(styleSheet.cssRules).map((rule) => rule.cssText).join('\n');
      } catch (error) {
        return '';
      }
    })
    .filter(Boolean)
    .join('\n\n');

  const exportRoot = markdownContainer.cloneNode(true);
  makeExportUrlsAbsolute(exportRoot, baseHref);
  const exportStyles = resolveExportCssUrls(styles, baseHref);

  return `<!DOCTYPE html>
<html lang="en" ${htmlAttributes} style="${escapeHtml(inlineStyle)}">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
    <style>${exportStyles}</style>
  </head>
  <body>
    <main class="container">
      <article class="md">${exportRoot.innerHTML}</article>
    </main>
  </body>
</html>
`;
};

const rerenderCurrentDocument = async () => {
  if (!state.currentFile) {
    return;
  }

  const renderToken = ++state.renderToken;
  const previousScrollY = window.scrollY;

  try {
    await renderDocumentContent(state.currentRawContent, renderToken);
    rerunFindQuery();
  } catch (error) {
    console.error(error);
    showStateCard('Unable to update preview', error.message || 'An unexpected error occurred while applying display settings.', state.currentRawContent || null);
    return;
  }

  if (renderToken === state.renderToken) {
    window.scrollTo({ top: previousScrollY, left: 0, behavior: 'auto' });
  }
};

const renderFile = async (filePath, { historyMode = 'replace' } = {}) => {
  if (!filePath) {
    state.currentFile = null;
    state.currentFileUrl = null;
    state.currentRawContent = '';
    state.findMatchElements = [];
    state.activeFindMatchIndex = -1;
    updateFindStatus();
    document.title = 'mdp';
    showStateCard('No file selected', 'Launch mdp with a markdown file to preview.');
    return;
  }

  const renderToken = ++state.renderToken;
  state.currentFile = filePath;
  state.currentFileUrl = appApi.toFileUrl(filePath);
  document.title = `${getFileName(filePath)} · mdp`;
  updateHistory(filePath, historyMode);

  let rawContent = '';

  try {
    rawContent = await appApi.readFile(filePath);
    if (renderToken !== state.renderToken) {
      return;
    }
    state.currentRawContent = rawContent;
    await renderDocumentContent(rawContent, renderToken);
    rerunFindQuery();
  } catch (error) {
    console.error(error);
    showStateCard('Unable to render file', error.message || 'An unexpected error occurred.', rawContent || null);
  } finally {
    if (renderToken === state.renderToken) {
      try {
        await appApi.watchFile(filePath);
      } catch (error) {
        console.error(error);
      }
    }
  }
};

const selectEditorPath = async () => {
  const files = await appApi.selectEditor();

  if (files.length === 0) {
    return null;
  }

  return appApi.setEditorPath(files[0]);
};

const editCurrentFile = async () => {
  if (!state.currentFile) {
    return;
  }

  let editorPath = await appApi.getEditorPath();
  if (!editorPath) {
    editorPath = await selectEditorPath();
  }

  if (!editorPath) {
    return;
  }

  try {
    await appApi.launchEditor(editorPath, state.currentFile);
  } catch (error) {
    console.error(error);
    showStateCard('Unable to open editor', error.message || 'The configured editor could not be launched.');
  }
};

const viewCurrentFileAsHtml = async () => {
  if (!state.currentFile) {
    return;
  }

  try {
    await appApi.exportHtml({
      filePath: state.currentFile,
      html: buildStandaloneHtml()
    });
  } catch (error) {
    console.error(error);
    showStateCard('Unable to open HTML preview', error.message || 'The rendered document could not be exported.');
  }
};

const handleLinkClick = async (event) => {
  const link = event.target.closest('a[href]');
  if (!link) {
    return;
  }

  const href = link.getAttribute('href');
  if (!href) {
    return;
  }

  if (href.startsWith('#')) {
    // Handle in-document links here instead of letting the browser navigate.
    event.preventDefault();
    scrollToFragmentLink(href);
    return;
  }

  if (isDisallowedLinkHref(href)) {
    event.preventDefault();
    return;
  }

  let resolvedUrl;

  try {
    resolvedUrl = new URL(href, getBaseFileUrl());
  } catch (error) {
    return;
  }

  if (isDisallowedLinkHref(resolvedUrl.href)) {
    event.preventDefault();
    return;
  }

  if (['http:', 'https:', 'mailto:'].includes(resolvedUrl.protocol)) {
    event.preventDefault();
    await appApi.openExternal(resolvedUrl.toString());
    return;
  }

  if (resolvedUrl.protocol !== 'file:') {
    return;
  }

  const nextFilePath = appApi.fromFileUrl(resolvedUrl.toString());

  if (isMarkdownFile(nextFilePath)) {
    event.preventDefault();
    await renderFile(nextFilePath, { historyMode: 'push' });
    window.scrollTo({ top: 0, left: 0 });
    return;
  }

  event.preventDefault();
  await appApi.openPath(resolvedUrl.toString());
};

const initMenuActions = () => {
  appApi.onMenuAction(async ({ action, displaySettings, filePath }) => {
    if (action === 'open-find') {
      openFindBar({ prefillFromSelection: true });
      return;
    }

    if (action === 'open-file') {
      await renderFile(filePath, { historyMode: 'replace' });
      return;
    }

    if (action === 'edit-file') {
      await editCurrentFile();
      return;
    }

    if (action === 'view-as-html') {
      await viewCurrentFileAsHtml();
      return;
    }

    if (action === 'open-reader-settings') {
      await openReaderSettingsDialog();
      return;
    }

    if (action === 'apply-display-settings') {
      applyDisplaySettings(displaySettings);
      await syncDialogControls(displaySettings);
      await rerenderCurrentDocument();
      return;
    }

    if (action === 'prepare-for-quit') {
      prepareForQuit();
    }
  });
};

const initFileWatching = () => {
  appApi.onFileChanged(async ({ filePath }) => {
    if (filePath !== state.currentFile) {
      return;
    }

    await renderFile(filePath, { historyMode: null });
  });
};

const resolveInitialFilePath = async () => {
  const locationFile = getFilePathFromLocation();
  if (locationFile) {
    return locationFile;
  }

  const fileState = await appApi.consumeFile();
  return fileState?.filePath || fileState?.name || null;
};

const initHistory = () => {
  window.addEventListener('popstate', async (event) => {
    const nextFilePath = event.state?.filePath || getFilePathFromLocation();
    if (!nextFilePath || nextFilePath === state.currentFile) {
      return;
    }

    await renderFile(nextFilePath, { historyMode: null });
  });
};

const init = async () => {
  document.addEventListener('click', (event) => {
    void handleLinkClick(event);
  });

  window.addEventListener('beforeunload', () => {
    void appApi.unwatchFile();
  });

  await initReaderSettingsDialog();
  initFindBar();
  applyDisplaySettings(await appApi.getDisplaySettings());
  initMenuActions();
  initFileWatching();
  initHistory();
  initKeyboardShortcuts();

  const filePath = await resolveInitialFilePath();
  await renderFile(filePath, { historyMode: 'replace' });
};

init().catch((error) => {
  console.error(error);
  showStateCard('Renderer failed to start', error.message || 'An unexpected startup error occurred.');
});
