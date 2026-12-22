import { defineConfig } from 'vite';

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  base: './',
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: {
    outDir: '../dist', emptyOutDir: true,
    rolldownOptions: {
      input: { game: new URL('index.html', import.meta.url).pathname, reference: new URL('art-review.html', import.meta.url).pathname },
      output: { codeSplitting: { groups: [{ name: 'phaser', test: /node_modules\/phaser/ }] } },
    },
  },
});
