import { EAR, traceShape } from '../lib/shapes';
import { LINK_STYLE, type Dash } from '../theme';
import type { Kind, LinkType, Scene, SceneEdge, Tier } from '../types';

/**
 * Geometry that never changes after loading, kept as Path2D objects. Drawing the whole map is then a
 * few dozen fills and strokes instead of several thousand, whatever the zoom.
 */
export interface StaticPaths {
  /** Route of each edge: the right-angled line plus the last stretch into the target. */
  edge: Path2D[];
  /** Arrowhead / end dots of each edge. */
  mark: Path2D[];
  /** Label box of each edge, if it has one. */
  box: (Path2D | null)[];
  /** Outline of each card. */
  node: Path2D[];
  routeBatches: { type: LinkType; dash: Dash; path: Path2D }[];
  markBatches: { type: LinkType; path: Path2D }[];
  boxBatches: { type: LinkType; dashed: boolean; path: Path2D }[];
  nodeBatches: { kind: Kind; tier: Tier; path: Path2D }[];
  /** Folded corner of the "work" cards. */
  folds: Path2D;
}

const CORNER = 5;

/** Polyline with slightly rounded corners. */
function polyline(p: Path2D, pts: number[]): void {
  const n = pts.length / 2;
  p.moveTo(pts[0], pts[1]);
  for (let i = 1; i < n - 1; i++) {
    const cx = pts[i * 2];
    const cy = pts[i * 2 + 1];
    const before = Math.hypot(cx - pts[i * 2 - 2], cy - pts[i * 2 - 1]);
    const after = Math.hypot(pts[i * 2 + 2] - cx, pts[i * 2 + 3] - cy);
    const r = Math.min(CORNER, before / 2, after / 2);
    if (r < 0.75) p.lineTo(cx, cy);
    else p.arcTo(cx, cy, pts[i * 2 + 2], pts[i * 2 + 3], r);
  }
  p.lineTo(pts[n * 2 - 2], pts[n * 2 - 1]);
}

export function edgeDash(e: SceneEdge): Dash {
  return e.unsure ? 'dashed' : LINK_STYLE[e.type].dash;
}

export function boxDashed(e: SceneEdge): boolean {
  return !!e.unsure || e.type === 'inf' || e.type === 'sim';
}

/** The stretch that ends at the target card: the fan if there is one, else the last segment of the route. */
function lastStretch(e: SceneEdge): [number, number, number, number] {
  if (e.fan) return [e.fan[0], e.fan[1], e.fan[2], e.fan[3]];
  const n = e.pts.length;
  return [e.pts[n - 4], e.pts[n - 3], e.pts[n - 2], e.pts[n - 1]];
}

export function buildPaths(scene: Scene): StaticPaths {
  const edge: Path2D[] = [];
  const mark: Path2D[] = [];
  const box: (Path2D | null)[] = [];
  const routes = new Map<string, { type: LinkType; dash: Dash; path: Path2D }>();
  const marks = new Map<LinkType, Path2D>();
  const boxes = new Map<string, { type: LinkType; dashed: boolean; path: Path2D }>();

  for (const e of scene.edges) {
    const style = LINK_STYLE[e.type];
    const line = new Path2D();
    polyline(line, e.pts);
    if (e.fan) {
      line.moveTo(e.fan[0], e.fan[1]);
      line.lineTo(e.fan[2], e.fan[3]);
    }
    edge.push(line);
    const dash = edgeDash(e);
    const rk = `${e.type}|${dash}`;
    if (!routes.has(rk)) routes.set(rk, { type: e.type, dash, path: new Path2D() });
    routes.get(rk)!.path.addPath(line);

    const m = new Path2D();
    const [px, py, tx, ty] = lastStretch(e);
    if (style.end === 'arrow') {
      const len = 8 + 2.2 * style.width;
      const half = len * 0.42;
      const d = Math.hypot(tx - px, ty - py) || 1;
      const ux = (tx - px) / d;
      const uy = (ty - py) / d;
      const bx = tx - ux * len;
      const by = ty - uy * len;
      m.moveTo(tx, ty);
      m.lineTo(bx - uy * half, by + ux * half);
      m.lineTo(bx + uy * half, by - ux * half);
      m.closePath();
    } else if (style.end === 'dot') {
      m.moveTo(tx + 4.5, ty);
      m.arc(tx, ty, 4.5, 0, Math.PI * 2);
    }
    if (style.start === 'dot') {
      m.moveTo(e.pts[0] + 4.5, e.pts[1]);
      m.arc(e.pts[0], e.pts[1], 4.5, 0, Math.PI * 2);
    }
    mark.push(m);
    if (!marks.has(e.type)) marks.set(e.type, new Path2D());
    marks.get(e.type)!.addPath(m);

    if (e.box) {
      const b = new Path2D();
      b.roundRect(e.box[0], e.box[1], e.box[2], e.box[3], 3);
      box.push(b);
      const dashed = boxDashed(e);
      const bk = `${e.type}|${dashed}`;
      if (!boxes.has(bk)) boxes.set(bk, { type: e.type, dashed, path: new Path2D() });
      boxes.get(bk)!.path.addPath(b);
    } else {
      box.push(null);
    }
  }

  const node: Path2D[] = [];
  const nodes = new Map<string, { kind: Kind; tier: Tier; path: Path2D }>();
  const folds = new Path2D();
  for (const n of scene.nodes) {
    const p = new Path2D();
    traceShape(p, n.kind, n.x, n.y, n.w, n.h);
    node.push(p);
    const nk = `${n.kind}|${n.tier}`;
    if (!nodes.has(nk)) nodes.set(nk, { kind: n.kind, tier: n.tier, path: new Path2D() });
    nodes.get(nk)!.path.addPath(p);
    if (n.kind === 'W') {
      folds.moveTo(n.x + n.w - EAR, n.y);
      folds.lineTo(n.x + n.w - EAR, n.y + EAR);
      folds.lineTo(n.x + n.w, n.y + EAR);
    }
  }

  return {
    edge,
    mark,
    box,
    node,
    routeBatches: [...routes.values()],
    markBatches: [...marks.entries()].map(([type, path]) => ({ type, path })),
    boxBatches: [...boxes.values()],
    nodeBatches: [...nodes.values()],
    folds,
  };
}
