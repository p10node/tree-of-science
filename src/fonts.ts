import mono400 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url';
import mono500 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2?url';
import sans400 from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-normal.woff2?url';
import sans500 from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-500-normal.woff2?url';
import sans600 from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-600-normal.woff2?url';
import sansExt400 from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-ext-400-normal.woff2?url';
import sansExt600 from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-ext-600-normal.woff2?url';
import serif400i from '@fontsource/stix-two-text/files/stix-two-text-latin-400-italic.woff2?url';
import serif600 from '@fontsource/stix-two-text/files/stix-two-text-latin-600-normal.woff2?url';
import serif600i from '@fontsource/stix-two-text/files/stix-two-text-latin-600-italic.woff2?url';
import serifExt400i from '@fontsource/stix-two-text/files/stix-two-text-latin-ext-400-italic.woff2?url';
import serifExt600 from '@fontsource/stix-two-text/files/stix-two-text-latin-ext-600-normal.woff2?url';
import serifExt600i from '@fontsource/stix-two-text/files/stix-two-text-latin-ext-600-italic.woff2?url';

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

interface Spec {
  family: string;
  url: string;
  weight: string;
  style?: 'italic';
  range: string;
  /** Wait for it before the first drawing; the rest load when a glyph of theirs is first needed. */
  eager?: boolean;
}

const SPECS: Spec[] = [
  { family: 'IBM Plex Sans Condensed', url: sans400, weight: '400', range: LATIN, eager: true },
  { family: 'IBM Plex Sans Condensed', url: sans500, weight: '500', range: LATIN, eager: true },
  { family: 'IBM Plex Sans Condensed', url: sans600, weight: '600', range: LATIN, eager: true },
  { family: 'IBM Plex Sans Condensed', url: sansExt400, weight: '400', range: LATIN_EXT },
  { family: 'IBM Plex Sans Condensed', url: sansExt600, weight: '600', range: LATIN_EXT },
  { family: 'IBM Plex Mono', url: mono400, weight: '400', range: LATIN, eager: true },
  { family: 'IBM Plex Mono', url: mono500, weight: '500', range: LATIN, eager: true },
  { family: 'STIX Two Text', url: serif400i, weight: '400', style: 'italic', range: LATIN, eager: true },
  { family: 'STIX Two Text', url: serif600, weight: '600', range: LATIN, eager: true },
  { family: 'STIX Two Text', url: serif600i, weight: '600', style: 'italic', range: LATIN, eager: true },
  { family: 'STIX Two Text', url: serifExt400i, weight: '400', style: 'italic', range: LATIN_EXT },
  { family: 'STIX Two Text', url: serifExt600, weight: '600', range: LATIN_EXT },
  { family: 'STIX Two Text', url: serifExt600i, weight: '600', style: 'italic', range: LATIN_EXT },
];

let installed: Promise<void> | null = null;

/**
 * Registers the typefaces and resolves once the ones the map is drawn with have arrived. A canvas does
 * not redraw by itself when a font arrives late, so the first drawing waits here (briefly) instead.
 */
export function installFonts(timeoutMs = 2500): Promise<void> {
  if (installed) return installed;
  const eager: Promise<unknown>[] = [];
  for (const spec of SPECS) {
    const face = new FontFace(spec.family, `url("${spec.url}") format("woff2")`, {
      weight: spec.weight,
      style: spec.style ?? 'normal',
      unicodeRange: spec.range,
      display: 'swap',
    });
    document.fonts.add(face);
    if (spec.eager) eager.push(face.load().catch(() => undefined));
  }
  installed = Promise.race([
    Promise.all(eager).then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
  return installed;
}
