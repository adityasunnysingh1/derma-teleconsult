import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { include: ['@derma/contracts'] },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/health': { target: 'http://localhost:3000', changeOrigin: true },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules') && !id.includes('@derma')) return 'vendor';
          return undefined;
        },
      },
    },    commonjsOptions: {
      include: [/node_modules/, /packages\/contracts/],
      transformMixedEsModules: true,
    },
  },
});
