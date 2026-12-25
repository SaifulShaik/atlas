import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ isSsrBuild }) =>
  isSsrBuild
    ? {
        // The server, bundled to plain JavaScript so it also runs from node_modules.
        publicDir: false,
        build: { outDir: 'dist/server', emptyOutDir: true, target: 'node22', minify: false },
        ssr: { external: ['vite'] },
      }
    : {
        plugins: [react()],
        // Test runs that happen at the same time each get their own cache.
        cacheDir: process.env.ATLAS_CACHE ?? 'node_modules/.vite',
        build: { outDir: 'dist/client', emptyOutDir: true, target: 'es2023', chunkSizeWarningLimit: 700 },
        css: { modules: { localsConvention: 'camelCaseOnly' } },
      },
);
