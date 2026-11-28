import { SIDEWAYS } from '../theme';
import type { LinkType, Scene, SceneNode, Selection, TraceMode } from '../types';

export interface Graph {
  scene: Scene;
  index: Map<string, number>;
  /** Node index of each edge's source and target. */
  ea: number[];
  eb: number[];
  /** Edge indices arriving at / leaving each node. */
  incoming: number[][];
  outgoing: number[][];
  degree: number[];
  /** Bounding box of each edge (route, fan and label box): x0, y0, x1, y1. */
  edgeBox: Float64Array;
}

export function buildGraph(scene: Scene): Graph {
  const index = new Map<string, number>();
  scene.nodes.forEach((n, i) => index.set(n.id, i));
  const incoming: number[][] = scene.nodes.map(() => []);
  const outgoing: number[][] = scene.nodes.map(() => []);
  const ea: number[] = [];
  const eb: number[] = [];
  const edgeBox = new Float64Array(scene.edges.length * 4);
  scene.edges.forEach((e, i) => {
    const a = index.get(e.a);
    const b = index.get(e.b);
    if (a === undefined || b === undefined) throw new Error(`link ${e.a} → ${e.b} names an unknown card`);
    ea.push(a);
    eb.push(b);
    outgoing[a].push(i);
    incoming[b].push(i);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const grow = (x: number, y: number) => {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    };
    for (let p = 0; p < e.pts.length; p += 2) grow(e.pts[p], e.pts[p + 1]);
    if (e.fan) for (let p = 0; p < e.fan.length; p += 2) grow(e.fan[p], e.fan[p + 1]);
    if (e.box) {
      grow(e.box[0], e.box[1]);
      grow(e.box[0] + e.box[2], e.box[1] + e.box[3]);
    }
    edgeBox.set([x0, y0, x1, y1], i * 4);
  });
  const degree = scene.nodes.map((_, i) => incoming[i].length + outgoing[i].length);
  return { scene, index, ea, eb, incoming, outgoing, degree, edgeBox };
}

/** What is lit on the map: node and edge indices, each with its distance from the selection. */
export interface Trace {
  nodes: Map<number, number>;
  edges: Map<number, number>;
  maxDepth: number;
  /** Selected node, or -1 when a link or a category is selected. */
  focus: number;
  /** Many cards lit at once (a category): no ring around each of them. */
  quiet?: boolean;
}

export function buildTrace(graph: Graph, sel: Selection, mode: TraceMode, hidden: ReadonlySet<LinkType>): Trace | null {
  if (!sel || sel.type === 'group') return null; // a category is lit by buildGroupTrace
  const { scene, ea, eb, incoming, outgoing } = graph;
  const nodes = new Map<number, number>();
  const edges = new Map<number, number>();
  if (sel.type === 'edge') {
    if (!scene.edges[sel.index]) return null;
    nodes.set(ea[sel.index], 0);
    nodes.set(eb[sel.index], 0);
    edges.set(sel.index, 0);
    return { nodes, edges, maxDepth: 0, focus: -1 };
  }
  const focus = graph.index.get(sel.id);
  if (focus === undefined) return null;
  nodes.set(focus, 0);
  let maxDepth = 0;
  if (mode === 'direct') {
    for (const [list, other] of [
      [incoming[focus], ea],
      [outgoing[focus], eb],
    ] as const) {
      for (const e of list) {
        if (hidden.has(scene.edges[e].type)) continue;
        edges.set(e, 1);
        if (!nodes.has(other[e])) nodes.set(other[e], 1);
        maxDepth = 1;
      }
    }
    return { nodes, edges, maxDepth, focus };
  }
  // Walk the links that carry something forward in time, against the flow (roots) or with it (fruits).
  const lists = mode === 'roots' ? incoming : outgoing;
  const other = mode === 'roots' ? ea : eb;
  const queue = [focus];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const depth = nodes.get(cur)! + 1;
    for (const e of lists[cur]) {
      const type = scene.edges[e].type;
      if (hidden.has(type) || SIDEWAYS.has(type)) continue;
      if (!edges.has(e)) edges.set(e, depth);
      const next = other[e];
      if (!nodes.has(next)) {
        nodes.set(next, depth);
        queue.push(next);
        if (depth > maxDepth) maxDepth = depth;
      }
    }
  }
  return { nodes, edges, maxDepth, focus };
}

/** Lights every card of a category, and the links that run between two of its cards. */
export function buildGroupTrace(graph: Graph, members: number[], hidden: ReadonlySet<LinkType>): Trace {
  const nodes = new Map<number, number>();
  for (const i of members) nodes.set(i, 0);
  const edges = new Map<number, number>();
  graph.scene.edges.forEach((e, i) => {
    if (!hidden.has(e.type) && nodes.has(graph.ea[i]) && nodes.has(graph.eb[i])) edges.set(i, 0);
  });
  return { nodes, edges, maxDepth: 0, focus: -1, quiet: true };
}

export interface Relations {
  builtOn: number[];
  ledTo: number[];
  alongside: number[];
  replaced: number[];
  replacedBy: number[];
}

/** The links of one card, sorted into the groups the detail panel lists. Values are edge indices. */
export function relationsOf(graph: Graph, node: number): Relations {
  const { scene, ea, eb } = graph;
  const r: Relations = { builtOn: [], ledTo: [], alongside: [], replaced: [], replacedBy: [] };
  for (const e of graph.incoming[node]) {
    const t = scene.edges[e].type;
    if (t === 'ref') r.replacedBy.push(e);
    else if (t === 'col' || t === 'sim') r.alongside.push(e);
    else r.builtOn.push(e);
  }
  for (const e of graph.outgoing[node]) {
    const t = scene.edges[e].type;
    if (t === 'ref') r.replaced.push(e);
    else if (t === 'col' || t === 'sim') r.alongside.push(e);
    else r.ledTo.push(e);
  }
  const year = (e: number, end: number[]) => scene.nodes[end[e]].year;
  r.builtOn.sort((p, q) => year(p, ea) - year(q, ea));
  r.replacedBy.sort((p, q) => year(p, ea) - year(q, ea));
  r.ledTo.sort((p, q) => year(p, eb) - year(q, eb));
  r.replaced.sort((p, q) => year(p, eb) - year(q, eb));
  return r;
}

export function laneOf(node: SceneNode): string {
  return node.band.split('.')[0];
}

/** Year as written on the map: 340 BC, 1687. */
export function formatYear(year: number): string {
  return year < 0 ? `${-year} BC` : String(year);
}

/** Selection ⇄ the part of the URL after #, so a card, a link or a category can be shared. */
export function selectionToHash(graph: Graph, sel: Selection): string {
  if (!sel) return '';
  if (sel.type === 'node') return `#${sel.id}`;
  if (sel.type === 'group') return `#/${sel.id}`;
  const e = graph.scene.edges[sel.index];
  return e ? `#${e.a}~${e.b}` : '';
}

/** Reads a card (#id) or a link (#source~target). Addresses that start with #/ are pages: see lib/route.ts. */
export function hashToSelection(graph: Graph, hash: string): Selection {
  const raw = decodeURIComponent(hash.replace(/^#/, ''));
  if (!raw || raw.startsWith('/')) return null;
  if (raw.includes('~')) {
    const [a, b] = raw.split('~');
    const index = graph.scene.edges.findIndex((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    return index >= 0 ? { type: 'edge', index } : null;
  }
  return graph.index.has(raw) ? { type: 'node', id: raw } : null;
}
