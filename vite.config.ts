import { defineConfig } from 'vite';

// Relative base: the built site works at any path, including a GitHub Pages
// project URL (https://<user>.github.io/<repo>/), a renamed repo or a custom
// domain. All runtime data requests are relative too (data/...).
export default defineConfig({
  base: './',
});
