import preact from '@astrojs/preact';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

// Unset for local work (served at "/"); the deploy workflow sets both.
const { SITE_URL, BASE_PATH } = process.env;

export default defineConfig({
  output: 'static',
  site: SITE_URL || undefined,
  base: BASE_PATH || '/',
  integrations: [preact()],
  vite: { plugins: [tailwindcss()] },
});
