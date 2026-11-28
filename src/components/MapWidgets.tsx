import { useEffect, useRef, useState } from 'react';
import { formatYear, type Graph, type Trace } from '../lib/graph';
import { LENS_BELOW, type Hover, type MapController } from '../map/controller';
import { NAME_MAX } from '../map/render';
import { FONT_SCALE, INK, KIND_STYLE, LANE_FILL, LINK_STYLE, PAPER } from '../theme';
import { LinkSample } from './Glyphs';

/** Zoom buttons and the current zoom, kept in step with the camera without re-rendering the app. */
export function ZoomBar({ controller }: { controller: MapController }) {
  const [percent, setPercent] = useState(() => Math.round(controller.getView().k * 100));
  useEffect(() => {
    const update = () => setPercent(Math.round(controller.getView().k * 100));
    update();
    return controller.subscribeView(update);
  }, [controller]);
  return (
    <div className="zoom" role="group" aria-label="Zoom">
      <button type="button" aria-label="Zoom out" onClick={() => controller.zoomBy(1 / 1.6)}>
        −
      </button>
      <output aria-label="Zoom level">{percent}%</output>
      <button type="button" aria-label="Zoom in" onClick={() => controller.zoomBy(1.6)}>
        +
      </button>
      <button type="button" className="zoom-fit" onClick={() => controller.fit()}>
        Whole map
      </button>
      {percent < LENS_BELOW * 100 && (
        <span className="zoom-hint">
          Hold <kbd>Alt</kbd> to magnify
        </span>
      )}
    </div>
  );
}

/** Names what is under the pointer: a card too small to read, or the two ends of a link. */
export function Tooltip({ controller }: { controller: MapController }) {
  const [state, setState] = useState<{ hover: NonNullable<Hover>; x: number; y: number } | null>(null);
  useEffect(
    () => controller.subscribeHover((hover, x, y) => setState(hover ? { hover, x, y } : null)),
    [controller],
  );
  if (!state) return null;
  const { scene } = controller.graph;
  const { hover } = state;
  let body: React.ReactNode;
  if (hover.type === 'node') {
    const n = scene.nodes[hover.index];
    // Once the card's own title is readable, repeating it next to the pointer only gets in the way.
    if (scene.meta.tiers[n.tier].tf * FONT_SCALE * controller.getView().k >= NAME_MAX + 1) return null;
    body = (
      <>
        <strong>{n.short}</strong>
        <span className="tip-meta">
          {scene.meta.kinds[n.kind]} · {n.life ?? formatYear(n.year)}
        </span>
      </>
    );
  } else {
    const e = scene.edges[hover.index];
    const a = scene.nodes[controller.graph.ea[hover.index]];
    const b = scene.nodes[controller.graph.eb[hover.index]];
    const sideways = e.type === 'col' || e.type === 'sim';
    body = (
      <>
        <strong>
          {a.short} {sideways ? '↔' : '→'} {b.short}
        </strong>
        {e.label && <span>{e.label}</span>}
        <span className="tip-meta">
          <LinkSample type={e.type} unsure={e.unsure} /> {scene.meta.linkTypes[e.type]}
        </span>
      </>
    );
  }
  const left = Math.min(state.x + 14, window.innerWidth - 300);
  const top = state.y + 18 > window.innerHeight - 110 ? state.y - 96 : state.y + 18;
  return (
    <div className="tip" style={{ left: Math.max(8, left), top }} role="presentation">
      {body}
    </div>
  );
}

const MINI_W = 208;

/** The whole map in a corner: where the window is, and where a trace reaches. Click or drag to move. */
export function Minimap({ controller, graph, trace }: { controller: MapController; graph: Graph; trace: Trace | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const m = graph.scene.meta;
  const scale = MINI_W / (m.x1 - m.x0);
  const height = Math.round((m.y1 - m.y0) * scale);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = MINI_W * dpr;
    el.height = height * dpr;
    const sx = (x: number) => (x - m.x0) * scale;
    const sy = (y: number) => (y - m.y0) * scale;

    const base = document.createElement('canvas');
    base.width = el.width;
    base.height = el.height;
    const bctx = base.getContext('2d');
    if (!bctx) return;
    bctx.scale(dpr, dpr);
    bctx.fillStyle = PAPER;
    bctx.fillRect(0, 0, MINI_W, height);
    graph.scene.lanes.forEach((lane, i) => {
      bctx.fillStyle = LANE_FILL[i % 2];
      bctx.fillRect(0, sy(lane.y0), MINI_W, (lane.y1 - lane.y0) * scale);
    });
    const dots = (target: CanvasRenderingContext2D, only: Trace | null) => {
      graph.scene.nodes.forEach((n, i) => {
        if (only && !only.nodes.has(i)) return;
        target.fillStyle = only ? INK : KIND_STYLE[n.kind].stroke;
        target.fillRect(sx(n.x), sy(n.y), Math.max(1.6, n.w * scale), Math.max(1.4, n.h * scale));
      });
    };
    dots(bctx, null);
    bctx.fillStyle = '#AEB7C2';
    for (const era of graph.scene.eras.slice(1)) bctx.fillRect(sx(era.x0), 0, 0.75, height);

    const draw = () => {
      const v = controller.getView();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, el.width, el.height);
      ctx.globalAlpha = trace ? 0.35 : 1;
      ctx.drawImage(base, 0, 0);
      ctx.globalAlpha = 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (trace) dots(ctx, trace);
      if (!v.width) return;
      const x = sx(v.x);
      const y = sy(v.y);
      const w = (v.width / v.k) * scale;
      const h = (v.height / v.k) * scale;
      ctx.fillStyle = 'rgba(18, 22, 28, 0.07)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = LINK_STYLE.uni.color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.75, y + 0.75, Math.max(2, w - 1.5), Math.max(2, h - 1.5));
    };
    draw();
    return controller.subscribeView(draw);
  }, [controller, graph, trace, m, scale, height]);

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    controller.panTo(m.x0 + (e.clientX - rect.left) / scale, m.y0 + (e.clientY - rect.top) / scale);
  };

  return (
    <canvas
      ref={canvas}
      className="minimap"
      style={{ width: MINI_W, height }}
      aria-hidden="true"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => {
        if (e.buttons & 1 || e.pointerType === 'touch') move(e);
      }}
    />
  );
}
