import { shapeSvgPath } from '../lib/shapes';
import { KIND_STYLE, LINK_STYLE } from '../theme';
import type { Kind, LinkType } from '../types';

/** The outline a kind of card has on the map, small. */
export function KindGlyph({ kind, height = 12 }: { kind: Kind; height?: number }) {
  const width = Math.round(height * 1.7);
  const style = KIND_STYLE[kind];
  return (
    <svg className="glyph" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path
        d={shapeSvgPath(kind, width, height, height / 60, 1)}
        fill={style.fill}
        stroke={style.stroke}
        strokeWidth={1.4}
        strokeLinejoin="round"
        strokeDasharray={kind === 'F' ? '3 2' : undefined}
      />
    </svg>
  );
}

/** A short piece of a link as it is drawn on the map: colour, dash, arrowhead or end dots. */
export function LinkSample({ type, unsure = false }: { type: LinkType; unsure?: boolean }) {
  const s = LINK_STYLE[type];
  const dash = unsure || s.dash === 'dashed' ? '5 3' : s.dash === 'dotted' ? '1.5 3' : undefined;
  const width = Math.min(3, s.width);
  return (
    <svg className="glyph" width={36} height={10} viewBox="0 0 36 10" aria-hidden="true">
      <line x1={s.start === 'dot' ? 4 : 1} y1={5} x2={s.end === 'arrow' ? 28 : 32} y2={5} stroke={s.color} strokeWidth={width} strokeDasharray={dash} />
      {s.end === 'arrow' && <path d="M35 5 L27 1.2 L27 8.8 Z" fill={s.color} />}
      {s.end === 'dot' && <circle cx={32} cy={5} r={3} fill={s.color} />}
      {s.start === 'dot' && <circle cx={4} cy={5} r={3} fill={s.color} />}
    </svg>
  );
}
