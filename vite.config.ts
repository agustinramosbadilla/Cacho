import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  root: 'src/cliente',
  plugins: [preact()],
  build: { outDir: '../../dist', emptyOutDir: true },
});
