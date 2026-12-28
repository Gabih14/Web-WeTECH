import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Config Node: no publica tipos o variables privadas del servidor.
declare const process: { env: { VITE_API_URL?: string } };

export default defineConfig(({ mode, command }) => {
  const local = mode === 'wg-local';
  if (local && (command !== 'serve' || process.env.VITE_API_URL !== 'http://127.0.0.1:3000')) {
    throw new Error('wg-local requiere el iniciador local y NestJS en 127.0.0.1:3000');
  }
  return {
    // En local solo recibe variables publicas del iniciador, sin archivos .env.
    ...(local ? {
      envDir: false,
      server: {
        host: '127.0.0.1', port: 5173, strictPort: true,
        headers: {
          'Content-Security-Policy': "connect-src 'self' http://127.0.0.1:3000 ws://127.0.0.1:5173 https://*.clerk.accounts.dev https://*.clerk.com; form-action 'self'",
        },
      },
    } : {}),
    // Clerk reads import.meta.env: never publish the full VITE_ namespace.
    envPrefix: [
      'VITE_API_URL', 'VITE_SITE_URL', 'VITE_CLERK_PUBLISHABLE_KEY',
      'VITE_GOOGLE_MAPS_API_KEY', 'VITE_GOOGLE_MAPS_MAP_ID',
      'VITE_EMAILJS_SERVICE_ID', 'VITE_EMAILJS_ERROR_TEMPLATE_ID',
      'VITE_EMAILJS_TEMPLATE_ID', 'VITE_EMAILJS_PUBLIC_KEY',
      'VITE_FEATURABLE_WIDGET_ID', 'VITE_CHECKOUT_PASSWORD_ENABLED',
      'VITE_CHECKOUT_ACCESS_PASSWORD',
    ],
    plugins: [react()],
    optimizeDeps: { exclude: ['lucide-react'] },
  };
});
