import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { About } from './components/About';
import { KeyCard } from './components/KeyCard';
import { Minimap, Tooltip, ZoomBar } from './components/MapWidgets';
import { Panel } from './components/Panel';
import { Search } from './components/Search';
import { installFonts } from './fonts';
import { buildGraph, buildTrace, formatYear, hashToSelection, selectionToHash, type Graph } from './lib/graph';
import { buildSearch } from './lib/search';
import { MapController } from './map/controller';
import type { LinkType, Scene, Selection, TraceMode } from './types';

const BASE = import.meta.env.BASE_URL;
const NARROW = '(max-width: 760px)';
/** Cards whose whole ancestry the introduction offers to light up. */
const STARTERS = ['gr1915', 'double_helix', 'llm'];
const INTRO_KEY = 'tree-of-science:intro-seen';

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
      <p className="splash-name">The Tree of Science</p>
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const narrow = useMediaQuery(NARROW);

  const [selection, setSelection] = useState<Selection>(() => hashToSelection(graph, window.location.hash));
  const [mode, setMode] = useState<TraceMode>('direct');
  const [hidden, setHidden] = useState<ReadonlySet<LinkType>>(() => new Set());
  const [keyOpen, setKeyOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [intro, setIntro] = useState(() => !selection && !introSeen());
  const fitTraceNext = useRef(false);

  const trace = useMemo(() => buildTrace(graph, selection, mode, hidden), [graph, selection, mode, hidden]);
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

  /** Select a card or a link. `fly` moves the camera to it; a click on the map itself does not need that. */
  const select = useCallback(
    (next: Selection, fly: boolean, nextMode: TraceMode = 'direct') => {
      setSelection(next);
      setMode(nextMode);
      controller.setInsets(insetsFor(next !== null));
      if (next) dismissIntro();
      if (nextMode !== 'direct') fitTraceNext.current = true;
      else if (fly && next?.type === 'node') controller.flyToNode(graph.index.get(next.id) ?? -1);
      else if (fly && next?.type === 'edge') controller.flyToEdge(next.index);
    },
    [controller, graph, insetsFor, dismissIntro],
  );

  // The canvas: attach once, starting on whatever the address names.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const initial = hashToSelection(graph, window.location.hash);
    controller.setInsets(insetsFor(initial !== null));
    controller.startAt(initial);
    return controller.attach(el);
    // insetsFor is left out on purpose: it only matters for the first frame, and re-attaching the canvas
    // when the screen crosses the narrow breakpoint would reset the view.
  }, [controller, graph]);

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

  // Address and tab title follow the selection, so a card or a link can be shared.
  useEffect(() => {
    const hash = selectionToHash(graph, selection);
    if (hash !== window.location.hash) {
      window.history.replaceState(null, '', hash || window.location.pathname + window.location.search);
    }
    const name =
      selection?.type === 'node'
        ? scene.nodes[graph.index.get(selection.id) ?? -1]?.short
        : selection?.type === 'edge'
          ? `${scene.nodes[graph.ea[selection.index]].short} → ${scene.nodes[graph.eb[selection.index]].short}`
          : null;
    document.title = name ? `${name} · The Tree of Science` : 'The Tree of Science';
  }, [graph, scene, selection]);

  useEffect(() => {
    const onHash = () => select(hashToSelection(graph, window.location.hash), true);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [graph, select]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || aboutOpen) return;
      if (keyOpen) setKeyOpen(false);
      else if (selection) select(null, false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aboutOpen, keyOpen, selection, select]);

  const changeMode = (next: TraceMode) => {
    if (next !== 'direct') fitTraceNext.current = true;
    setMode(next);
  };

  const showSelection = () => {
    if (selection?.type === 'node') controller.flyToNode(graph.index.get(selection.id) ?? -1);
    else if (selection?.type === 'edge') controller.flyToEdge(selection.index);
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
          <span className="brand-name">The Tree of Science</span>
          <span className="brand-span">{formatYear(firstYear)} → today</span>
        </button>
        <Search graph={graph} search={search} onChoose={(index) => select({ type: 'node', id: scene.nodes[index].id }, true)} />
        <nav className="bar-actions" aria-label="Help">
          <button type="button" className="bar-btn" aria-expanded={keyOpen} onClick={() => setKeyOpen((v) => !v)}>
            Key
          </button>
          <button type="button" className="bar-btn" onClick={() => setAboutOpen(true)}>
            About
          </button>
        </nav>
      </header>

      <main className={`stage${selection ? ' has-panel' : ''}`}>
        <canvas
          ref={canvas}
          className="map"
          tabIndex={0}
          role="application"
          aria-label="Map of the tree of science. Drag to move, scroll or pinch to zoom, arrow keys to move, plus and minus to zoom, zero for the whole map. Search finds a card by name."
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
            key={selection.type === 'node' ? selection.id : `edge-${selection.index}`}
            graph={graph}
            selection={selection}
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

      {aboutOpen && <About graph={graph} dataBase={`${BASE}data/`} onClose={() => setAboutOpen(false)} />}
    </div>
  );
}
