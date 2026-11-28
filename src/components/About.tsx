import { useEffect, useRef, useState } from 'react';
import type { Graph } from '../lib/graph';
import { CONTACT_EMAIL, SITE, VERSION } from '../site';
import type { Credit } from '../types';

type Credits = { status: 'loading' } | { status: 'error' } | { status: 'ready'; rows: Credit[] };

export function About({ graph, dataBase, onClose }: { graph: Graph; dataBase: string; onClose: () => void }) {
  const { scene } = graph;
  const dialog = useRef<HTMLDialogElement>(null);
  const [credits, setCredits] = useState<Credits>({ status: 'loading' });

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  useEffect(() => {
    let live = true;
    fetch(`${dataBase}credits.json`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<Credit[]>;
      })
      .then((rows) => live && setCredits({ status: 'ready', rows }))
      .catch(() => live && setCredits({ status: 'error' }));
    return () => {
      live = false;
    };
  }, [dataBase]);

  const people = scene.nodes.filter((n) => n.kind === 'P').length;
  const disputed = scene.edges.filter((e) => e.unsure).length;

  return (
    <dialog
      ref={dialog}
      className="about"
      aria-labelledby="about-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close(); // a click on the backdrop
      }}
    >
      <header className="card-head">
        <h2 id="about-title">About this map</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={() => dialog.current?.close()}>
          ×
        </button>
      </header>
      <div className="about-body">
        <p className="about-lead">
          Who found what, building on what, with which tools, in what circumstances, and what it opened up next.
        </p>
        <p>
          The map holds {scene.nodes.length} cards and {scene.edges.length} links, from the first writing around 3200 BC to
          today. Time runs left to right in eight eras that are not to scale: a column covers a thousand years in antiquity
          and a decade in the twentieth century. Each row is a field, split into sub-fields.
        </p>

        <h3>How far to trust it</h3>
        <ul>
          <li>The cards, the dates and the links were compiled with an AI model, then laid out by a script.</li>
          <li>The life dates of the {people} people were checked against Wikidata.</li>
          <li>The dates of works, discoveries and events were not checked one by one. Treat them as a starting point.</li>
          <li>
            {disputed} links are marked “?” because historians still dispute them. Which links are drawn at all is a
            judgement: a map this size leaves most of history out.
          </li>
        </ul>

        <h3>Open source</h3>
        <p>
          The code, the cards and the links are in the open at{' '}
          <a href={SITE.repository} target="_blank" rel="noreferrer">
            {SITE.repository.replace('https://', '')}
          </a>
          . To correct a date or add a link, edit a text file there and open a pull request. Code: MIT licence. Text and
          data: CC BY 4.0. This is version {VERSION}.
        </p>
        <p>
          Every card also has a plain page, for reading without the map or for sharing: <a href="./browse/">browse them</a>.
        </p>

        <h3>Contact</h3>
        <p>
          Found a wrong date, or a link that should be here? Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>

        <h3>Portraits</h3>
        <p>
          Portraits come from Wikimedia Commons, through the English Wikipedia article of each person. Most are in the
          public domain; the rest are used under the licence shown.
        </p>
        {credits.status === 'loading' && <p className="about-quiet">Loading the list of portraits…</p>}
        {credits.status === 'error' && (
          <p className="about-quiet">The list of portraits did not load. Close this window and open it again to retry.</p>
        )}
        {credits.status === 'ready' && (
          <div className="credits">
            <table>
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Licence</th>
                  <th scope="col">Author</th>
                </tr>
              </thead>
              <tbody>
                {credits.rows.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">
                      <a href={`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(c.image)}`} target="_blank" rel="noreferrer">
                        {c.name}
                      </a>
                    </th>
                    <td>{c.license}</td>
                    <td>{c.artist}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3>Typefaces</h3>
        <p>
          IBM Plex Sans Condensed and IBM Plex Mono (IBM), STIX Two Text (STI Pub Companies), all under the SIL Open Font
          License.
        </p>
      </div>
    </dialog>
  );
}
