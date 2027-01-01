/** The glossary's topics, in the order the page shows them. An entry's first tag names its file. */
export const GLOSSARY_TAGS = {
  'digital-modes': 'Digital modes',
  modulation: 'Modulation and voice',
  radios: 'Transmitters and receivers',
  antennas: 'Antennas and feed lines',
  propagation: 'Propagation',
  components: 'Circuits and components',
  measurement: 'Test and measurement',
  operating: 'Operating',
  rules: 'Rules and organizations',
  safety: 'Safety',
  space: 'Satellites and space',
  computing: 'Computing and networks',
} as const;

export type GlossaryTag = keyof typeof GLOSSARY_TAGS;
export const TAG_IDS = Object.keys(GLOSSARY_TAGS) as GlossaryTag[];
