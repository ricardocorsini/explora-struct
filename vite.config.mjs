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
        // Não deixa o preload do visualizador arrastar helpers para os chunks da partida.
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          const path = id.replaceAll('\\', '/');
          if (path.includes('/node_modules/@dimforge/rapier3d-compat/')) return 'physics';
          if (/\/node_modules\/(?:recast-navigation|@recast-navigation)\//.test(path)) return 'navigation';
          if (path.includes('/node_modules/three/')) return 'renderer';
        },
      },
    },
  },
});
