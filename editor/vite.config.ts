import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: fileURLToPath(new URL('../client/public', import.meta.url)),
  resolve: {
    alias: {
      '@client-world': fileURLToPath(new URL('../client/src/world', import.meta.url)),
    },
  },
  server: {
    port: 5174,
    host: true,
    fs: {
      allow: ['..'],
    },
  },
});
