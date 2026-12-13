import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true, // must match the redirect URI registered in Entra ID
  },
  build: {
    sourcemap: false,
  },
});
