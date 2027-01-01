import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import masterCSS from '@master/css-vite'

export default defineConfig({
  plugins: [react(), masterCSS()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
})
