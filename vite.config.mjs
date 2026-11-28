import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  optimizeDeps: { include: ['web-ifc'] },
  server: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: {
        manualChunks: {
          physics: ['@dimforge/rapier3d-compat'],
          navigation: ['recast-navigation', 'recast-navigation/generators'],
          renderer: ['three'],
        },
      },
    },
  },
});
