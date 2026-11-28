import { formatYear, type Graph, type Trace } from '../lib/graph';
import {
  FONT_SCALE,
  INK,
  INK_2,
  INK_3,
  KIND_STYLE,
  LANE_ABBR,
  LANE_FILL,
  LANE_SHORT,
  LINE,
  LINK_STYLE,
  MONO,
  PAPER,
  SANS,
  SERIF,
  SURFACE,
  type Dash,
} from '../theme';
import type { LinkType, SceneNode, Tier } from '../types';
import { boxDashed, buildPaths, edgeDash, type StaticPaths } from './paths';

/** Frozen headers, in screen pixels: the time ruler along the top and the field rail down the left. */
export const RULER_H = 44;
export const RAIL_W = 30;

export interface Camera {
  /** World coordinates of the canvas's top-left corner. */
  x: number;
  y: number;
  /** Screen pixels per design unit. */
  k: number;
}

export interface Frame {
  ctx: CanvasRenderingContext2D;
  dpr: number;
  width: number;
  height: number;
  cam: Camera;
  hidden: ReadonlySet<LinkType>;
  trace: Trace | null;
  /** Milliseconds since the trace was set (Infinity once it has settled). */
  traceAge: number;
  hoverNode: number;
  hoverEdge: number;
  /** The magnifier, when it is out. */
  lens?: LensSpec;
  /** Set while drawing inside the magnifier: how much larger its rulers are than the map's. */
  rulerScale?: number;
}

/** A square in which the map is drawn again, larger. Position and size in canvas pixels. */
export interface LensSpec {
  x: number;
  y: number;
  size: number;
  /** Map coordinates of the square's top-left corner, and the zoom inside it. */
  cam: Camera;
  rulerScale: number;
  /** A hairline across the square marking where the pointer is on the ruler: at `guideAt` px from its left (x) or top (y). */
  guide: 'none' | 'x' | 'y';
  guideAt: number;
}

type Box = readonly [number, number, number, number];

const HEADER_FILL = '#F9FAFB';
const GUIDE = '#2546D2';
const ERA_RULE = '#AEB7C2';
const WAVE_FADE = 260;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t: number) => t * t * (3 - 2 * t);
const waveStep = (trace: Trace) => Math.min(70, 900 / Math.max(1, trace.maxDepth));

/** How long the highlight takes to spread from the selection to the farthest card. */
export function waveDuration(trace: Trace): number {
  return waveStep(trace) * trace.maxDepth + WAVE_FADE;
}

/**
 * Text inside cards and boxes is drawn from this size on screen (px). Near the limit it is not readable
 * yet, but it shows that there is something to zoom in for. Until a card's own title reaches NAME_MAX,
 * its name also floats above it.
 */
const TEXT_MIN = 3.4;
export const NAME_MAX = 7;

/** Zoom from which label boxes are drawn at full strength; below it they fade out, and cannot be picked. */
export const BOX_ZOOM = 0.16;

function setDash(ctx: CanvasRenderingContext2D, dash: Dash, k: number): void {
  // Below about a quarter of a pixel per dash the pattern only produces moiré.
  if (dash === 'solid' || k < 0.1) ctx.setLineDash([]);
  else if (dash === 'dashed') ctx.setLineDash([10, 7]);
  else ctx.setLineDash([3, 5.5]);
}

export class Renderer {
  readonly paths: StaticPaths;
  private readonly rank: number[];
  private readonly lanePos = new Map<string, number>();
  /** The stretch of the time ruler that belongs to each column: from its label boxes to the next column's. */
  private readonly slotSpan: [number, number][];
  private readonly widths = new Map<string, number>();
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly loaded = new Set<string>();

  constructor(
    private readonly graph: Graph,
    private readonly assetBase: string,
    private readonly onAsset: () => void,
  ) {
    const { scene } = graph;
    this.paths = buildPaths(scene);
    this.rank = scene.nodes
      .map((_, i) => i)
      .sort((p, q) => scene.nodes[p].tier - scene.nodes[q].tier || graph.degree[q] - graph.degree[p]);
    scene.lanes.forEach((lane, i) => this.lanePos.set(lane.id, i));
    this.slotSpan = scene.slots.map((s, i) => {
      const next = scene.slots[i + 1];
      return [s.gx, next && next.era === s.era ? next.gx : scene.eras[s.era].x1];
    });
  }

  /** Cached text widths are stale once a typeface arrives. */
  fontsChanged(): void {
    this.widths.clear();
  }

  draw(f: Frame): void {
    const { ctx, dpr } = f;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, f.width, f.height);
    this.world(f, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.names(f);
    this.rulers(f);
    if (f.lens) this.lens(f, f.lens);
  }

  /**
   * Everything that lives in map coordinates, drawn into the f.width × f.height rectangle whose top-left
   * corner is at (ox, oy) on the canvas. The caller clips when that is not the whole canvas.
   */
  private world(f: Frame, ox: number, oy: number): void {
    const { ctx, dpr, width: W, height: H, cam, hidden, trace } = f;
    const { scene, edgeBox } = this.graph;
    const k = cam.k;
    const px = 1 / k;
    const view: Box = [cam.x, cam.y, cam.x + W / k, cam.y + H / k];
    const dim = trace !== null;
    const lod = clamp01((k - 0.05) / 0.2);

    ctx.setTransform(dpr * k, 0, 0, dpr * k, (ox - cam.x * k) * dpr, (oy - cam.y * k) * dpr);
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';

    const visNodes: number[][] = [[], [], [], []];
    scene.nodes.forEach((n, i) => {
      if (n.x < view[2] && n.x + n.w > view[0] && n.y < view[3] && n.y + n.h > view[1]) visNodes[n.tier].push(i);
    });
    const visBoxes: number[] = [];
    scene.edges.forEach((e, i) => {
      if (!e.box || hidden.has(e.type)) return;
      const [x, y, w, h] = e.box;
      if (x < view[2] && x + w > view[0] && y < view[3] && y + h > view[1]) visBoxes.push(i);
    });

    this.ground(f, px);

    // ── links ──
    const faint = dim ? 0.16 : 1;
    for (const b of this.paths.routeBatches) {
      if (hidden.has(b.type)) continue;
      const st = LINK_STYLE[b.type];
      ctx.globalAlpha = (0.26 + 0.74 * lod) * faint; // from far away the links are a texture, not yet lines to follow
      ctx.strokeStyle = st.color;
      ctx.lineWidth = Math.max(st.width, 0.8 * px);
      setDash(ctx, b.dash, k);
      ctx.stroke(b.path);
    }
    ctx.setLineDash([]);
    if (k >= 0.12) {
      ctx.globalAlpha = faint;
      for (const b of this.paths.markBatches) {
        if (hidden.has(b.type)) continue;
        ctx.fillStyle = LINK_STYLE[b.type].color;
        ctx.fill(b.path);
      }
    }

    ctx.globalAlpha = 1;
    this.bandNames(f, view, px);

    // ── label boxes ──
    const boxAlpha = clamp01((k - 0.07) / (BOX_ZOOM - 0.07));
    if (boxAlpha > 0.02) {
      ctx.globalAlpha = boxAlpha * (dim ? 0.25 : 1);
      for (const b of this.paths.boxBatches) {
        if (hidden.has(b.type)) continue;
        ctx.fillStyle = SURFACE;
        ctx.fill(b.path);
        ctx.strokeStyle = LINK_STYLE[b.type].color;
        ctx.lineWidth = Math.max(1.6, 0.8 * px);
        setDash(ctx, b.dashed ? 'dashed' : 'solid', k);
        ctx.stroke(b.path);
      }
      ctx.setLineDash([]);
      this.boxText(ctx, visBoxes, k);
    }

    // ── cards ──
    ctx.globalAlpha = dim ? 0.3 : 1;
    for (const b of this.paths.nodeBatches) {
      const ks = KIND_STYLE[b.kind];
      ctx.fillStyle = ks.fill;
      ctx.fill(b.path);
      if (lod < 1) {
        // From far away a pale card would vanish, so it takes on the colour of its kind.
        const base = ctx.globalAlpha;
        ctx.globalAlpha = base * (1 - lod) * 0.55;
        ctx.fillStyle = ks.stroke;
        ctx.fill(b.path);
        ctx.globalAlpha = base;
      }
      ctx.strokeStyle = ks.stroke;
      ctx.lineWidth = Math.max(scene.meta.tiers[b.tier].sw, 0.8 * px);
      setDash(ctx, b.kind === 'F' ? 'dashed' : 'solid', k);
      ctx.stroke(b.path);
    }
    ctx.setLineDash([]);
    if (k >= 0.2) {
      ctx.strokeStyle = KIND_STYLE.W.stroke;
      ctx.lineWidth = Math.max(1.4, 0.7 * px);
      ctx.stroke(this.paths.folds);
    }
    for (const tier of [1, 2, 3] as const) this.nodeContent(ctx, visNodes[tier], tier, k, ctx.globalAlpha);

    // ── highlight: the selection and everything traced from it, spreading outward ──
    if (trace) {
      const step = waveStep(trace);
      const alphaAt = (depth: number) =>
        f.traceAge === Infinity ? 1 : ease(clamp01((f.traceAge - depth * step) / WAVE_FADE));
      const litBoxes: number[] = [];
      for (const [i, depth] of trace.edges) {
        const e = scene.edges[i];
        if (hidden.has(e.type)) continue;
        const o = i * 4;
        if (edgeBox[o] > view[2] || edgeBox[o + 2] < view[0] || edgeBox[o + 1] > view[3] || edgeBox[o + 3] < view[1]) continue;
        const a = alphaAt(depth);
        if (a <= 0) continue;
        this.liveEdge(ctx, i, a, px, k);
        if (e.box && boxAlpha > 0.02 && a > 0.6) litBoxes.push(i);
      }
      ctx.globalAlpha = boxAlpha;
      for (const i of litBoxes) this.liveBox(ctx, i, px, k);
      this.boxText(ctx, litBoxes, k);
      for (const [i, depth] of trace.nodes) {
        const n = scene.nodes[i];
        if (n.x > view[2] || n.x + n.w < view[0] || n.y > view[3] || n.y + n.h < view[1]) continue;
        const a = alphaAt(depth);
        if (a <= 0) continue;
        ctx.globalAlpha = a;
        this.liveNode(ctx, i, !trace.quiet && (i === trace.focus || trace.focus < 0) ? 7 : 0, px, k);
      }
    }

    // ── hover ──
    if (f.hoverEdge >= 0 && !hidden.has(scene.edges[f.hoverEdge].type)) {
      this.liveEdge(ctx, f.hoverEdge, 1, px, k);
      if (scene.edges[f.hoverEdge].box && boxAlpha > 0.02) {
        ctx.globalAlpha = boxAlpha;
        this.liveBox(ctx, f.hoverEdge, px, k);
        this.boxText(ctx, [f.hoverEdge], k);
      }
    }
    if (f.hoverNode >= 0) {
      ctx.globalAlpha = 1;
      this.liveNode(ctx, f.hoverNode, 3, px, k);
    }
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  /**
   * The magnifier: the map drawn a second time inside a square, at a zoom where its text can be read,
   * with rulers of its own (larger than the map's) that give the years and the field of what it shows.
   */
  private lens(f: Frame, lens: LensSpec): void {
    const { ctx, dpr } = f;
    const { x, y, size, cam, rulerScale: s } = lens;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.shadowColor = 'rgba(18, 22, 28, 0.34)';
    ctx.shadowBlur = 28 * dpr;
    ctx.shadowOffsetY = 8 * dpr;
    ctx.fillStyle = PAPER;
    ctx.fillRect(x, y, size, size);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.beginPath();
    ctx.rect(x, y, size, size);
    ctx.clip();
    const inner: Frame = { ...f, width: size, height: size, cam, lens: undefined, rulerScale: s };
    this.world(inner, x, y);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, x * dpr, y * dpr);
    this.rulers({ ...inner, width: size / s, height: size / s, cam: { x: cam.x, y: cam.y, k: cam.k / s } });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (lens.guide !== 'none') {
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = GUIDE;
      if (lens.guide === 'x') ctx.fillRect(x + lens.guideAt - 0.75, y, 1.5, size);
      else ctx.fillRect(x, y + lens.guideAt - 0.75, size, 1.5);
    }
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.strokeRect(x, y, size, size);
  }

  // ───────────────────────── world space ─────────────────────────

  /** Field rows, sub-field separators, era boundaries. */
  private ground(f: Frame, px: number): void {
    const { ctx, cam } = f;
    const { scene } = this.graph;
    const m = scene.meta;
    const k = cam.k;
    scene.lanes.forEach((lane, i) => {
      ctx.fillStyle = LANE_FILL[i % 2];
      ctx.fillRect(m.x0, lane.y0, m.x1 - m.x0, lane.y1 - lane.y0);
    });
    const laneTop = new Set(scene.lanes.map((l) => Math.round(l.y0)));
    if (k >= 0.1) {
      ctx.strokeStyle = LINE;
      ctx.lineWidth = Math.max(1.5, px);
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      for (const b of scene.bands) {
        if (laneTop.has(Math.round(b.y0))) continue;
        const era = scene.eras[b.era];
        ctx.moveTo(era.x0 + 20, b.y0);
        ctx.lineTo(era.x1 - 20, b.y0);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = ERA_RULE;
    ctx.lineWidth = Math.max(2, px);
    ctx.beginPath();
    for (const era of scene.eras.slice(1)) {
      ctx.moveTo(era.x0, m.y0);
      ctx.lineTo(era.x0, m.y1);
    }
    ctx.stroke();
  }

  /**
   * Sub-field names. They stay in view while their era is on screen, and grow with the zoom up to
   * 13 px on screen, so they always fit the free strip above the first card of the band. Drawn over
   * the links, which may cross that strip.
   */
  private bandNames(f: Frame, view: Box, px: number): void {
    const { ctx, cam } = f;
    const { scene } = this.graph;
    const m = scene.meta;
    const k = cam.k;
    const ref = 19;
    if (ref * k < 6.5) return;
    const size = Math.min(ref, 13 * px);
    const refFont = `600 ${ref}px ${SANS}`;
    const sticky = view[0] + (RAIL_W * (f.rulerScale ?? 1) + 14) * px;
    for (const b of scene.bands) {
      if (b.y0 > view[3] || b.y0 + 26 < view[1]) continue;
      const era = scene.eras[b.era];
      if (era.x1 < view[0] || era.x0 > view[2]) continue;
      const text = m.bandNames[b.id] ?? b.id;
      const tw = (this.width(ctx, refFont, text) * size) / ref;
      const x = Math.min(Math.max(era.x0 + 26, sticky), era.x1 - 26 - tw);
      if (x < era.x0 + 26) continue;
      ctx.fillStyle = LANE_FILL[(this.lanePos.get(b.id.split('.')[0]) ?? 0) % 2];
      ctx.fillRect(x - 0.3 * size, b.y0 + 2, tw + 0.6 * size, size * 1.2);
      ctx.font = `600 ${size}px ${SANS}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = INK_3;
      ctx.fillText(text, x, b.y0 + 2 + size * 0.62);
    }
  }

  /** Title, subtitle and portrait of the cards in view, once they are large enough to read. */
  private nodeContent(ctx: CanvasRenderingContext2D, idxs: number[], tier: Tier, k: number, alpha: number): void {
    if (!idxs.length) return;
    const { scene } = this.graph;
    const t = scene.meta.tiers[tier];
    const lh = scene.meta.lh;
    ctx.textBaseline = 'middle';
    if (t.tf * FONT_SCALE * k >= TEXT_MIN) {
      ctx.font = `600 ${t.tf * FONT_SCALE}px ${SANS}`;
      ctx.fillStyle = INK;
      for (const i of idxs) {
        const n = scene.nodes[i];
        const person = n.kind === 'P';
        ctx.textAlign = person ? 'left' : 'center';
        const x = person ? n.x + n.tx : n.x + n.tx + n.tw / 2;
        n.tl.forEach((line, j) => ctx.fillText(line, x, n.y + n.ty + (j + 0.5) * t.tf * lh, n.tw));
      }
    }
    if (t.sf * FONT_SCALE * k >= TEXT_MIN) {
      ctx.font = `400 ${t.sf * FONT_SCALE}px ${SANS}`;
      ctx.fillStyle = INK_2;
      for (const i of idxs) {
        const n = scene.nodes[i];
        const person = n.kind === 'P';
        ctx.textAlign = person ? 'left' : 'center';
        const x = person ? n.x + n.tx : n.x + n.tx + n.tw / 2;
        n.sl.forEach((line, j) => ctx.fillText(line, x, n.y + n.sy + (j + 0.5) * t.sf * lh, n.tw));
      }
    }
    for (const i of idxs) {
      const n = scene.nodes[i];
      if (n.photo) this.portrait(ctx, n, k, alpha);
    }
  }

  private portrait(ctx: CanvasRenderingContext2D, n: SceneNode, k: number, alpha: number): void {
    const [ox, oy, pw, ph] = n.photo!;
    const x = n.x + ox;
    const y = n.y + oy;
    const stroke = KIND_STYLE[n.kind].stroke;
    const im = n.img && ph * k >= 9 ? this.image(n.img.file) : null;
    if (!im) {
      ctx.globalAlpha = alpha * 0.2;
      ctx.fillStyle = stroke;
      ctx.fillRect(x, y, pw, ph);
      ctx.globalAlpha = alpha;
      return;
    }
    // Fill the slot, keeping the top of a tall picture (that is where the face is).
    const ar = pw / ph;
    let sw = im.naturalWidth;
    let sh = im.naturalHeight;
    let sx = 0;
    let sy = 0;
    if (sw / sh > ar) {
      const full = sw;
      sw = sh * ar;
      sx = (full - sw) / 2;
    } else {
      const full = sh;
      sh = sw / ar;
      sy = (full - sh) * 0.15;
    }
    ctx.drawImage(im, sx, sy, sw, sh, x, y, pw, ph);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1, 0.6 / k);
    ctx.strokeRect(x, y, pw, ph);
  }

  private image(file: string): HTMLImageElement | null {
    let im = this.images.get(file);
    if (!im) {
      im = new Image();
      im.decoding = 'async';
      im.onload = () => {
        this.loaded.add(file);
        this.onAsset();
      };
      im.src = this.assetBase + file;
      this.images.set(file, im);
    }
    return this.loaded.has(file) ? im : null;
  }

  /** "Source →" in the link's colour, then what was passed on. */
  private boxText(ctx: CanvasRenderingContext2D, edges: number[], k: number): void {
    const { scene } = this.graph;
    const m = scene.meta;
    if (!edges.length || m.labelFs * FONT_SCALE * k < TEXT_MIN) return;
    const lh = m.labelFs * m.lh;
    const maxW = m.lbw - 2 * m.lpadx;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${m.labelFs * FONT_SCALE}px ${SANS}`;
    for (const i of edges) {
      const e = scene.edges[i];
      if (!e.box || !e.head) continue;
      ctx.fillStyle = LINK_STYLE[e.type].color;
      e.head.forEach((line, j) => ctx.fillText(line, e.box![0] + m.lpadx, e.box![1] + m.lpady + (j + 0.5) * lh, maxW));
    }
    ctx.font = `400 ${m.labelFs * FONT_SCALE}px ${SANS}`;
    ctx.fillStyle = INK;
    for (const i of edges) {
      const e = scene.edges[i];
      if (!e.box || !e.head || !e.body) continue;
      const top = e.box[1] + m.lpady + e.head.length * lh;
      e.body.forEach((line, j) => ctx.fillText(line, e.box![0] + m.lpadx, top + (j + 0.5) * lh, maxW));
    }
  }

  /** One link at full strength, on a white casing so it reads across the lines it crosses. */
  private liveEdge(ctx: CanvasRenderingContext2D, i: number, alpha: number, px: number, k: number): void {
    const e = this.graph.scene.edges[i];
    const st = LINK_STYLE[e.type];
    const width = Math.max(st.width * 1.5, 1.8 * px);
    const path = this.paths.edge[i];
    ctx.globalAlpha = alpha;
    ctx.setLineDash([]);
    ctx.strokeStyle = SURFACE;
    ctx.lineWidth = width + 3.5 * px;
    ctx.stroke(path);
    ctx.strokeStyle = st.color;
    ctx.lineWidth = width;
    setDash(ctx, edgeDash(e), k);
    ctx.stroke(path);
    ctx.setLineDash([]);
    if (k >= 0.06) {
      ctx.fillStyle = st.color;
      ctx.fill(this.paths.mark[i]);
    }
  }

  private liveBox(ctx: CanvasRenderingContext2D, i: number, px: number, k: number): void {
    const e = this.graph.scene.edges[i];
    const path = this.paths.box[i];
    if (!path) return;
    ctx.fillStyle = SURFACE;
    ctx.fill(path);
    ctx.strokeStyle = LINK_STYLE[e.type].color;
    ctx.lineWidth = Math.max(2.4, 1.2 * px);
    setDash(ctx, boxDashed(e) ? 'dashed' : 'solid', k);
    ctx.stroke(path);
    ctx.setLineDash([]);
  }

  /** One card at full strength; `ring` is the width in screen px of an ink outline around it (0 = none). */
  private liveNode(ctx: CanvasRenderingContext2D, i: number, ring: number, px: number, k: number): void {
    const { scene } = this.graph;
    const n = scene.nodes[i];
    const ks = KIND_STYLE[n.kind];
    const sw = scene.meta.tiers[n.tier].sw;
    const path = this.paths.node[i];
    const alpha = ctx.globalAlpha;
    if (ring) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = sw + ring * px;
      ctx.stroke(path);
    }
    ctx.fillStyle = ks.fill;
    ctx.fill(path);
    ctx.strokeStyle = ks.stroke;
    ctx.lineWidth = Math.max(sw, 1.1 * px);
    setDash(ctx, n.kind === 'F' ? 'dashed' : 'solid', k);
    ctx.stroke(path);
    ctx.setLineDash([]);
    this.nodeContent(ctx, [i], n.tier, k, alpha);
    ctx.globalAlpha = alpha;
  }

  // ───────────────────────── screen space ─────────────────────────

  /** Text width in screen pixels. `tag` separates measurements taken under another letter-spacing. */
  private width(ctx: CanvasRenderingContext2D, font: string, text: string, tag = ''): number {
    const key = `${font}|${tag}|${text}`;
    let w = this.widths.get(key);
    if (w === undefined) {
      ctx.font = font;
      w = ctx.measureText(text).width;
      this.widths.set(key, w);
    }
    return w;
  }

  /**
   * Names above the cards that are too small to read: the turning points first, then the rest as the
   * zoom leaves room. With a trace on, only what is lit gets a name.
   */
  private names(f: Frame): void {
    const { ctx, width: W, height: H, cam, trace } = f;
    const { scene } = this.graph;
    const k = cam.k;
    const big = `italic 600 12.5px ${SERIF}`;
    const small = `italic 400 11.5px ${SERIF}`;
    const order = trace
      ? [...trace.nodes.keys()].sort(
          (p, q) =>
            Number(q === trace.focus) - Number(p === trace.focus) ||
            scene.nodes[p].tier - scene.nodes[q].tier ||
            trace.nodes.get(p)! - trace.nodes.get(q)!,
        )
      : this.rank;
    const placed: number[] = [];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = LANE_FILL[0];
    ctx.fillStyle = INK;
    for (const i of order) {
      const n = scene.nodes[i];
      if (scene.meta.tiers[n.tier].tf * FONT_SCALE * k >= NAME_MAX) continue; // the card's own title is readable
      if (!trace && ((n.tier === 2 && k < 0.085) || (n.tier === 3 && k < 0.15))) continue;
      const cx = (n.x + n.w / 2 - cam.x) * k;
      const base = (n.y - cam.y) * k - 4;
      if (cx < RAIL_W || cx > W || base < RULER_H + 12 || base > H + 14) continue;
      const font = n.tier === 1 ? big : small;
      const half = this.width(ctx, font, n.short) / 2 + 4;
      const x0 = cx - half;
      const x1 = cx + half;
      const y0 = base - 13;
      const y1 = base + 4;
      let free = true;
      for (let p = 0; p < placed.length; p += 4) {
        if (x0 < placed[p + 2] && x1 > placed[p] && y0 < placed[p + 3] && y1 > placed[p + 1]) {
          free = false;
          break;
        }
      }
      if (!free) continue;
      placed.push(x0, y0, x1, y1);
      ctx.font = font;
      ctx.strokeText(n.short, cx, base);
      ctx.fillText(n.short, cx, base);
    }
  }

  private rulers(f: Frame): void {
    const { ctx, width: W, height: H, cam } = f;
    const { scene } = this.graph;
    const k = cam.k;
    const sx = (x: number) => (x - cam.x) * k;
    const sy = (y: number) => (y - cam.y) * k;
    const spaced = (on: boolean) => {
      if ('letterSpacing' in ctx) ctx.letterSpacing = on ? '0.7px' : '0px';
    };

    // time, along the top: eras, then the years of each column
    ctx.fillStyle = HEADER_FILL;
    ctx.fillRect(0, 0, W, RULER_H);
    ctx.fillStyle = LINE;
    ctx.fillRect(0, RULER_H - 1, W, 1);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const eraFont = `600 11.5px ${SANS}`;
    spaced(true);
    scene.eras.forEach((era, i) => {
      const a = Math.max(RAIL_W, sx(era.x0));
      const b = Math.min(W, sx(era.x1));
      if (b - a < 6) return;
      if (sx(era.x0) > RAIL_W) {
        ctx.fillStyle = ERA_RULE;
        ctx.fillRect(Math.round(sx(era.x0)), 0, 1, RULER_H);
      }
      const room = b - a - 14;
      const bare = era.short.replace(/^\d+\s+/, '').toUpperCase();
      const text = [era.name, era.short.toUpperCase(), bare, String(i + 1)].find((t) => this.width(ctx, eraFont, t, 'spaced') <= room);
      if (!text) return;
      ctx.font = eraFont;
      ctx.fillStyle = INK;
      ctx.fillText(text, a + 8, 12);
    });
    spaced(false);
    const yearFont = `400 10.5px ${MONO}`;
    ctx.textAlign = 'center';
    let right = RAIL_W;
    scene.slots.forEach((s, i) => {
      const a = Math.max(RAIL_W, sx(this.slotSpan[i][0]));
      const b = Math.min(W, sx(this.slotSpan[i][1]));
      if (b <= a) return;
      const cx = sx(s.x + s.w / 2);
      const bc = s.from < 0 && s.to < 0;
      const label = s.from === s.to ? formatYear(s.from) : bc ? `${-s.from}–${-s.to} BC` : `${formatYear(s.from)}–${formatYear(s.to)}`;
      const half = this.width(ctx, yearFont, label) / 2;
      if (cx > RAIL_W && cx < W) {
        ctx.fillStyle = ERA_RULE;
        ctx.fillRect(Math.round(cx), RULER_H - 6, 1, 5);
      }
      // With room, the years stay inside the visible part of their column, so they do not scroll away
      // with its centre. Far out they sit on the centre and give way to their neighbour.
      let x = cx;
      if (b - a >= 2 * half + 14) x = Math.min(Math.max(cx, a + half + 7), b - half - 7);
      else if (cx < RAIL_W || cx > W) return;
      if (x - half < right + 12) return;
      ctx.font = yearFont;
      ctx.fillStyle = INK_2;
      ctx.fillText(label, x, 30);
      right = x + half;
    });

    // fields, down the left
    ctx.fillStyle = HEADER_FILL;
    ctx.fillRect(0, RULER_H, RAIL_W, H - RULER_H);
    ctx.fillStyle = LINE;
    ctx.fillRect(RAIL_W - 1, RULER_H, 1, H - RULER_H);
    const laneFont = `600 10.5px ${SANS}`;
    spaced(true);
    for (const lane of scene.lanes) {
      const a = Math.max(RULER_H, sy(lane.y0));
      const b = Math.min(H, sy(lane.y1));
      if (b - a < 4) continue;
      ctx.fillStyle = LINE;
      for (const edge of [sy(lane.y0), sy(lane.y1)]) {
        if (edge > RULER_H && edge < H) ctx.fillRect(0, Math.round(edge), RAIL_W - 1, 1);
      }
      const room = b - a - 8;
      const text = [lane.name, (LANE_SHORT[lane.id] ?? lane.id).toUpperCase(), (LANE_ABBR[lane.id] ?? '').toUpperCase()].find(
        (t) => t && this.width(ctx, laneFont, t, 'spaced') <= room,
      );
      if (!text) continue;
      ctx.save();
      ctx.translate(RAIL_W / 2, (a + b) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.font = laneFont;
      ctx.textAlign = 'center';
      ctx.fillStyle = INK;
      ctx.fillText(text, 0, 1);
      ctx.restore();
    }
    spaced(false);
    ctx.fillStyle = HEADER_FILL;
    ctx.fillRect(0, 0, RAIL_W - 1, RULER_H - 1);
    ctx.fillStyle = LINE;
    ctx.fillRect(RAIL_W - 1, 0, 1, RULER_H);
  }
}
