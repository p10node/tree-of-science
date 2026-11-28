import type { Kind, LinkType } from './types';

/** Colours used on the canvas. The DOM takes the same values from CSS custom properties in styles.css. */
export const PAPER = '#EEF1F3';
export const SURFACE = '#FFFFFF';
export const INK = '#12161C';
export const INK_2 = '#4A5563';
export const INK_3 = '#7A8594';
export const LINE = '#CBD2DA';
export const LANE_FILL = ['#F7F8FA', '#F2F4F6'] as const;

export const SANS = '"IBM Plex Sans Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
export const SERIF = '"STIX Two Text", "Iowan Old Style", Georgia, serif';
export const MONO = '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace';

export const KIND_STYLE: Record<Kind, { fill: string; stroke: string }> = {
  P: { fill: '#E1E9F8', stroke: '#2A4FA8' },
  W: { fill: '#F8EDC9', stroke: '#9A6A0B' },
  D: { fill: '#DDF1E4', stroke: '#1C7C4D' },
  F: { fill: '#ECEEF1', stroke: '#6A7483' },
  X: { fill: '#D8F0F3', stroke: '#0E7384' },
  I: { fill: '#EAE4F8', stroke: '#5C3DB0' },
  M: { fill: '#F8E2EC', stroke: '#AE2C6A' },
  E: { fill: '#FBE5D3', stroke: '#BF4A12' },
};

export type Dash = 'solid' | 'dashed' | 'dotted';
export type End = 'none' | 'arrow' | 'dot';

export const LINK_STYLE: Record<LinkType, { color: string; width: number; dash: Dash; start: End; end: End }> = {
  au: { color: '#8D99A8', width: 2.0, dash: 'solid', start: 'none', end: 'arrow' },
  pre: { color: '#12161C', width: 2.8, dash: 'solid', start: 'none', end: 'arrow' },
  inf: { color: '#5F6B7A', width: 2.2, dash: 'dashed', start: 'none', end: 'arrow' },
  tool: { color: '#6B40C9', width: 2.6, dash: 'solid', start: 'none', end: 'arrow' },
  data: { color: '#0C8599', width: 2.6, dash: 'solid', start: 'none', end: 'arrow' },
  'ctx+': { color: '#D9580E', width: 2.4, dash: 'solid', start: 'none', end: 'arrow' },
  'ctx-': { color: '#B42318', width: 2.4, dash: 'dotted', start: 'none', end: 'arrow' },
  ref: { color: '#D92D20', width: 2.6, dash: 'solid', start: 'none', end: 'arrow' },
  uni: { color: '#2546D2', width: 3.2, dash: 'solid', start: 'none', end: 'arrow' },
  men: { color: '#1E9E52', width: 2.2, dash: 'solid', start: 'none', end: 'arrow' },
  col: { color: '#1E9E52', width: 2.2, dash: 'solid', start: 'dot', end: 'dot' },
  sim: { color: '#D0307E', width: 2.2, dash: 'dashed', start: 'dot', end: 'dot' },
};

/** Link types in the order the key lists them, grouped by what they say. */
export const LINK_GROUPS: { title: string; types: LinkType[] }[] = [
  { title: 'Ideas', types: ['pre', 'inf', 'tool', 'data', 'uni', 'ref'] },
  { title: 'People', types: ['au', 'men', 'col', 'sim'] },
  { title: 'Circumstances', types: ['ctx+', 'ctx-'] },
];

/** Types that do not carry something forward in time, so tracing a lineage does not follow them. */
export const SIDEWAYS: ReadonlySet<LinkType> = new Set<LinkType>(['col', 'sim', 'ref']);

export const KIND_ORDER: Kind[] = ['P', 'W', 'D', 'F', 'X', 'I', 'M', 'E'];

/** Last resort for the field rail, when a row is only a few dozen pixels tall. */
export const LANE_ABBR: Record<string, string> = {
  ctx: 'Ctx',
  math: 'Math',
  astro: 'Astro',
  phys: 'Phys',
  chem: 'Chem',
  earth: 'Earth',
  bio: 'Bio',
  med: 'Med',
  cs: 'Comp',
  tools: 'Tools',
};

export const LANE_SHORT: Record<string, string> = {
  ctx: 'Context',
  math: 'Maths',
  astro: 'Astronomy',
  phys: 'Physics',
  chem: 'Chemistry',
  earth: 'Earth',
  bio: 'Biology',
  med: 'Medicine',
  cs: 'Computing',
  tools: 'Tools',
};

/**
 * The layout was measured for a wider system face. The condensed face runs narrower, so its size is
 * raised by this factor inside the measured boxes (line pitch stays as measured). Measured in Chrome:
 * no line of the map overflows its box up to 1.2.
 */
export const FONT_SCALE = 1.15;
