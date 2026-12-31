// Its own file, without data imports, so that scripts/charts-pdf.mjs can load it in Node.
export interface ChartInfo { slug: string; title: string; summary: string; pdf: string; pages: number }

/** Every chart page. scripts/charts-pdf.mjs prints each to public/charts/<pdf>. */
export const CHARTS: readonly ChartInfo[] = [
  { slug: 'bands', title: 'US amateur band map', pages: 1, pdf: 'ham-band-map.pdf', summary: 'Every band, and what each license class may use on it.' },
  { slug: 'technician', title: 'Technician exam frequencies', pages: 1, pdf: 'exam-frequencies-technician.pdf', summary: 'Only the frequencies and bands the Technician questions ask about.' },
  { slug: 'general', title: 'General exam frequencies', pages: 1, pdf: 'exam-frequencies-general.pdf', summary: 'Only the frequencies and bands the General questions ask about.' },
  { slug: 'extra', title: 'Extra exam frequencies', pages: 1, pdf: 'exam-frequencies-extra.pdf', summary: 'Only the frequencies and bands the Extra questions ask about.' },
  { slug: 'q-signals', title: 'Q signals', pages: 1, pdf: 'q-signals.pdf', summary: 'The full amateur list, with the common ones and the ones on the exams marked.' },
  { slug: 'codes', title: 'Prosigns, abbreviations, RST and phonetics', pages: 1, pdf: 'cw-codes-and-phonetics.pdf', summary: 'CW shorthand, signal reports and the phonetic alphabet.' },
  { slug: 'all', title: 'All six wall charts', pages: 6, pdf: 'ham-study-wall-charts.pdf', summary: 'Every chart above in one file.' },
];
