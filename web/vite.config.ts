import { defineConfig, type Plugin } from 'vite';

// Both pages load the same game. Only the initial splash and sharing card differ.
function classicHtml(html: string) {
  return html
    .replace('<html ', '<html class="classic-loading" ')
    .replaceAll(/content="([^"]*)"\s+data-classic="([^"]*)"/g, 'content="$2" data-default="$1"');
}

const classicEntry: Plugin = {
  name: 'classic-entry',
  enforce: 'post',
  transformIndexHtml(html, { originalUrl }) {
    // Vite serves index.html for this path in development.
    if (originalUrl?.split('?')[0] === '/classic.html') return classicHtml(html);
  },
  generateBundle(_, bundle) {
    const index = bundle['index.html'];
    if (index?.type !== 'asset') this.error('Missing built index.html');
    this.emitFile({ type: 'asset', fileName: 'classic.html', source: classicHtml(String(index.source)) });
  },
};

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  base: './',
  plugins: [classicEntry],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: {
    outDir: '../dist', emptyOutDir: true,
    rolldownOptions: {
      input: { game: new URL('index.html', import.meta.url).pathname, reference: new URL('art-review.html', import.meta.url).pathname },
      output: { codeSplitting: { groups: [{ name: 'phaser', test: /node_modules\/phaser/ }] } },
    },
  },
});
