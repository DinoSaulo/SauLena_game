import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // The shared package only ships TypeScript sources, so it is bundled in.
  noExternal: ['@saulena/shared'],
  // node:sqlite only exists with the 'node:' prefix, which tsup strips by default.
  removeNodeProtocol: false,
});
