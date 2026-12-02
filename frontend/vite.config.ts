import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// El navegador solo habla con /api; Vite lo reenvía al backend Express.
// El frontend nunca recibe certificados ni llaves de Fabric.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
});
