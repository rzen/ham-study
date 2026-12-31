import type { Flag, FlagRecord } from '../lib/types';
import { Icon } from './Icons';

/** The two flag buttons, showing the current flag. Pressing the set one clears it. */
export function FlagButtons({ flag, onChange }: { flag: FlagRecord | undefined; onChange: (next: Flag | null) => void }) {
  const button = (value: Flag, text: string, icon: 'check' | 'flag', tone: string) => (
    <button
      type="button"
      class={`btn toggle ${tone}`}
      aria-pressed={flag?.flag === value}
      onClick={() => onChange(flag?.flag === value ? null : value)}
    >
      <Icon name={icon} /> {text}
    </button>
  );
  return (
    <>
      {button('followup', 'Need follow-up', 'flag', 'followup')}
      {button('got', 'Know it', 'check', 'got')}
    </>
  );
}
