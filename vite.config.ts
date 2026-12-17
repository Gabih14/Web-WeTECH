import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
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
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
