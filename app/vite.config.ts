import { defineConfig } from 'vite';

export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      // Windows: Vite darf den Rust-Build-Ordner nicht watchen (EBUSY-Locks).
      ignored: ['**/src-tauri/**'],
    },
  },
});
