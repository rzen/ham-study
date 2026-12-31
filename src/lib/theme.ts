// Light or dark. Until the user picks, the page follows the system; the pick
// is kept apart from the study session and is not part of an exported file.

export type Theme = 'light' | 'dark';

export const THEME_KEY = 'ham-study:theme';

export const effectiveTheme = (chosen: string | undefined, systemDark: boolean): Theme =>
  chosen === 'light' || chosen === 'dark' ? chosen : systemDark ? 'dark' : 'light';
