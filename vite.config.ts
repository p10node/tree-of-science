import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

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
    plugins: [react()],
    server: { port: port('DEV_PORT'), strictPort: true },
    preview: { port: port('PREVIEW_PORT'), strictPort: true },
  };
});
