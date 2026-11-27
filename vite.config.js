import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// base 使用相對路徑，可直接部署於 GitHub Pages 的子路徑（https://帳號.github.io/儲存庫名稱/）
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
      },
    },
  },
});
