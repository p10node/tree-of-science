import type { Graph, Trace } from '../lib/graph';
import type { LinkType, Selection } from '../types';
import { BOX_ZOOM, RAIL_W, RULER_H, Renderer, waveDuration, type Camera, type LensSpec } from './render';

export interface View {
  x: number;
  y: number;
  k: number;
  width: number;
  height: number;
}

export type Hover = { type: 'node'; index: number } | { type: 'edge'; index: number } | null;

/** Parts of the canvas covered by the detail panel, so "centre this" means the centre of what is left. */
export interface Insets {
  right: number;
  bottom: number;
}

const K_MAX = 2.4;

/** Zoom inside the magnifier: the smallest cards' titles come out at about 11 px. */
const LENS_ZOOM = 0.62;
/** Alt brings out the magnifier on the map only when the map is zoomed out further than this. */
export const LENS_BELOW = 0.45;
const LENS_SIZE = 320;
/** Rest on a ruler this long (ms) before its magnifier opens, so crossing it on the way to the toolbar shows nothing. */
const RULER_DWELL = 110;

/** Where the magnifier is out: over the map (Alt), or on the time ruler / field rail (pointer resting there). */
type LensMode = 'none' | 'map' | 'time' | 'field';
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((px - ax) * dx + (py - ay) * dy) / len, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/**
 * Owns the canvas: camera, input, the frame loop. React only tells it what is selected and listens for
 * picks, so panning and zooming never re-render the interface.
 */
export class MapController {
  /** Called when the reader clicks a card, a link, or empty ground (null). */
  onPick: (sel: Selection) => void = () => {};

  private readonly renderer: Renderer;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private dpr = 1;
  private width = 0;
  private height = 0;
  private cam: Camera = { x: 0, y: 0, k: 0.05 };
  private kMin = 0.02;
  private placed = false;
  private raf = 0;
  private hidden: ReadonlySet<LinkType> = new Set();
  private trace: Trace | null = null;
  private traceStart = 0;
  private hover: Hover = null;
  private insets: Insets = { right: 0, bottom: 0 };
  private fly: { cx0: number; cy0: number; k0: number; cx1: number; cy1: number; k1: number; t0: number; ms: number; arc: number } | null =
    null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  /** `pick`: releasing without moving selects what is under the pointer (left button and touch only). */
  private drag: { x0: number; y0: number; moved: boolean; pick: boolean } | null = null;
  private pinch: { dist: number; cx: number; cy: number } | null = null;
  /** Last position of a mouse or pen over the canvas, in canvas pixels. */
  private pointer = { x: 0, y: 0, inside: false };
  private alt = false;
  private lensMode: LensMode = 'none';
  private lensWanted: LensMode = 'none';
  private lensTimer = 0;
  private readonly viewListeners = new Set<() => void>();
  private readonly hoverListeners = new Set<(hover: Hover, clientX: number, clientY: number) => void>();
  private lastView = '';
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(
    readonly graph: Graph,
    assetBase: string,
  ) {
    this.renderer = new Renderer(graph, assetBase, () => this.invalidate());
  }

  // ───────────────────────── lifecycle ─────────────────────────

  attach(canvas: HTMLCanvasElement): () => void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(canvas);
    const onFonts = () => {
      this.renderer.fontsChanged();
      this.invalidate();
    };
    document.fonts.addEventListener('loadingdone', onFonts);
    const opts: AddEventListenerOptions = { passive: false };
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, opts);
    canvas.addEventListener('dblclick', this.onDoubleClick);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    canvas.addEventListener('mousedown', this.onMouseDown);
    canvas.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keydown', this.onAlt);
    window.addEventListener('keyup', this.onAlt);
    window.addEventListener('blur', this.onBlur);
    this.resize();
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', onFonts);
      canvas.removeEventListener('pointerdown', this.onPointerDown);
      canvas.removeEventListener('pointermove', this.onPointerMove);
      canvas.removeEventListener('pointerup', this.onPointerUp);
      canvas.removeEventListener('pointercancel', this.onPointerUp);
      canvas.removeEventListener('pointerleave', this.onPointerLeave);
      canvas.removeEventListener('wheel', this.onWheel, opts);
      canvas.removeEventListener('dblclick', this.onDoubleClick);
      canvas.removeEventListener('contextmenu', this.onContextMenu);
      canvas.removeEventListener('mousedown', this.onMouseDown);
      canvas.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keydown', this.onAlt);
      window.removeEventListener('keyup', this.onAlt);
      window.removeEventListener('blur', this.onBlur);
      window.clearTimeout(this.lensTimer);
      this.pointer.inside = false;
      this.lensMode = this.lensWanted = 'none';
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.pointers.clear();
      this.canvas = null;
      this.ctx = null;
    };
  }

  private resize(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const centre = this.placed ? this.centre() : null;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = rect.width;
    this.height = rect.height;
    canvas.width = Math.round(rect.width * this.dpr);
    canvas.height = Math.round(rect.height * this.dpr);
    const m = this.graph.scene.meta;
    this.kMin = 0.8 * Math.min((this.width - RAIL_W) / (m.x1 - m.x0), (this.height - RULER_H) / (m.y1 - m.y0));
    if (centre) {
      this.setCentre(centre.cx, centre.cy, Math.max(this.cam.k, this.kMin));
    } else {
      this.placed = true;
      if (this.pendingStart) this.pendingStart();
      else this.home(false);
      this.pendingStart = null;
    }
    this.invalidate();
  }

  private pendingStart: (() => void) | null = null;

  /**
   * The canvas has no size while another page is shown (or before the first layout). A camera move
   * asked for then is kept and made, without animation, as soon as the canvas appears.
   */
  private later(move: () => void): boolean {
    if (this.placed) return false;
    this.pendingStart = move;
    return true;
  }

  /** Where to look once the canvas has a size, instead of the whole map. */
  startAt(sel: Selection): void {
    const go = () => {
      if (sel?.type === 'node') this.flyToNode(this.graph.index.get(sel.id) ?? -1, false);
      else if (sel?.type === 'edge') this.flyToEdge(sel.index, false);
      else this.home(false);
    };
    if (this.placed) go();
    else this.pendingStart ??= go; // a move asked for meanwhile wins over the opening view
  }

  // ───────────────────────── state from the interface ─────────────────────────

  /** What to light up (null = nothing selected) and which link types are switched off. */
  setHighlight(trace: Trace | null, hidden: ReadonlySet<LinkType>): void {
    this.hidden = hidden;
    this.trace = trace;
    this.traceStart = this.reducedMotion.matches ? -Infinity : performance.now();
    if (this.hover?.type === 'edge' && hidden.has(this.graph.scene.edges[this.hover.index].type)) this.setHover(null, 0, 0);
    this.invalidate();
  }

  setInsets(insets: Insets): void {
    this.insets = insets;
  }

  getView(): View {
    return { x: this.cam.x, y: this.cam.y, k: this.cam.k, width: this.width, height: this.height };
  }

  subscribeView(listener: () => void): () => void {
    this.viewListeners.add(listener);
    return () => this.viewListeners.delete(listener);
  }

  subscribeHover(listener: (hover: Hover, clientX: number, clientY: number) => void): () => void {
    this.hoverListeners.add(listener);
    return () => this.hoverListeners.delete(listener);
  }

  // ───────────────────────── camera ─────────────────────────

  /** Centre of the part of the canvas that nothing covers, in screen and world coordinates. */
  private centre(): { ax: number; ay: number; cx: number; cy: number } {
    const ax = RAIL_W + Math.max(40, this.width - RAIL_W - this.insets.right) / 2;
    const ay = RULER_H + Math.max(40, this.height - RULER_H - this.insets.bottom) / 2;
    return { ax, ay, cx: this.cam.x + ax / this.cam.k, cy: this.cam.y + ay / this.cam.k };
  }

  private setCentre(cx: number, cy: number, k: number): void {
    const { ax, ay } = this.centre();
    this.cam.k = clamp(k, this.kMin, K_MAX);
    this.cam.x = cx - ax / this.cam.k;
    this.cam.y = cy - ay / this.cam.k;
    this.keepInReach();
  }

  /** Never let the map leave the screen entirely. */
  private keepInReach(): void {
    const m = this.graph.scene.meta;
    const vw = this.width / this.cam.k;
    const vh = this.height / this.cam.k;
    this.cam.x = clamp(this.cam.x, m.x0 - vw * 0.7, m.x1 - vw * 0.3);
    this.cam.y = clamp(this.cam.y, m.y0 - vh * 0.7, m.y1 - vh * 0.3);
  }

  private flyTo(cx: number, cy: number, k: number, animate = true, ms = 650): void {
    k = clamp(k, this.kMin, K_MAX);
    if (!animate || this.reducedMotion.matches || !this.placed) {
      this.fly = null;
      this.setCentre(cx, cy, k);
      this.invalidate();
      return;
    }
    const c = this.centre();
    // A long trip pulls back on the way, so the reader sees where they are being taken.
    const travel = Math.hypot(cx - c.cx, cy - c.cy) * Math.min(this.cam.k, k);
    const arc = clamp(travel / (this.width * 2.5), 0, 1) * 0.55;
    this.fly = { cx0: c.cx, cy0: c.cy, k0: this.cam.k, cx1: cx, cy1: cy, k1: k, t0: performance.now(), ms, arc };
    this.invalidate();
  }

  private fitBox(x0: number, y0: number, x1: number, y1: number, maxK: number, animate: boolean): void {
    const pad = 36;
    const aw = Math.max(60, this.width - RAIL_W - this.insets.right - 2 * pad);
    const ah = Math.max(60, this.height - RULER_H - this.insets.bottom - 2 * pad);
    const k = Math.min(aw / Math.max(1, x1 - x0), ah / Math.max(1, y1 - y0), maxK);
    this.flyTo((x0 + x1) / 2, (y0 + y1) / 2, k, animate);
  }

  /**
   * Opening view. On a wide screen that is the whole map. On a tall one the whole map would be a thin
   * strip, so the rows fill the height instead and the view starts at the beginning of time.
   */
  home(animate = true): void {
    if (this.later(() => this.home(false))) return;
    const m = this.graph.scene.meta;
    const pad = 28;
    const free = Math.max(60, this.width - RAIL_W - this.insets.right);
    const kHeight = Math.max(60, this.height - RULER_H - this.insets.bottom - 2 * pad) / (m.y1 - m.y0);
    if ((m.x1 - m.x0) * kHeight <= (free - 2 * pad) * 1.15) {
      this.fit(animate);
      return;
    }
    this.flyTo(m.x0 + (free / 2 - pad) / kHeight, (m.y0 + m.y1) / 2, kHeight, animate);
  }

  /** Show the whole map. */
  fit(animate = true): void {
    if (this.later(() => this.fit(false))) return;
    const m = this.graph.scene.meta;
    this.fitBox(m.x0, m.y0, m.x1, m.y1, K_MAX, animate);
  }

  /** Show everything that is lit. */
  fitTrace(animate = true): void {
    if (this.later(() => this.fitTrace(false))) return;
    const trace = this.trace;
    if (!trace) return;
    const { nodes } = this.graph.scene;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const i of trace.nodes.keys()) {
      const n = nodes[i];
      x0 = Math.min(x0, n.x - 280);
      y0 = Math.min(y0, n.y - 40);
      x1 = Math.max(x1, n.x + n.w + 40);
      y1 = Math.max(y1, n.y + n.h + 40);
    }
    if (x0 < x1) this.fitBox(x0, y0, x1, y1, 0.85, animate);
  }

  flyToNode(index: number, animate = true): void {
    if (this.later(() => this.flyToNode(index, false))) return;
    const n = this.graph.scene.nodes[index];
    if (!n) return;
    const k = this.cam.k >= 0.55 && this.cam.k <= 1.3 && animate ? this.cam.k : 0.8;
    this.flyTo(n.x + n.w / 2 - 110, n.y + n.h / 2, k, animate);
  }

  flyToEdge(index: number, animate = true): void {
    if (this.later(() => this.flyToEdge(index, false))) return;
    const o = index * 4;
    const b = this.graph.edgeBox;
    if (o + 3 >= b.length) return;
    this.fitBox(b[o] - 320, b[o + 1] - 120, b[o + 2] + 320, b[o + 3] + 120, 0.8, animate);
  }

  zoomBy(factor: number): void {
    const c = this.centre();
    this.flyTo(c.cx, c.cy, this.cam.k * factor, true, 180);
  }

  /** Put a world point in the middle (used by the overview map). */
  panTo(cx: number, cy: number): void {
    this.fly = null;
    this.setCentre(cx, cy, this.cam.k);
    this.invalidate();
  }

  private zoomAt(px: number, py: number, factor: number): void {
    const k0 = this.cam.k;
    const k1 = clamp(k0 * factor, this.kMin, K_MAX);
    const wx = this.cam.x + px / k0;
    const wy = this.cam.y + py / k0;
    this.cam.k = k1;
    this.cam.x = wx - px / k1;
    this.cam.y = wy - py / k1;
    this.keepInReach();
    this.invalidate();
  }

  // ───────────────────────── frame loop ─────────────────────────

  private invalidate(): void {
    if (!this.raf && this.ctx) this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    const ctx = this.ctx;
    if (!ctx || !this.placed) return;
    let again = false;
    if (this.fly) {
      const f = this.fly;
      const t = clamp((now - f.t0) / f.ms, 0, 1);
      const e = easeInOut(t);
      const k = f.k0 * Math.pow(f.k1 / f.k0, e) * (1 - f.arc * Math.sin(Math.PI * e));
      this.setCentre(f.cx0 + (f.cx1 - f.cx0) * e, f.cy0 + (f.cy1 - f.cy0) * e, k);
      if (t < 1) again = true;
      else this.fly = null;
    }
    let traceAge = Infinity;
    if (this.trace) {
      const age = now - this.traceStart;
      if (age < waveDuration(this.trace)) {
        traceAge = Math.max(0, age);
        again = true;
      }
    }
    if (this.lensMode === 'map' && this.cam.k >= LENS_BELOW) this.lensMode = this.lensWanted = 'none'; // zoomed in meanwhile
    this.renderer.draw({
      lens: this.lensSpec(),
      ctx,
      dpr: this.dpr,
      width: this.width,
      height: this.height,
      cam: this.cam,
      hidden: this.hidden,
      trace: this.trace,
      traceAge,
      hoverNode: this.hover?.type === 'node' ? this.hover.index : -1,
      hoverEdge: this.hover?.type === 'edge' ? this.hover.index : -1,
    });
    const sig = `${this.cam.x.toFixed(1)}|${this.cam.y.toFixed(1)}|${this.cam.k.toFixed(5)}|${this.width}|${this.height}`;
    if (sig !== this.lastView) {
      this.lastView = sig;
      for (const listener of this.viewListeners) listener();
    }
    if (again) this.invalidate();
  };

  // ───────────────────────── picking ─────────────────────────

  private pickAt(px: number, py: number): Hover {
    if (py < RULER_H || px < RAIL_W) return null;
    const { scene, edgeBox } = this.graph;
    const wx = this.cam.x + px / this.cam.k;
    const wy = this.cam.y + py / this.cam.k;
    // Under the magnifier the reader aims at what the magnifier shows, so its zoom sets the tolerances.
    const k = this.lensMode === 'map' ? LENS_ZOOM : this.cam.k;
    const pad = k < 0.2 ? 3 / k : 0; // far out, a card is a few pixels tall: be generous
    for (let i = 0; i < scene.nodes.length; i++) {
      const n = scene.nodes[i];
      if (wx >= n.x - pad && wx <= n.x + n.w + pad && wy >= n.y - pad && wy <= n.y + n.h + pad) return { type: 'node', index: i };
    }
    if (k >= BOX_ZOOM * 0.75) {
      for (let i = 0; i < scene.edges.length; i++) {
        const e = scene.edges[i];
        if (!e.box || this.hidden.has(e.type)) continue;
        if (wx >= e.box[0] && wx <= e.box[0] + e.box[2] && wy >= e.box[1] && wy <= e.box[1] + e.box[3]) return { type: 'edge', index: i };
      }
    }
    if (k < 0.1) return null; // the links are a hairline mesh at this distance
    const tol = 5 / k;
    let best = -1;
    let bestD = tol;
    for (let i = 0; i < scene.edges.length; i++) {
      const o = i * 4;
      if (wx < edgeBox[o] - tol || wx > edgeBox[o + 2] + tol || wy < edgeBox[o + 1] - tol || wy > edgeBox[o + 3] + tol) continue;
      const e = scene.edges[i];
      if (this.hidden.has(e.type)) continue;
      for (const pts of e.fan ? [e.pts, e.fan] : [e.pts]) {
        for (let p = 0; p + 3 < pts.length; p += 2) {
          const d = distToSegment(wx, wy, pts[p], pts[p + 1], pts[p + 2], pts[p + 3]);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    return best >= 0 ? { type: 'edge', index: best } : null;
  }

  private setHover(hover: Hover, clientX: number, clientY: number): void {
    const changed = hover?.type !== this.hover?.type || hover?.index !== this.hover?.index;
    this.hover = hover;
    if (changed) {
      if (this.canvas) this.canvas.style.cursor = hover ? 'pointer' : '';
      this.invalidate();
    }
    // No tooltip while the magnifier is out: it already shows the names, and it sits where the tooltip would.
    const told = this.lensMode === 'none' ? hover : null;
    if (changed || hover) for (const listener of this.hoverListeners) listener(told, clientX, clientY);
  }

  // ───────────────────────── magnifier ─────────────────────────

  private updateLens(): void {
    const p = this.pointer;
    let want: LensMode = 'none';
    if (p.inside && !this.pointers.size) {
      if (p.y < RULER_H) want = p.x > RAIL_W ? 'time' : 'none';
      else if (p.x < RAIL_W) want = 'field';
      else if (this.alt && this.cam.k < LENS_BELOW) want = 'map';
    }
    if (want === this.lensWanted) return;
    this.lensWanted = want;
    window.clearTimeout(this.lensTimer);
    const onRuler = (m: LensMode) => m === 'time' || m === 'field';
    if (onRuler(want) && !onRuler(this.lensMode)) this.lensTimer = window.setTimeout(() => this.setLens(want), RULER_DWELL);
    else this.setLens(want);
  }

  private setLens(mode: LensMode): void {
    if (mode === this.lensMode) return;
    this.lensMode = mode;
    if (mode !== 'none') for (const listener of this.hoverListeners) listener(null, 0, 0);
    this.invalidate();
  }

  private lensSpec(): LensSpec | undefined {
    const mode = this.lensMode;
    if (mode === 'none') return undefined;
    const size = Math.min(LENS_SIZE, Math.floor(Math.min(this.width - RAIL_W, this.height - RULER_H) - 20));
    if (size < 160) return undefined;
    const { x: px, y: py } = this.pointer;
    const k = this.cam.k;
    // Readable from far away; and still a magnifier (never a same-size copy) once the map itself is readable.
    const zoom = clamp(k * 1.6, LENS_ZOOM, K_MAX);
    const wx = this.cam.x + px / k;
    const wy = this.cam.y + py / k;
    if (mode === 'map') {
      // A loupe: what is under the pointer on the map is under the pointer in the square.
      const x = clamp(px - size / 2, 0, this.width - size);
      const y = clamp(py - size / 2, 0, this.height - size);
      return { x, y, size, rulerScale: 1.15, guide: 'none', guideAt: 0, cam: { x: wx - (px - x) / zoom, y: wy - (py - y) / zoom, k: zoom } };
    }
    const rulerScale = 1.55;
    const m = this.graph.scene.meta;
    if (mode === 'time') {
      // Hangs below the ruler: the pointer's moment in time, and the rows that start right under the
      // ruler (the first rows of the map, when the view begins above it).
      const x = clamp(px - size / 2, RAIL_W + 6, this.width - size - 6);
      const camY = Math.max(this.cam.y + RULER_H / k, m.y0 - 24) - (RULER_H * rulerScale) / zoom;
      return { x, y: RULER_H + 8, size, rulerScale, guide: 'x', guideAt: px - x, cam: { x: wx - (px - x) / zoom, y: camY, k: zoom } };
    }
    // Beside the rail: the pointer's row, and the columns that start right beside the rail (the first
    // columns of the map, when the view begins left of it).
    const y = clamp(py - size / 2, RULER_H + 6, this.height - size - 6);
    const camX = Math.max(this.cam.x + RAIL_W / k, m.x0 - 12) - (RAIL_W * rulerScale) / zoom;
    return { x: RAIL_W + 8, y, size, rulerScale, guide: 'y', guideAt: py - y, cam: { x: camX, y: wy - (py - y) / zoom, k: zoom } };
  }

  private readonly onAlt = (e: KeyboardEvent): void => {
    if (e.key !== 'Alt') return;
    // Pressed alone, Alt would otherwise move the focus to the browser's menu bar on Windows and Linux.
    if (this.pointer.inside) e.preventDefault();
    const down = e.type === 'keydown';
    if (down === this.alt) return;
    this.alt = down;
    this.updateLens();
  };

  private readonly onBlur = (): void => {
    this.alt = false;
    this.updateLens();
  };

  private local(e: { clientX: number; clientY: number }): [number, number] {
    const rect = this.canvas!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  // ───────────────────────── input ─────────────────────────

  private measurePinch(): { dist: number; cx: number; cy: number } {
    const [a, b] = [...this.pointers.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    // Left, middle and right button all drag the map. Only the left one selects.
    if (e.pointerType === 'mouse' && e.button > 2) return;
    this.canvas?.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.fly = null;
    this.updateLens(); // no magnifier while a button is down
    if (this.pointers.size === 1) {
      this.drag = { x0: e.clientX, y0: e.clientY, moved: false, pick: e.pointerType !== 'mouse' || e.button === 0 };
    } else if (this.pointers.size === 2) {
      this.pinch = this.measurePinch();
      if (this.drag) this.drag.moved = true;
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'touch') return;
      const [x, y] = this.local(e);
      this.pointer = { x, y, inside: true };
      this.alt = e.altKey;
      this.updateLens();
      this.setHover(this.pickAt(x, y), e.clientX, e.clientY);
      if (this.lensMode !== 'none') this.invalidate(); // the magnifier follows the pointer
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 1 && this.drag) {
      if (!this.drag.moved && Math.hypot(e.clientX - this.drag.x0, e.clientY - this.drag.y0) > 4) {
        this.drag.moved = true;
        this.setHover(null, 0, 0);
        if (this.canvas) this.canvas.style.cursor = 'grabbing';
      }
      if (this.drag.moved) {
        this.cam.x -= dx / this.cam.k;
        this.cam.y -= dy / this.cam.k;
        this.keepInReach();
        this.invalidate();
      }
    } else if (this.pointers.size === 2 && this.pinch) {
      const now = this.measurePinch();
      const [px, py] = this.local({ clientX: now.cx, clientY: now.cy });
      this.cam.x -= (now.cx - this.pinch.cx) / this.cam.k;
      this.cam.y -= (now.cy - this.pinch.cy) / this.cam.k;
      this.zoomAt(px, py, now.dist / this.pinch.dist);
      this.pinch = now;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size === 0) {
      const click = this.drag && !this.drag.moved && this.drag.pick && e.type === 'pointerup';
      this.drag = null;
      this.pinch = null;
      if (e.pointerType !== 'touch' && e.type === 'pointerup') {
        const [x, y] = this.local(e);
        this.pointer = { x, y, inside: true };
        this.updateLens();
      }
      if (this.canvas) this.canvas.style.cursor = this.hover ? 'pointer' : '';
      if (click) {
        const hit = this.pickAt(...this.local(e));
        if (!hit) this.onPick(null);
        else if (hit.type === 'node') this.onPick({ type: 'node', id: this.graph.scene.nodes[hit.index].id });
        else this.onPick({ type: 'edge', index: hit.index });
      }
    } else {
      // One finger of a pinch is still down: keep panning with it, but it is no longer a tap.
      this.pinch = null;
      const rest = [...this.pointers.values()][0];
      this.drag = { x0: rest.x, y0: rest.y, moved: true, pick: false };
    }
  };

  /** The right button drags the map, so its menu must not open (on macOS it opens on press, before any drag). */
  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  /** Keeps the middle button from starting the browser's auto-scroll. */
  private readonly onMouseDown = (e: MouseEvent): void => {
    if (e.button === 1) e.preventDefault();
  };

  private readonly onPointerLeave = (): void => {
    this.pointer.inside = false;
    this.updateLens();
    if (!this.pointers.size) this.setHover(null, 0, 0);
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.fly = null;
    const delta = e.deltaY * (e.deltaMode === 1 ? 32 : 1);
    const [px, py] = this.local(e);
    // A pinch on a trackpad arrives as a wheel event with ctrlKey set and small deltas.
    this.zoomAt(px, py, Math.exp(-delta * (e.ctrlKey ? 0.012 : 0.0022)));
  };

  private readonly onDoubleClick = (e: MouseEvent): void => {
    const [px, py] = this.local(e);
    if (this.pickAt(px, py)) return;
    const k = this.cam.k * 1.9;
    const wx = this.cam.x + px / this.cam.k;
    const wy = this.cam.y + py / this.cam.k;
    const c = this.centre();
    this.flyTo(wx + (c.ax - px) / k, wy + (c.ay - py) / k, k, true, 260);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const step = 110 / this.cam.k;
    const c = this.centre();
    switch (e.key) {
      case 'ArrowLeft':
        this.panTo(c.cx - step, c.cy);
        break;
      case 'ArrowRight':
        this.panTo(c.cx + step, c.cy);
        break;
      case 'ArrowUp':
        this.panTo(c.cx, c.cy - step);
        break;
      case 'ArrowDown':
        this.panTo(c.cx, c.cy + step);
        break;
      case '+':
      case '=':
        this.zoomBy(1.5);
        break;
      case '-':
      case '_':
        this.zoomBy(1 / 1.5);
        break;
      case '0':
        this.fit();
        break;
      default:
        return;
    }
    e.preventDefault();
  };
}
