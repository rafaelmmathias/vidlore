import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Se VITE_API_BASE_URL não estiver setado, o cliente usa fetch relativo
  // e o proxy abaixo redireciona pra API local em dev.
  const apiTarget = env['VITE_API_BASE_URL'] || 'http://localhost:3001';

  return {
    plugins: [react(), tailwind()],
    server: {
      host: true,
      port: 5173,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: true,
    },
  };
});
