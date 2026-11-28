import type { Graph, Trace } from '../lib/graph';
import type { LinkType, Selection } from '../types';
import { BOX_ZOOM, RAIL_W, RULER_H, Renderer, waveDuration, type Camera } from './render';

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
  private drag: { x0: number; y0: number; moved: boolean } | null = null;
  private pinch: { dist: number; cx: number; cy: number } | null = null;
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
    canvas.addEventListener('keydown', this.onKeyDown);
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
      canvas.removeEventListener('keydown', this.onKeyDown);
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

  /** Where to look once the canvas has a size, instead of the whole map. */
  startAt(sel: Selection): void {
    const go = () => {
      if (sel?.type === 'node') this.flyToNode(this.graph.index.get(sel.id) ?? -1, false);
      else if (sel?.type === 'edge') this.flyToEdge(sel.index, false);
      else this.home(false);
    };
    if (this.placed) go();
    else this.pendingStart = go;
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
    const m = this.graph.scene.meta;
    this.fitBox(m.x0, m.y0, m.x1, m.y1, K_MAX, animate);
  }

  /** Show everything that is lit. */
  fitTrace(): void {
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
    if (x0 < x1) this.fitBox(x0, y0, x1, y1, 0.85, true);
  }

  flyToNode(index: number, animate = true): void {
    const n = this.graph.scene.nodes[index];
    if (!n) return;
    const k = this.cam.k >= 0.55 && this.cam.k <= 1.3 && animate ? this.cam.k : 0.8;
    this.flyTo(n.x + n.w / 2 - 110, n.y + n.h / 2, k, animate);
  }

  flyToEdge(index: number, animate = true): void {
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
    this.renderer.draw({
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
    const k = this.cam.k;
    const wx = this.cam.x + px / k;
    const wy = this.cam.y + py / k;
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
    if (changed || hover) for (const listener of this.hoverListeners) listener(hover, clientX, clientY);
  }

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
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.canvas?.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.fly = null;
    if (this.pointers.size === 1) {
      this.drag = { x0: e.clientX, y0: e.clientY, moved: false };
    } else if (this.pointers.size === 2) {
      this.pinch = this.measurePinch();
      if (this.drag) this.drag.moved = true;
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') this.setHover(this.pickAt(...this.local(e)), e.clientX, e.clientY);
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
      const click = this.drag && !this.drag.moved && e.type === 'pointerup';
      this.drag = null;
      this.pinch = null;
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
      this.drag = { x0: rest.x, y0: rest.y, moved: true };
    }
  };

  private readonly onPointerLeave = (): void => {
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
