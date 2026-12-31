// Parses FCC rule citations ("97.307(f)(2)", "FCC Part 97.113(a)(4)", "1.931")
// and resolves them to local Part 97 pages or the official eCFR.

export interface Citation {
  part: string;
  section: string;
  /** designators in order, without parentheses */
  paragraphs: string[];
}

export interface RuleBlockRef { path?: string; anchor?: string }
export interface SectionRef { id: string; blocks: RuleBlockRef[] }

export interface ResolvedCite {
  /** canonical form, e.g. "97.307(f)(1)" */
  cite: string;
  /** site-relative href (without base), or null when there is no local text */
  href: string | null;
  officialUrl: string;
  /** false when the cited section or paragraph is not in the local copy */
  exact: boolean;
}

const PATTERN = /^\s*(?:FCC\s+)?(?:47\s*C\.?F\.?R\.?\s*)?(?:Part\s+|§§?\s*)?(\d+)\.(\d+[a-z]?)((?:\s*\([A-Za-z0-9]+\))*)\s*\.?\s*$/i;

export function parseCitation(text: string): Citation | null {
  const m = PATTERN.exec(text);
  if (!m) return null;
  return {
    part: m[1]!,
    section: `${m[1]}.${m[2]}`,
    paragraphs: m[3]!.match(/[A-Za-z0-9]+/g) ?? [],
  };
}

export const formatCitation = (c: Citation) => c.section + c.paragraphs.map((p) => `(${p})`).join('');

export const officialUrl = (section: string) => `https://www.ecfr.gov/current/title-47/section-${section}`;

export const sectionHref = (section: string) => `/rules/${section}/`;

export function resolveCitation(c: Citation, sections: ReadonlyMap<string, SectionRef>): ResolvedCite {
  const out = { cite: formatCitation(c), officialUrl: officialUrl(c.section) };
  const section = c.part === '97' ? sections.get(c.section) : undefined;
  if (!section) return { ...out, href: null, exact: c.part !== '97' };
  if (!c.paragraphs.length) return { ...out, href: sectionHref(c.section), exact: true };
  const anchor = `p-${c.paragraphs.join('-')}`;
  const found = section.blocks.some((b) => b.anchor === anchor);
  return { ...out, href: sectionHref(c.section) + (found ? `#${anchor}` : ''), exact: found };
}
