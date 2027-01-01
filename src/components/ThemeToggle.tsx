import { useEffect, useState } from 'preact/hooks';
import { chooseTheme, currentTheme, watchTheme, type Theme } from '../lib/theme';
import { Icon } from './Icons';

/** Shows the theme in effect; pressing one makes it the choice for the whole site. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);

  useEffect(() => watchTheme(setTheme), []);

  const choose = (next: Theme) => {
    chooseTheme(next);
    setTheme(next);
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
