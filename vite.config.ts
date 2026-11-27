import { defineConfig } from 'vite';

// GitHub Pages serves the site from /lost-signals/; local dev serves from /.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/lost-signals/' : '/',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  server: { port: 5317, strictPort: true },
}));
