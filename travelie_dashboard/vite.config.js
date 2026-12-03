import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'

// https://vite.dev/config/
const backend = { target: process.env.BACKEND_URL || 'http://localhost:3000', changeOrigin: true, secure: false }
const proxy = { '/api': backend, '/uploads': backend }

export default defineConfig(({ command }) => ({
  plugins: [react()],
  // Ban build duoc backend phuc vu o /admin (backend/config/staticSite.js); luc dev van o /
  base: command === 'build' ? '/admin/' : '/',
  // Dashboard goi API bang duong dan tuong doi (/api, /uploads); Vite chuyen tiep
  // toi backend tren chinh may chay dashboard -> mo tu may khac van chay.
  server: { host: true, proxy },
  preview: { host: true, proxy }
}))
