/** The footer's utility links. Add an entry here and it shows on every page. */
export interface UtilityLink {
  label: string;
  /** site path starting with "/" (without the base), or a full URL when external */
  href: string;
  external?: boolean;
}

export const UTILITY_LINKS: readonly UtilityLink[] = [
  { label: 'Licensing basics', href: '/licensing/' },
  { label: 'Reference cards', href: '/reference/' },
  { label: 'Glossary', href: '/glossary/' },
  { label: 'Wall charts', href: '/charts/' },
  { label: 'FCC rules', href: '/rules/' },
  { label: 'Resources', href: '/resources/' },
  { label: 'Contribute', href: '/contribute/' },
  { label: 'Known issues', href: '/review/' },
  { label: 'Acknowledgements', href: '/acknowledgements/' },
  { label: 'Changelog', href: '/changelog/' },
  { label: 'ISC License', href: '/license/' },
];
