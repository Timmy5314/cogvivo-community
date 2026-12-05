import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';

// The playground imports the games straight from ../src, so a change to a game shows up immediately.
export default defineConfig({
	root: fileURLToPath(new URL('.', import.meta.url)),
	// relative paths, so the build also works in a sub folder (GitHub Pages)
	base: './',
	plugins: [svelte()],
	server: { fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] } },
	build: { outDir: fileURLToPath(new URL('../dist', import.meta.url)), emptyOutDir: true }
});
