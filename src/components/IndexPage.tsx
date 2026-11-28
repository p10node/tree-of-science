import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { formatYear, type Graph } from '../lib/graph';
import { SECTION_NAME, type Group, type Groups } from '../lib/groups';
import { ALL } from '../lib/route';
import { fold } from '../lib/search';
import { CONTACT_EMAIL, SITE } from '../site';
import { KindGlyph } from './Glyphs';

interface Props {
  graph: Graph;
  groups: Groups;
  /** A group id, 'all', or null for the table of contents. */
  list: string | null;
  hidden: boolean;
  portraitBase: string;
}

/**
 * The index: a table of contents of the categories, and one list page per category. It stays mounted
 * while the map is shown, so coming back finds the same list at the same place.
 */
export function IndexPage({ graph, groups, list, hidden, portraitBase }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scrolled = useRef(new Map<string, number>());
  const key = list ?? '';

  useLayoutEffect(() => {
    if (!hidden && scroller.current) scroller.current.scrollTop = scrolled.current.get(key) ?? 0;
  }, [key, hidden]);

  useEffect(() => {
    if (!hidden) heading.current?.focus({ preventScroll: true }); // a new page starts at its title, for keyboard and screen reader
  }, [key, hidden]);

  const group = list && list !== ALL ? (groups.byId.get(list) ?? null) : null;
  return (
    <main
      ref={scroller}
      className="ix"
      hidden={hidden}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.clientHeight > 0) scrolled.current.set(key, el.scrollTop); // not while it is hidden
      }}
    >
      <div className="ix-inner">
        {list === null ? (
          <Contents groups={groups} heading={heading} />
        ) : (
          <CardList key={key} graph={graph} groups={groups} group={group} portraitBase={portraitBase} heading={heading} />
        )}
        <footer className="ix-foot">
          <p>
            Found a wrong date, or a link that should be here? Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
            , or change it yourself in the <a href={SITE.repository}>open source</a>.
          </p>
          <p>
            Each card also has a <a href="./browse/">plain page</a> to read or share.
          </p>
        </footer>
      </div>
    </main>
  );
}

function Contents({ groups, heading }: { groups: Groups; heading: RefObject<HTMLHeadingElement | null> }) {
  const total = groups.all.length;
  const line = (g: Group, glyph?: ReactNode) => (
    <a className="toc-line" href={`#/index/${g.id}`}>
      {glyph}
      <span className="toc-name">{g.label}</span>
      <span className="toc-dots" aria-hidden="true" />
      <span className="count">{g.nodes.length}</span>
    </a>
  );
  return (
    <>
      <p className="ix-eyebrow">The Tree of Science</p>
      <h1 ref={heading} tabIndex={-1}>
        Index
      </h1>
      <p className="ix-note">
        The {total} cards of the map, shelved three ways: by field, by kind and by time. Open a shelf to read its cards as a
        list, or to light it up on the map.
      </p>
      <p className="ix-quick">
        <a className="btn" href={`#/index/${ALL}`}>
          All {total} cards
        </a>
        {groups.picks.map((g) => (
          <a key={g.id} className="btn" href={`#/index/${g.id}`}>
            {g.label} · {g.nodes.length}
          </a>
        ))}
      </p>

      <div className="toc">
        <section className="toc-fields" aria-labelledby="toc-fields">
          <h2 id="toc-fields">By field</h2>
          <ul>
            {groups.fields.map((f) => (
              <li key={f.id}>
                {line(f)}
                <ul className="toc-subs">
                  {groups.subs
                    .filter((s) => s.parent === f.id)
                    .map((s) => (
                      <li key={s.id}>{line(s)}</li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="toc-kinds">
          <h2 id="toc-kinds">By kind</h2>
          <ul>
            {groups.kinds.map((k) => (
              <li key={k.id}>{line(k, k.kind && <KindGlyph kind={k.kind} />)}</li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="toc-eras">
          <h2 id="toc-eras">By time</h2>
          <ul>
            {groups.eras.map((e) => (
              <li key={e.id}>{line(e)}</li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

type Arrange = 'time' | 'field' | 'az';

interface Shelf {
  key: string;
  title: string;
  /** Page of that category, when the shelf is one. */
  href?: string;
  items: number[];
}

/** "The Origin…" files under O, "A Dynamical Theory…" under D. */
const sortKey = (title: string) => fold(title).replace(/^(the|an|a)\s+/, '').replace(/^[^a-z0-9]+/, '');

function CardList({
  graph,
  groups,
  group,
  portraitBase,
  heading,
}: {
  graph: Graph;
  groups: Groups;
  /** null = every card */
  group: Group | null;
  portraitBase: string;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const { scene } = graph;
  const members = group ? group.nodes : groups.all;
  const inField = group?.section === 'field';
  const options: Arrange[] = group?.section === 'sub' ? ['time', 'az'] : ['time', 'field', 'az'];
  const [arrange, setArrange] = useState<Arrange>(group?.section === 'era' ? 'field' : 'time');
  const [query, setQuery] = useState('');

  const haystack = useMemo(() => scene.nodes.map((n) => fold(`${n.title} ${n.sub} ${n.life ?? ''} ${formatYear(n.year)}`)), [scene]);
  const shown = useMemo(() => {
    const tokens = fold(query).split(/\s+/).filter(Boolean);
    return tokens.length ? members.filter((i) => tokens.every((t) => haystack[i].includes(t))) : members;
  }, [members, query, haystack]);

  const shelves = useMemo<Shelf[]>(() => {
    const by = new Map<string, Shelf>();
    const put = (key: string, title: string, href: string | undefined, i: number) => {
      let shelf = by.get(key);
      if (!shelf) by.set(key, (shelf = { key, title, href, items: [] }));
      shelf.items.push(i);
    };
    if (arrange === 'az') {
      const keyed = shown.map((i) => ({ i, k: sortKey(scene.nodes[i].title) })).sort((p, q) => p.k.localeCompare(q.k));
      for (const { i, k } of keyed) {
        const letter = /^[a-z]/.test(k) ? k[0].toUpperCase() : '0–9';
        put(letter, letter, undefined, i);
      }
      return [...by.values()];
    }
    // `shown` is already oldest first; the shelves keep the order of the map (eras left to right, rows top to bottom).
    const order: Group[] = arrange === 'time' ? groups.eras : inField ? groups.subs : groups.fields;
    for (const i of shown) {
      const n = scene.nodes[i];
      const id = arrange === 'time' ? `era/${groups.eraOf[i] + 1}` : inField ? `sub/${n.band}` : `field/${n.band.split('.')[0]}`;
      const g = groups.byId.get(id);
      put(id, g?.label ?? id, g && g.id !== group?.id ? `#/index/${g.id}` : undefined, i);
    }
    return order.flatMap((g) => by.get(g.id) ?? []);
  }, [arrange, shown, scene, groups, group, inField]);

  const parent = group?.parent ? groups.byId.get(group.parent) : undefined;
  const subs = inField ? groups.subs.filter((s) => s.parent === group?.id) : [];
  const label: Record<Arrange, string> = { time: 'By time', field: inField ? 'By sub-field' : 'By field', az: 'A–Z' };

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href="#/index">Index</a>
        {parent && (
          <>
            <span aria-hidden="true">/</span>
            <a href={`#/index/${parent.id}`}>{parent.label}</a>
          </>
        )}
        <span aria-hidden="true">/</span>
        <span>{group ? SECTION_NAME[group.section] : 'Everything'}</span>
      </nav>
      <h1 ref={heading} tabIndex={-1}>
        {group ? group.label : 'All cards'}
      </h1>
      {group?.note && !inField && <p className="ix-note">{group.note}</p>}
      {subs.length > 0 && (
        <p className="ix-quick">
          {subs.map((s) => (
            <a key={s.id} className="btn" href={`#/index/${s.id}`}>
              {s.label} · {s.nodes.length}
            </a>
          ))}
        </p>
      )}

      <div className="ix-tools">
        <div className="seg seg-inline" role="group" aria-label="Arrange the list">
          {options.map((o) => (
            <button key={o} type="button" aria-pressed={arrange === o} onClick={() => setArrange(o)}>
              {label[o]}
            </button>
          ))}
        </div>
        <input
          className="ix-filter"
          type="text"
          inputMode="search"
          aria-label="Filter this list"
          placeholder={`Filter ${members.length} cards`}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="count" role="status">
          {query.trim() ? `${shown.length} of ${members.length}` : `${members.length} cards`}
        </span>
        {group && (
          <a className="btn ix-show" href={`#/${group.id}`}>
            Show on the map
          </a>
        )}
      </div>

      {shown.length === 0 && (
        <p className="ix-empty">
          No card in this list matches “{query.trim()}”.{' '}
          <button type="button" className="text-btn" onClick={() => setQuery('')}>
            Clear the filter
          </button>
        </p>
      )}

      {shelves.map((shelf) => (
        <section key={shelf.key} className="shelf">
          <h2>
            {shelf.href ? <a href={shelf.href}>{shelf.title}</a> : shelf.title}
            <span className="count">{shelf.items.length}</span>
          </h2>
          <ul>
            {shelf.items.map((i) => {
              const n = scene.nodes[i];
              return (
                <li key={n.id}>
                  <a className="ix-row" href={`#${n.id}`}>
                    {n.img ? (
                      <img src={portraitBase + n.img.file} alt="" width={26} height={32} loading="lazy" />
                    ) : (
                      <KindGlyph kind={n.kind} />
                    )}
                    <span className="ix-text">
                      <span className="ix-title">{n.title}</span>
                      {n.sub && <span className="ix-sub">{n.sub}</span>}
                    </span>
                    <span className="ix-year">{n.life ?? formatYear(n.year)}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
