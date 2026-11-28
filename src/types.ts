/** Shape of public/data/scene.json, written by `python3 build.py export` in ../science-tree-en. */

export type Kind = 'P' | 'W' | 'D' | 'F' | 'X' | 'I' | 'M' | 'E';

export type LinkType = 'au' | 'pre' | 'inf' | 'tool' | 'data' | 'ctx+' | 'ctx-' | 'ref' | 'uni' | 'men' | 'col' | 'sim';

export type Tier = 1 | 2 | 3;

export interface SceneNode {
  id: string;
  kind: Kind;
  tier: Tier;
  /** Where the card sits on the time axis; negative = BC. */
  year: number;
  band: string;
  title: string;
  /** How the card is named when it is cited as a source. */
  short: string;
  sub: string;
  life?: string;
  wiki?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Title and subtitle, already wrapped into lines. */
  tl: string[];
  sl: string[];
  /** Text block inside the card: left edge, top of title, top of subtitle, width. */
  tx: number;
  ty: number;
  sy: number;
  tw: number;
  /** Portrait slot inside the card: x, y, w, h. */
  photo?: [number, number, number, number];
  img?: { file: string; w: number; h: number };
}

export interface SceneEdge {
  a: string;
  b: string;
  type: LinkType;
  label: string;
  unsure?: boolean;
  /** Right-angled route, flat x,y pairs, from the source to the label box. */
  pts: number[];
  /** Last straight stretch, label box → target card. */
  fan?: number[];
  /** Label box beside the target: x, y, w, h. */
  box?: [number, number, number, number];
  head?: string[];
  body?: string[];
}

export interface Scene {
  meta: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    lbw: number;
    labelFs: number;
    lpadx: number;
    lpady: number;
    lh: number;
    tiers: Record<string, { tf: number; sf: number; sw: number }>;
    kinds: Record<Kind, string>;
    linkTypes: Record<LinkType, string>;
    bandNames: Record<string, string>;
  };
  eras: { name: string; short: string; x0: number; x1: number }[];
  lanes: { id: string; name: string; y0: number; y1: number }[];
  bands: { id: string; era: number; y0: number; h: number }[];
  slots: { era: number; x: number; w: number; gx: number; from: number; to: number }[];
  nodes: SceneNode[];
  edges: SceneEdge[];
}

export interface Credit {
  id: string;
  name: string;
  page: string;
  image: string;
  license: string;
  artist: string;
}

/** What the reader has picked on the map. */
export type Selection =
  | { type: 'node'; id: string }
  | { type: 'edge'; index: number }
  /** A whole category (a field, a kind of card, an era …); `id` is the group's id, see lib/groups.ts. */
  | { type: 'group'; id: string }
  | null;

/** How far the highlight reaches from a selected card. */
export type TraceMode = 'direct' | 'roots' | 'fruits';
