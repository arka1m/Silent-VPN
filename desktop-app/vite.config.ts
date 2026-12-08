import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: './',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@web': path.resolve(__dirname, '../frontend/src'),
      },
    },
    build: {
      outDir: 'dist-renderer',
      emptyOutDir: true,
    },
    define: {
      __SILENT_DEFAULT_API__: JSON.stringify(
        env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/v1'
      ),
    },
    server: {
      host: '127.0.0.1',
      port: 5175,
      fs: {
        allow: ['..'],
      },
    },
  };
});
