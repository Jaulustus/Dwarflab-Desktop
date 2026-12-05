/**
 * Eigenes Theme (Farben) + Logo — lokal gespeichert.
 */

export type BrandTheme = {
  accent: string;
  bg: string;
  panel: string;
  text: string;
  logoDataUrl: string | null;
};

const KEY = 'dwarf.brandTheme';

const DEFAULTS: BrandTheme = {
  accent: '#e24b3d',
  bg: '#0a0404',
  panel: '#1c1010',
  text: '#f3e8e6',
  logoDataUrl: null,
};

export function loadBrandTheme(): BrandTheme {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<BrandTheme>;
    return {
      accent: parsed.accent || DEFAULTS.accent,
      bg: parsed.bg || DEFAULTS.bg,
      panel: parsed.panel || DEFAULTS.panel,
      text: parsed.text || DEFAULTS.text,
      logoDataUrl: parsed.logoDataUrl ?? null,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveBrandTheme(theme: BrandTheme): void {
  localStorage.setItem(KEY, JSON.stringify(theme));
}

export function applyBrandTheme(theme: BrandTheme): void {
  const root = document.documentElement.style;
  root.setProperty('--accent', theme.accent);
  root.setProperty('--bg', theme.bg);
  root.setProperty('--panel', theme.panel);
  root.setProperty('--text', theme.text);
  // abgeleitete Weichmacher
  root.setProperty('--accent-soft', theme.accent + '33');

  const brand = document.querySelector('.brand');
  if (!brand) return;
  let img = brand.querySelector<HTMLImageElement>('img.brand-logo');
  if (theme.logoDataUrl) {
    if (!img) {
      img = document.createElement('img');
      img.className = 'brand-logo';
      img.alt = 'Logo';
      brand.prepend(img);
    }
    img.src = theme.logoDataUrl;
    img.hidden = false;
    brand.classList.add('has-logo');
  } else if (img) {
    img.remove();
    brand.classList.remove('has-logo');
  }
}

export function resetBrandTheme(): BrandTheme {
  const t = { ...DEFAULTS };
  saveBrandTheme(t);
  // CSS-Variablen auf Theme-Defaults zurück (data-theme übernimmt)
  const root = document.documentElement.style;
  root.removeProperty('--accent');
  root.removeProperty('--bg');
  root.removeProperty('--panel');
  root.removeProperty('--text');
  root.removeProperty('--accent-soft');
  const brand = document.querySelector('.brand');
  brand?.querySelector('img.brand-logo')?.remove();
  brand?.classList.remove('has-logo');
  return t;
}

export function readLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Bitte eine Bilddatei wählen (PNG/JPG/SVG/WebP).'));
      return;
    }
    if (file.size > 1_500_000) {
      reject(new Error('Logo max. ca. 1,5 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Logo konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}
