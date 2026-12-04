export type Lang = 'de' | 'en';
export type Theme = 'dark' | 'light' | 'system';

const STRINGS = {
  de: {
    'tab.live': 'Live',
    'tab.atlas': 'Atlas',
    'tab.transfer': 'Transfer',
    'tab.hilfe': 'Hilfe',
    'tab.einstellungen': 'Einstellungen',
    'status.disconnected': 'Nicht verbunden',
    'connect': 'Verbinden',
    'disconnect': 'Trennen',
    'live.start': 'Live starten',
    'live.stop': 'Live stoppen',
    'live.none': 'Kein Livebild',
    'photo': 'Foto',
    'autofocus': 'Autofokus',
    'cam.tele': 'Tele',
    'cam.wide': 'Weit',
    'auto.params': 'Auto-Parameter',
    'filter': 'Filter',
    'exposure': 'Belichtung',
    'gain': 'Gain',
    'focus.manual': 'Fokus manuell',
    'focus.hint': 'Klick = Schritt · Halten = kontinuierlich',
    'settings.title': 'Einstellungen',
    'settings.appearance': 'Darstellung',
    'settings.theme': 'Design',
    'settings.theme.dark': 'Dunkel',
    'settings.theme.light': 'Hell',
    'settings.theme.system': 'System',
    'settings.language': 'Sprache',
    'settings.lang.de': 'Deutsch',
    'settings.lang.en': 'English',
    'settings.hint': 'Änderungen werden lokal gespeichert.',
    'cli.title': 'Protokoll',
    'cli.clear': 'Leeren',
    'hilfe.title': 'Hilfe',
  },
  en: {
    'tab.live': 'Live',
    'tab.atlas': 'Atlas',
    'tab.transfer': 'Transfer',
    'tab.hilfe': 'Help',
    'tab.einstellungen': 'Settings',
    'status.disconnected': 'Not connected',
    'connect': 'Connect',
    'disconnect': 'Disconnect',
    'live.start': 'Start live',
    'live.stop': 'Stop live',
    'live.none': 'No live view',
    'photo': 'Photo',
    'autofocus': 'Autofocus',
    'cam.tele': 'Tele',
    'cam.wide': 'Wide',
    'auto.params': 'Auto parameters',
    'filter': 'Filter',
    'exposure': 'Exposure',
    'gain': 'Gain',
    'focus.manual': 'Manual focus',
    'focus.hint': 'Click = step · Hold = continuous',
    'settings.title': 'Settings',
    'settings.appearance': 'Appearance',
    'settings.theme': 'Theme',
    'settings.theme.dark': 'Dark',
    'settings.theme.light': 'Light',
    'settings.theme.system': 'System',
    'settings.language': 'Language',
    'settings.lang.de': 'Deutsch',
    'settings.lang.en': 'English',
    'settings.hint': 'Changes are saved locally.',
    'cli.title': 'Log',
    'cli.clear': 'Clear',
    'hilfe.title': 'Help',
  },
} as const;

export type I18nKey = keyof (typeof STRINGS)['de'];

let currentLang: Lang = 'en';

export function getLang(): Lang {
  return currentLang;
}

export function t(key: I18nKey): string {
  return STRINGS[currentLang][key] ?? STRINGS.de[key] ?? key;
}

export function setLang(lang: Lang): void {
  currentLang = lang;
  document.documentElement.lang = lang;
  localStorage.setItem('ui-lang', lang);
  applyI18nDom();
}

export function loadLang(): Lang {
  const raw = localStorage.getItem('ui-lang');
  return raw === 'en' || raw === 'de' ? raw : 'en';
}

export function applyI18nDom(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.dataset['i18n'] as I18nKey | undefined;
    if (!key) continue;
    el.textContent = t(key);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    const key = el.dataset['i18nAria'] as I18nKey | undefined;
    if (!key) continue;
    el.setAttribute('aria-label', t(key));
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const key = el.dataset['i18nTitle'] as I18nKey | undefined;
    if (!key) continue;
    el.title = t(key);
  }
}

export function resolveTheme(theme: Theme): 'dark' | 'light' {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return theme;
}

export function applyTheme(theme: Theme): void {
  localStorage.setItem('ui-theme', theme);
  document.documentElement.dataset['theme'] = resolveTheme(theme);
  document.documentElement.style.colorScheme = resolveTheme(theme);
}

export function loadTheme(): Theme {
  const raw = localStorage.getItem('ui-theme');
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'dark';
}

export function initUiPrefs(): { lang: Lang; theme: Theme } {
  const lang = loadLang();
  const theme = loadTheme();
  currentLang = lang;
  document.documentElement.lang = lang;
  applyTheme(theme);
  applyI18nDom();
  return { lang, theme };
}
