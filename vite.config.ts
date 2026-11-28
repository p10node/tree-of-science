import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import pkg from './package.json' with { type: 'json' };
import site from './site.json' with { type: 'json' };

/** Fills the {{…}} placeholders of index.html: the site's address and name, and the size of the map. */
function siteMeta(): Plugin {
  return {
    name: 'site-meta',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const scene = JSON.parse(readFileSync('public/data/scene.json', 'utf8')) as {
          nodes: { year: number }[];
          edges: unknown[];
        };
        const first = Math.min(...scene.nodes.map((n) => n.year));
        const values: Record<string, string> = {
          SITE_URL: site.origin + site.path,
          SITE_NAME: site.name,
          TAGLINE: site.tagline,
          PUBLISHER: site.publisher,
          REPOSITORY: site.repository,
          CARDS: String(scene.nodes.length),
          LINKS: String(scene.edges.length),
          FIRST_YEAR: first < 0 ? `${-first} BC` : String(first),
        };
        return html.replace(/\{\{([A-Z_]+)\}\}/g, (whole, key: string) => values[key] ?? whole);
      },
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = (name: string): number | undefined => {
    const value = Number(env[name]);
    if (Number.isInteger(value) && value > 0) return value;
    // Ports live in .env only. Building needs none; serving without one would fall back to a default port.
    if (command === 'serve') throw new Error(`${name} is not set in .env`);
    return undefined;
  };
  return {
    base: './', // relative asset paths: the built site works from any folder of any host
    plugins: [react(), siteMeta()],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    // The site lives in a folder of its host (site.json: path). scripts/build-site.ts adds the rest of dist/.
    build: { outDir: `dist${site.path.replace(/\/$/, '')}`, emptyOutDir: true },
    server: { port: port('DEV_PORT'), strictPort: true },
    preview: { port: port('PREVIEW_PORT'), strictPort: true },
  };
});
