// Its own file, without data imports, so that scripts/charts-pdf.mjs can load it in Node.
export const CHART_GROUPS = ['Band maps', 'Exam frequencies', 'Codes and signals', 'Everything'] as const;
export interface ChartInfo { group: (typeof CHART_GROUPS)[number]; slug: string; title: string; summary: string; pdf: string; pages: number }

/**
 * Slugs of band maps that may run past their pages while a layout is on trial:
 * `npm run charts:pdf` then says so and by how much, but writes the PDF. Empty,
 * as it should be, every page count is strict.
 */
export const MAY_SPILL: ReadonlySet<string> = new Set([]);

/** Every chart page. scripts/charts-pdf.mjs prints each to public/charts/<pdf>. */
export const CHARTS: readonly ChartInfo[] = [
  { group: 'Band maps', slug: 'bands', title: 'US amateur band map', pages: 1, pdf: 'ham-band-map.pdf', summary: 'Every band, and what each license class may use on it.' },
  { group: 'Band maps', slug: 'bands-technician', title: 'Technician band map', pages: 1, pdf: 'ham-band-map-technician.pdf', summary: 'Only what Technician license holders may use, in larger type.' },
  { group: 'Band maps', slug: 'bands-general', title: 'General band map', pages: 1, pdf: 'ham-band-map-general.pdf', summary: 'Only what General license holders may use, in larger type.' },
  { group: 'Band maps', slug: 'bands-extra', title: 'Amateur Extra band map', pages: 1, pdf: 'ham-band-map-extra.pdf', summary: 'Only what Amateur Extra license holders may use, in larger type.' },
  { group: 'Exam frequencies', slug: 'technician', title: 'Technician exam frequencies', pages: 1, pdf: 'exam-frequencies-technician.pdf', summary: 'Only the frequencies and bands the Technician questions ask about.' },
  { group: 'Exam frequencies', slug: 'general', title: 'General exam frequencies', pages: 1, pdf: 'exam-frequencies-general.pdf', summary: 'Only the frequencies and bands the General questions ask about.' },
  { group: 'Exam frequencies', slug: 'extra', title: 'Extra exam frequencies', pages: 1, pdf: 'exam-frequencies-extra.pdf', summary: 'Only the frequencies and bands the Extra questions ask about.' },
  { group: 'Codes and signals', slug: 'q-signals', title: 'Q signals', pages: 1, pdf: 'q-signals.pdf', summary: 'The full amateur list, with the common ones and the ones on the exams marked.' },
  { group: 'Codes and signals', slug: 'codes', title: 'Prosigns, abbreviations, RST and phonetics', pages: 1, pdf: 'cw-codes-and-phonetics.pdf', summary: 'CW shorthand, signal reports and the phonetic alphabet.' },
  { group: 'Everything', slug: 'all', title: 'All nine wall charts', pages: 9, pdf: 'ham-study-wall-charts.pdf', summary: 'Every chart above in one file.' },
];

export interface GlossaryPdf { /** the query that filters /glossary/ */ query: string; title: string; pdf: string }

/** The glossary as PDFs, printed from its page. As long as they need to be, so nothing checks them for fit. */
export const GLOSSARY_PDFS: readonly GlossaryPdf[] = [
  { query: '', title: 'All terms', pdf: 'glossary.pdf' },
  { query: '?class=technician', title: 'Technician terms', pdf: 'glossary-technician.pdf' },
  { query: '?class=general', title: 'General terms', pdf: 'glossary-general.pdf' },
  { query: '?class=extra', title: 'Extra terms', pdf: 'glossary-extra.pdf' },
];
