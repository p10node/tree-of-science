import { useEffect, useMemo, useRef, useState } from 'react';
import { formatYear, type Graph } from '../lib/graph';
import { KindGlyph } from './Glyphs';

interface Props {
  graph: Graph;
  search: (query: string, limit?: number) => number[];
  onChoose: (nodeIndex: number) => void;
}

export function Search({ graph, search, onChoose }: Props) {
  const { scene } = graph;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => search(query), [query, search]);
  const showing = open && query.trim().length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const choose = (index: number) => {
    onChoose(index);
    setQuery('');
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className="search" role="search">
      <input
        ref={input}
        type="text"
        inputMode="search"
        role="combobox"
        aria-label="Search people, discoveries, events"
        aria-expanded={showing}
        aria-controls="search-results"
        aria-autocomplete="list"
        aria-activedescendant={showing && results.length ? `search-option-${active}` : undefined}
        placeholder="Search people, discoveries, events"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && results.length) {
            e.preventDefault();
            setOpen(true);
            setActive((a) => (a + 1) % results.length);
          } else if (e.key === 'ArrowUp' && results.length) {
            e.preventDefault();
            setActive((a) => (a - 1 + results.length) % results.length);
          } else if (e.key === 'Enter' && showing && results[active] !== undefined) {
            e.preventDefault();
            choose(results[active]);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            if (query) setQuery('');
            else input.current?.blur();
          }
        }}
      />
      <kbd aria-hidden="true">/</kbd>
      {showing && (
        <ul className="search-results" id="search-results" role="listbox" aria-label="Matching cards">
          {results.length === 0 && (
            <li className="search-empty" role="presentation">
              No card matches “{query.trim()}”. Try a surname, a year or a field.
            </li>
          )}
          {results.map((index, i) => {
            const n = scene.nodes[index];
            return (
              <li
                key={n.id}
                id={`search-option-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault() /* keep the focus in the field until the click lands */}
                onClick={() => choose(index)}
              >
                <KindGlyph kind={n.kind} />
                <span className="search-name">{n.title}</span>
                <span className="search-meta">
                  {scene.meta.kinds[n.kind]} · {n.life ?? formatYear(n.year)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
