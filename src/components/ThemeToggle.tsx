import { useEffect, useState } from 'preact/hooks';
import { THEME_KEY, effectiveTheme, type Theme } from '../lib/theme';
import { Icon } from './Icons';

/** Shows the theme in effect; pressing one makes it the choice for the whole site. */
export function ThemeToggle() {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const current = () => effectiveTheme(root.dataset.theme, system.matches);
  const [theme, setTheme] = useState<Theme>(current);

  useEffect(() => {
    const update = () => setTheme(current());
    const observer = new MutationObserver(update);
    observer.observe(root, { attributeFilter: ['data-theme'] });
    system.addEventListener('change', update);
    return () => {
      observer.disconnect();
      system.removeEventListener('change', update);
    };
  }, []);

  const choose = (next: Theme) => {
    root.dataset.theme = next;
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage refused: the choice lasts as long as this page.
    }
  };

  return (
    <div class="segmented" role="group" aria-label="Theme">
      {(['light', 'dark'] as const).map((t) => (
        <button key={t} type="button" aria-pressed={theme === t} onClick={() => choose(t)}>
          <Icon name={t === 'light' ? 'sun' : 'moon'} /> {t === 'light' ? 'Light' : 'Dark'}
        </button>
      ))}
    </div>
  );
}
