const PATHS = {
  check: 'M4 12.5 9.5 18 20 6.5',
  cross: 'M6 6l12 12M18 6 6 18',
  flag: 'M6 21V4h11l-2.5 4L17 12H6',
  back: 'M19 12H5m6-6-6 6 6 6',
  next: 'M5 12h14m-6-6 6 6-6 6',
  figure: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
  note: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7',
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
