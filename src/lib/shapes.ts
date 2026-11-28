import type { Kind } from '../types';

/** Same outline constants as the generator (build.py), in design units. */
const HEX_CUT = 20;
const SLANT = 22;
const POINT = 24;
export const EAR = 20;
const ROUND = 10;

/** The subset of Path2D / CanvasRenderingContext2D that an outline needs. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  closePath(): void;
}

/** Each kind of card has its own outline, so the kinds can be told apart without colour. */
export function traceShape(p: PathSink, kind: Kind, x: number, y: number, w: number, h: number, scale = 1): void {
  const poly = (pts: [number, number][]) => {
    pts.forEach(([px, py], i) => (i ? p.lineTo(px, py) : p.moveTo(px, py)));
    p.closePath();
  };
  switch (kind) {
    case 'P': {
      const r = Math.min(ROUND * scale, w / 2, h / 2);
      p.moveTo(x + r, y);
      p.lineTo(x + w - r, y);
      p.quadraticCurveTo(x + w, y, x + w, y + r);
      p.lineTo(x + w, y + h - r);
      p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      p.lineTo(x + r, y + h);
      p.quadraticCurveTo(x, y + h, x, y + h - r);
      p.lineTo(x, y + r);
      p.quadraticCurveTo(x, y, x + r, y);
      p.closePath();
      return;
    }
    case 'I':
      return poly([
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ]);
    case 'D':
    case 'F': {
      const c = HEX_CUT * scale;
      return poly([
        [x + c, y],
        [x + w - c, y],
        [x + w, y + h / 2],
        [x + w - c, y + h],
        [x + c, y + h],
        [x, y + h / 2],
      ]);
    }
    case 'X': {
      const s = SLANT * scale;
      return poly([
        [x + s, y],
        [x + w, y],
        [x + w - s, y + h],
        [x, y + h],
      ]);
    }
    case 'M': {
      const t = POINT * scale;
      return poly([
        [x, y],
        [x + w - t, y],
        [x + w, y + h / 2],
        [x + w - t, y + h],
        [x, y + h],
      ]);
    }
    case 'W': {
      const e = EAR * scale;
      return poly([
        [x, y],
        [x + w - e, y],
        [x + w, y + e],
        [x + w, y + h],
        [x, y + h],
      ]);
    }
    case 'E': {
      const r = Math.min(h / 2, 46 * scale);
      p.moveTo(x + r, y);
      p.lineTo(x + w - r, y);
      p.quadraticCurveTo(x + w, y, x + w, y + h / 2);
      p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      p.lineTo(x + r, y + h);
      p.quadraticCurveTo(x, y + h, x, y + h / 2);
      p.quadraticCurveTo(x, y, x + r, y);
      p.closePath();
      return;
    }
  }
}

/** The same outline as an SVG path, for the key and the detail panel. */
export function shapeSvgPath(kind: Kind, w: number, h: number, scale = 1, inset = 0): string {
  const d: string[] = [];
  const f = (v: number) => Number(v.toFixed(2));
  traceShape(
    {
      moveTo: (x, y) => d.push(`M${f(x)} ${f(y)}`),
      lineTo: (x, y) => d.push(`L${f(x)} ${f(y)}`),
      quadraticCurveTo: (cx, cy, x, y) => d.push(`Q${f(cx)} ${f(cy)} ${f(x)} ${f(y)}`),
      closePath: () => d.push('Z'),
    },
    kind,
    inset,
    inset,
    w - 2 * inset,
    h - 2 * inset,
    scale,
  );
  return d.join(' ');
}
