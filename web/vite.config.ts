import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', assetsInlineLimit: 0, rollupOptions: { output: { manualChunks: { viem: ['viem'], react: ['react', 'react-dom'] } } } },
});
