import type { CSSProperties } from 'react';
import { formatYear, relationsOf, type Graph, type Trace } from '../lib/graph';
import { SECTION_NAME, type Group } from '../lib/groups';
import { KIND_STYLE, LINK_STYLE } from '../theme';
import type { Selection, TraceMode } from '../types';
import { KindGlyph, LinkSample } from './Glyphs';

interface Props {
  graph: Graph;
  selection: NonNullable<Selection>;
  /** The category, when one is selected. */
  group: Group | null;
  mode: TraceMode;
  trace: Trace | null;
  portraitBase: string;
  onMode: (mode: TraceMode) => void;
  onSelect: (selection: Selection) => void;
  onShow: () => void;
  onClose: () => void;
}

const MODES: { mode: TraceMode; label: string }[] = [
  { mode: 'direct', label: 'Direct links' },
  { mode: 'roots', label: 'All it built on' },
  { mode: 'fruits', label: 'All it led to' },
];

export function Panel(props: Props) {
  if (props.selection.type === 'node') return <NodePanel {...props} />;
  if (props.selection.type === 'edge') return <LinkPanel {...props} />;
  return props.group ? <GroupPanel {...props} group={props.group} /> : null;
}

/** Name of the era a card stands in, when the era has a name and not just a span of years. */
function eraOf(graph: Graph, x: number): string {
  const era = graph.scene.eras.find((e) => x >= e.x0 && x < e.x1);
  const name = era ? era.short.replace(/^\d+\s+/, '') : '';
  return /[a-z]{3}/i.test(name) ? name : '';
}

function NodePanel({ graph, selection, mode, trace, portraitBase, onMode, onSelect, onShow, onClose }: Props) {
  const { scene } = graph;
  const index = selection.type === 'node' ? (graph.index.get(selection.id) ?? -1) : -1;
  const n = scene.nodes[index];
  if (!n) return null;
  const rel = relationsOf(graph, index);
  const kind = KIND_STYLE[n.kind];

  let note: string | null = null;
  if (trace && mode !== 'direct') {
    const others = [...trace.nodes.keys()].filter((i) => i !== index).map((i) => scene.nodes[i]);
    if (mode === 'roots') {
      const oldest = others.reduce<(typeof others)[number] | null>((a, b) => (!a || b.year < a.year ? b : a), null);
      note = oldest
        ? `Builds on ${others.length} earlier ${others.length === 1 ? 'card' : 'cards'}, back to ${oldest.short} (${formatYear(oldest.year)}).`
        : 'Nothing earlier on this map feeds into it.';
    } else {
      const latest = others.reduce<(typeof others)[number] | null>((a, b) => (!a || b.year > a.year ? b : a), null);
      note = latest
        ? `Fed into ${others.length} later ${others.length === 1 ? 'card' : 'cards'}, up to ${latest.short} (${formatYear(latest.year)}).`
        : 'Nothing later on this map builds on it.';
    }
  }

  const group = (title: string, edges: number[], hint?: string) =>
    edges.length > 0 && (
      <section className="rel">
        <h3>
          {title} <span className="count">{edges.length}</span>
        </h3>
        {hint && <p className="rel-hint">{hint}</p>}
        <ul>
          {edges.map((e) => {
            const edge = scene.edges[e];
            const other = scene.nodes[graph.ea[e] === index ? graph.eb[e] : graph.ea[e]];
            return (
              <li key={e} style={{ '--link': LINK_STYLE[edge.type].color } as CSSProperties}>
                <button type="button" className="rel-item" onClick={() => onSelect({ type: 'node', id: other.id })}>
                  <span className="rel-top">
                    <span className="rel-name">{other.short}</span>
                    <span className="rel-year">{formatYear(other.year)}</span>
                  </span>
                  {edge.label && <span className="rel-label">{edge.label}</span>}
                  <span className="rel-type">
                    <LinkSample type={edge.type} unsure={edge.unsure} />
                    {scene.meta.linkTypes[edge.type]}
                    {edge.unsure && ' · disputed'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <aside className="panel" aria-label={`Details: ${n.title}`}>
      <header className="panel-head" style={{ '--kind': kind.stroke, '--kind-fill': kind.fill } as CSSProperties}>
        <p className="panel-kind">
          <KindGlyph kind={n.kind} />
          <span>{scene.meta.kinds[n.kind]}</span>
          <span className="panel-field">{scene.meta.bandNames[n.band]}</span>
        </p>
        <button type="button" className="icon-btn" aria-label="Close details" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="panel-body">
        <div className="panel-title">
          {n.img && (
            <img src={portraitBase + n.img.file} alt={`Portrait of ${n.title}`} width={n.img.w} height={n.img.h} loading="lazy" />
          )}
          <div>
            <h2>{n.title}</h2>
            <p className="panel-when">
              {n.life ?? formatYear(n.year)}
              {eraOf(graph, n.x) && <span> · {eraOf(graph, n.x)}</span>}
            </p>
          </div>
        </div>
        {n.sub && <p className="panel-sub">{n.sub}</p>}
        <div className="panel-actions">
          <button type="button" className="btn" onClick={onShow}>
            Show on map
          </button>
          <a className="btn" href={`./cards/${n.id}/`} title="A plain page of this card, for reading or sharing">
            Page
          </a>
          {n.wiki && (
            <a className="btn" href={`https://en.wikipedia.org/wiki/${encodeURIComponent(n.wiki.replace(/ /g, '_'))}`} target="_blank" rel="noreferrer">
              Wikipedia ↗
            </a>
          )}
        </div>

        <div className="seg" role="group" aria-label="What to highlight on the map">
          {MODES.map((m) => (
            <button key={m.mode} type="button" aria-pressed={mode === m.mode} onClick={() => onMode(m.mode)}>
              {m.label}
            </button>
          ))}
        </div>
        {note && <p className="trace-note">{note}</p>}

        {group('Built on', rel.builtOn)}
        {group('Led to', rel.ledTo)}
        {group('Alongside', rel.alongside, 'Worked together, or reached the same result at the same time.')}
        {group('Replaced', rel.replaced)}
        {group('Replaced by', rel.replacedBy)}
        {graph.degree[index] === 0 && <p className="rel-hint">No links to other cards.</p>}
      </div>
    </aside>
  );
}

function LinkPanel({ graph, selection, onSelect, onShow, onClose }: Props) {
  const { scene } = graph;
  const index = selection.type === 'edge' ? selection.index : -1;
  const e = scene.edges[index];
  if (!e) return null;
  const a = scene.nodes[graph.ea[index]];
  const b = scene.nodes[graph.eb[index]];
  const style = LINK_STYLE[e.type];
  const sideways = e.type === 'col' || e.type === 'sim';

  const end = (label: string, n: typeof a) => (
    <button type="button" className="link-end" onClick={() => onSelect({ type: 'node', id: n.id })}>
      <span className="link-end-role">{label}</span>
      <span className="link-end-name">
        <KindGlyph kind={n.kind} /> {n.short}
      </span>
      <span className="rel-year">{n.life ?? formatYear(n.year)}</span>
    </button>
  );

  return (
    <aside className="panel" aria-label={`Link: ${a.short} to ${b.short}`}>
      <header className="panel-head" style={{ '--kind': style.color, '--kind-fill': '#F9FAFB' } as CSSProperties}>
        <p className="panel-kind">
          <LinkSample type={e.type} unsure={e.unsure} />
          <span>{scene.meta.linkTypes[e.type]}</span>
          {e.unsure && <span className="panel-field">disputed</span>}
        </p>
        <button type="button" className="icon-btn" aria-label="Close details" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="panel-body">
        {e.label ? <h2 className="link-label">{e.label}</h2> : <h2 className="link-label">{scene.meta.linkTypes[e.type]}</h2>}
        <div className="link-ends" style={{ '--link': style.color } as CSSProperties}>
          {end(sideways ? 'Between' : e.type === 'ref' ? 'The newer' : 'From', a)}
          {end(sideways ? 'and' : e.type === 'ref' ? 'replaced' : 'to', b)}
        </div>
        <div className="panel-actions">
          <button type="button" className="btn" onClick={onShow}>
            Show on map
          </button>
        </div>
        {e.unsure && <p className="rel-hint">Historians still argue about this link, or about its date.</p>}
      </div>
    </aside>
  );
}

/** A whole category lit on the map: what it is, and its cards as a list to step through. */
function GroupPanel({ graph, group, onSelect, onShow, onClose }: Props & { group: Group }) {
  const { scene } = graph;
  return (
    <aside className="panel" aria-label={`Category: ${group.label}`}>
      <header className="panel-head" style={{ '--kind': 'var(--ink)', '--kind-fill': '#F9FAFB' } as CSSProperties}>
        <p className="panel-kind">
          {group.kind && <KindGlyph kind={group.kind} />}
          <span>{SECTION_NAME[group.section]}</span>
          <span className="panel-field">
            {group.nodes.length} {group.nodes.length === 1 ? 'card' : 'cards'}
          </span>
        </p>
        <button type="button" className="icon-btn" aria-label="Close details" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="panel-body">
        <h2 className="group-title">{group.label}</h2>
        {group.note && <p className="panel-sub">{group.note}</p>}
        <div className="panel-actions">
          <button type="button" className="btn" onClick={onShow}>
            Show on map
          </button>
          <a className="btn" href={`#/index/${group.id}`}>
            Open in the index
          </a>
        </div>
        <section className="rel">
          <h3>
            Cards <span className="count">{group.nodes.length}</span>
          </h3>
          <ul>
            {group.nodes.map((i) => {
              const n = scene.nodes[i];
              return (
                <li key={n.id} style={{ '--link': KIND_STYLE[n.kind].stroke } as CSSProperties}>
                  <button type="button" className="rel-item" onClick={() => onSelect({ type: 'node', id: n.id })}>
                    <span className="rel-top">
                      <span className="rel-name">{n.short}</span>
                      <span className="rel-year">{formatYear(n.year)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </aside>
  );
}
