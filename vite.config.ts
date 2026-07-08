import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works at any GitHub Pages path (user.github.io/threesup/)
  base: './',
  server: {
    port: 5173,
    strictPort: true,
  },
});
