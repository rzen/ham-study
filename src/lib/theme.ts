// Light or dark. Until the user picks, the page follows the system; the pick
// is kept apart from the study session and is not part of an exported file.

export type Theme = 'light' | 'dark';

export const THEME_KEY = 'ham-study:theme';

export const effectiveTheme = (chosen: string | undefined, systemDark: boolean): Theme =>
  chosen === 'light' || chosen === 'dark' ? chosen : systemDark ? 'dark' : 'light';

// The browser half, shared by the two switches: the rail's and the footer's.
// The theme in effect is data-theme on <html> (put there before paint by the
// script in Base.astro, which also follows other tabs), else the system's.

const systemDark = () => matchMedia('(prefers-color-scheme: dark)');

export const currentTheme = (): Theme => effectiveTheme(document.documentElement.dataset.theme, systemDark().matches);

/** Makes a theme the choice for the whole site. */
export function chooseTheme(next: Theme): void {
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage refused: the choice lasts as long as this page.
  }
}

/** Calls back whenever the theme in effect may have changed; returns the way to stop. */
export function watchTheme(onChange: (theme: Theme) => void): () => void {
  const update = () => onChange(currentTheme());
  const observer = new MutationObserver(update);
  const system = systemDark();
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  system.addEventListener('change', update);
  return () => {
    observer.disconnect();
    system.removeEventListener('change', update);
  };
}
