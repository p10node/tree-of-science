import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { About } from './components/About';
import { IndexPage } from './components/IndexPage';
import { KeyCard } from './components/KeyCard';
import { Minimap, Tooltip, ZoomBar } from './components/MapWidgets';
import { Panel } from './components/Panel';
import { Search } from './components/Search';
import { installFonts } from './fonts';
import { buildGraph, buildGroupTrace, buildTrace, formatYear, selectionToHash, type Graph } from './lib/graph';
import { buildGroups } from './lib/groups';
import { ALL, parseRoute, routeToHash } from './lib/route';
import { buildSearch } from './lib/search';
import { MapController } from './map/controller';
import type { LinkType, Scene, Selection, TraceMode } from './types';

const BASE = import.meta.env.BASE_URL;
const NARROW = '(max-width: 760px)';
/** Cards whose whole ancestry the introduction offers to light up. */
const STARTERS = ['gr1915', 'double_helix', 'llm'];
const INTRO_KEY = 'tree-of-science:intro-seen';
const SITE = 'The Tree of Science';

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; graph: Graph };

export function App() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const data = fetch(`${BASE}data/scene.json`).then((r) => {
      if (!r.ok) throw new Error(`The server answered ${r.status} for the map data.`);
      return r.json() as Promise<Scene>;
    });
    Promise.all([data, installFonts()])
      .then(([scene]) => live && setLoad({ status: 'ready', graph: buildGraph(scene) }))
      .catch((err: unknown) => {
        if (!live) return;
        const offline = err instanceof TypeError;
        setLoad({
          status: 'error',
          message: offline ? 'The map data could not be reached. Check the connection.' : err instanceof Error ? err.message : String(err),
        });
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  if (load.status === 'ready') return <Explorer graph={load.graph} />;
  return (
    <div className="splash" role="status">
      <p className="splash-name">{SITE}</p>
      {load.status === 'loading' ? (
        <p className="splash-note">Drawing the map…</p>
      ) : (
        <>
          <p className="splash-note">{load.message}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setLoad({ status: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        </>
      )}
    </div>
  );
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', notify);
      return () => mq.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}

function introSeen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_KEY) === '1';
  } catch {
    return false; // storage can be blocked; the introduction then simply shows again
  }
}

function Explorer({ graph }: { graph: Graph }) {
  const { scene } = graph;
  const controller = useMemo(() => new MapController(graph, `${BASE}portraits/`), [graph]);
  const search = useMemo(() => buildSearch(graph), [graph]);
  const groups = useMemo(() => buildGroups(graph), [graph]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const narrow = useMediaQuery(NARROW);

  // Where the address points when the page opens. Later changes arrive through `hashchange`.
  const [opening] = useState(() => parseRoute(graph, groups, window.location.hash));
  const [page, setPage] = useState<'map' | 'index'>(opening.page);
  /** Which list the index shows: a group id, 'all', or null for its table of contents. */
  const [indexList, setIndexList] = useState<string | null>(opening.page === 'index' ? opening.list : null);
  /** The index is built the first time it is opened, then kept, so it is found again as it was left. */
  const [indexOpened, setIndexOpened] = useState(opening.page === 'index');
  const [selection, setSelection] = useState<Selection>(opening.page === 'map' ? opening.selection : null);
  const [mode, setMode] = useState<TraceMode>('direct');
  const [hidden, setHidden] = useState<ReadonlySet<LinkType>>(() => new Set());
  const [keyOpen, setKeyOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [intro, setIntro] = useState(() => opening.page === 'map' && !opening.selection && !introSeen());
  const fitTraceNext = useRef(opening.page === 'map' && opening.selection?.type === 'group');

  const group = selection?.type === 'group' ? (groups.byId.get(selection.id) ?? null) : null;
  const trace = useMemo(
    () => (group ? buildGroupTrace(graph, group.nodes, hidden) : buildTrace(graph, selection, mode, hidden)),
    [graph, group, selection, mode, hidden],
  );
  const firstYear = useMemo(() => Math.min(...scene.nodes.map((n) => n.year)), [scene]);

  const insetsFor = useCallback(
    (open: boolean) =>
      !open ? { right: 0, bottom: 0 } : narrow ? { right: 0, bottom: Math.round(window.innerHeight * 0.46) } : { right: 396, bottom: 0 },
    [narrow],
  );

  const dismissIntro = useCallback(() => {
    setIntro(false);
    try {
      window.localStorage.setItem(INTRO_KEY, '1');
    } catch {
      // nothing to remember it in
    }
  }, []);

  /**
   * Show the map with a card, a link or a category selected (or nothing). `fly` moves the camera to
   * it; a click on the map itself does not need that.
   */
  const select = useCallback(
    (next: Selection, fly: boolean, nextMode: TraceMode = 'direct') => {
      setPage('map');
      setSelection(next);
      setMode(nextMode);
      controller.setInsets(insetsFor(next !== null));
      if (next) dismissIntro();
      if (nextMode !== 'direct' || (fly && next?.type === 'group')) fitTraceNext.current = true;
      else if (fly && next?.type === 'node') controller.flyToNode(graph.index.get(next.id) ?? -1);
      else if (fly && next?.type === 'edge') controller.flyToEdge(next.index);
    },
    [controller, graph, insetsFor, dismissIntro],
  );

  // The canvas: attach once, starting on whatever the address names.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const initial = opening.page === 'map' ? opening.selection : null;
    controller.setInsets(insetsFor(initial !== null));
    controller.startAt(initial);
    return controller.attach(el);
    // insetsFor is left out on purpose: it only matters for the first frame, and re-attaching the canvas
    // when the screen crosses the narrow breakpoint would reset the view.
  }, [controller, opening]);

  useEffect(() => {
    controller.onPick = (picked) => select(picked, false);
  }, [controller, select]);

  useEffect(() => {
    controller.setInsets(insetsFor(selection !== null));
  }, [controller, insetsFor, selection]);

  useEffect(() => {
    controller.setHighlight(trace, hidden);
    if (fitTraceNext.current) {
      fitTraceNext.current = false;
      controller.fitTrace();
    }
  }, [controller, trace, hidden]);

  // Address and tab title follow what is shown, so any view can be shared.
  useEffect(() => {
    const hash = routeToHash(graph, page === 'index' ? { page, list: indexList } : { page, selection });
    if (hash !== window.location.hash) {
      window.history.replaceState(null, '', hash || window.location.pathname + window.location.search);
    }
    let name: string | null | undefined;
    if (page === 'index') {
      const listName = indexList === ALL ? 'All cards' : indexList ? groups.byId.get(indexList)?.label : null;
      name = listName ? `${listName} · Index` : 'Index';
    } else if (selection?.type === 'node') {
      name = scene.nodes[graph.index.get(selection.id) ?? -1]?.short;
    } else if (selection?.type === 'edge') {
      name = `${scene.nodes[graph.ea[selection.index]].short} → ${scene.nodes[graph.eb[selection.index]].short}`;
    } else if (selection?.type === 'group') {
      name = group?.label;
    }
    document.title = name ? `${name} · ${SITE}` : SITE;
  }, [graph, scene, groups, page, indexList, selection, group]);

  // Links inside the site are plain addresses (#…): following one, or going back, lands here.
  useEffect(() => {
    const onHash = () => {
      const route = parseRoute(graph, groups, window.location.hash);
      if (route.page === 'index') {
        setPage('index');
        setIndexList(route.list);
        setIndexOpened(true);
        setKeyOpen(false);
      } else {
        select(route.selection, true);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [graph, groups, select]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || aboutOpen || page !== 'map') return;
      if (keyOpen) setKeyOpen(false);
      else if (selection) select(null, false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aboutOpen, keyOpen, page, selection, select]);

  const changeMode = (next: TraceMode) => {
    if (next !== 'direct') fitTraceNext.current = true;
    setMode(next);
  };

  const showSelection = () => {
    if (selection?.type === 'node') controller.flyToNode(graph.index.get(selection.id) ?? -1);
    else if (selection?.type === 'edge') controller.flyToEdge(selection.index);
    else if (selection?.type === 'group') controller.fitTrace();
  };

  const toggleType = (type: LinkType) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (!next.delete(type)) next.add(type);
      return next;
    });

  return (
    <div className="app">
      <header className="bar">
        <button
          type="button"
          className="brand"
          title="Show the whole map"
          onClick={() => {
            select(null, false);
            controller.fit();
          }}
        >
          <span className="brand-name">{SITE}</span>
          <span className="brand-span">{formatYear(firstYear)} → today</span>
        </button>
        <nav className="bar-nav" aria-label="Pages">
          <a className="bar-btn" href={selectionToHash(graph, selection) || '#'} aria-current={page === 'map' ? 'page' : undefined}>
            Map
          </a>
          <a className="bar-btn" href="#/index" aria-current={page === 'index' ? 'page' : undefined}>
            Index
          </a>
        </nav>
        <Search graph={graph} search={search} onChoose={(index) => select({ type: 'node', id: scene.nodes[index].id }, true)} />
        <div className="bar-actions">
          {page === 'map' && (
            <button type="button" className="bar-btn" aria-expanded={keyOpen} onClick={() => setKeyOpen((v) => !v)}>
              Key
            </button>
          )}
          <button type="button" className="bar-btn" onClick={() => setAboutOpen(true)}>
            About
          </button>
        </div>
      </header>

      <main className={`stage${selection ? ' has-panel' : ''}`} hidden={page !== 'map'}>
        <canvas
          ref={canvas}
          className="map"
          tabIndex={0}
          role="application"
          aria-label="Map of the tree of science. Drag to move, scroll or pinch to zoom, arrow keys to move, plus and minus to zoom, zero for the whole map. Hold Alt for a magnifier. Search finds a card by name; the index lists every card."
        />

        {intro && (
          <section className="card intro" aria-label="Introduction">
            <button type="button" className="icon-btn" aria-label="Close introduction" onClick={dismissIntro}>
              ×
            </button>
            <h1>Nothing here was found alone.</h1>
            <p>
              {scene.nodes.length} people, works, discoveries, instruments and events, joined by {scene.edges.length} links.
              Time runs left to right; each row is a field.
            </p>
            <p>Select a card to see what it built on and what it led to. Or light up everything that stands behind:</p>
            <div className="intro-starts">
              {STARTERS.map((id) => {
                const n = scene.nodes[graph.index.get(id) ?? -1];
                return (
                  n && (
                    <button key={id} type="button" className="btn" onClick={() => select({ type: 'node', id }, true, 'roots')}>
                      {n.short}
                    </button>
                  )
                );
              })}
            </div>
            <p className="intro-more">
              Prefer a list? <a href="#/index">Browse the index</a> by field, kind or era.
            </p>
          </section>
        )}

        {keyOpen && (
          <KeyCard
            graph={graph}
            hidden={hidden}
            onToggle={toggleType}
            onShowAll={() => setHidden(new Set())}
            onClose={() => setKeyOpen(false)}
          />
        )}

        {selection && (
          <Panel
            key={selection.type === 'edge' ? `edge-${selection.index}` : `${selection.type}-${selection.id}`}
            graph={graph}
            selection={selection}
            group={group}
            mode={mode}
            trace={trace}
            portraitBase={`${BASE}portraits/`}
            onMode={changeMode}
            onSelect={(next) => select(next, true)}
            onShow={showSelection}
            onClose={() => select(null, false)}
          />
        )}

        <ZoomBar controller={controller} />
        {!narrow && <Minimap controller={controller} graph={graph} trace={trace} />}
        <Tooltip controller={controller} />
      </main>

      {indexOpened && (
        <IndexPage graph={graph} groups={groups} list={indexList} hidden={page !== 'index'} portraitBase={`${BASE}portraits/`} />
      )}

      {aboutOpen && <About graph={graph} dataBase={`${BASE}data/`} onClose={() => setAboutOpen(false)} />}
    </div>
  );
}
