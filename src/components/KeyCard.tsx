import { useMemo } from 'react';
import type { Graph } from '../lib/graph';
import { KIND_ORDER, LINK_GROUPS } from '../theme';
import type { Kind, LinkType } from '../types';
import { KindGlyph, LinkSample } from './Glyphs';

interface Props {
  graph: Graph;
  hidden: ReadonlySet<LinkType>;
  onToggle: (type: LinkType) => void;
  onShowAll: () => void;
  onClose: () => void;
}

/** What the shapes and lines mean; the link rows also switch each type on and off. */
export function KeyCard({ graph, hidden, onToggle, onShowAll, onClose }: Props) {
  const { scene } = graph;
  const counts = useMemo(() => {
    const kinds = new Map<Kind, number>();
    const links = new Map<LinkType, number>();
    for (const n of scene.nodes) kinds.set(n.kind, (kinds.get(n.kind) ?? 0) + 1);
    for (const e of scene.edges) links.set(e.type, (links.get(e.type) ?? 0) + 1);
    return { kinds, links };
  }, [scene]);

  return (
    <section className="card key" aria-label="Key">
      <header className="card-head">
        <h2>Key</h2>
        <button type="button" className="icon-btn" aria-label="Close key" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="card-body">
        <h3>Cards</h3>
        <ul className="key-kinds">
          {KIND_ORDER.map((kind) => (
            <li key={kind}>
              <KindGlyph kind={kind} height={13} />
              <span>{scene.meta.kinds[kind]}</span>
              <span className="count">{counts.kinds.get(kind) ?? 0}</span>
            </li>
          ))}
        </ul>
        <p className="key-note">
          The larger the card, the bigger the turning point. A person sits at the year of their main contribution, not their
          birth.
        </p>

        <div className="key-links-head">
          <h3>Links</h3>
          {hidden.size > 0 && (
            <button type="button" className="text-btn" onClick={onShowAll}>
              Show all
            </button>
          )}
        </div>
        {LINK_GROUPS.map((group) => (
          <fieldset key={group.title} className="key-group">
            <legend>{group.title}</legend>
            {group.types.map((type) => (
              <label key={type} className="key-link">
                <input type="checkbox" checked={!hidden.has(type)} onChange={() => onToggle(type)} />
                <LinkSample type={type} />
                <span>{scene.meta.linkTypes[type]}</span>
                <span className="count">{counts.links.get(type) ?? 0}</span>
              </label>
            ))}
          </fieldset>
        ))}
        <p className="key-note">
          A link leaves its source on the right and enters its target from the left, through a small box that names the
          source and says what was passed on. Links run forward in time, except “refutes / replaces”, which points back at
          the older theory. A dashed line with “?” is one historians still dispute.
        </p>
        <p className="key-note">
          From far away, hold Alt over the map for a magnifier. Rest the pointer on the time ruler or the field rail to read
          it larger.
        </p>
      </div>
    </section>
  );
}
