import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The same policy serve.py sends with the current app, so tests catch anything it would block
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; "
  + "img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' http: https: blob: data:; "
  + "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 5199, strictPort: true, headers: { 'Content-Security-Policy': CSP } },
  // Fonts stay separate files: the app's security policy doesn't allow fonts embedded as data: links
  build: { assetsInlineLimit: 0 },
});
