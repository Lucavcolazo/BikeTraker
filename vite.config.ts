import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // rutas relativas: funciona en localhost y en GitHub Pages (usuario.github.io/BikeTraker/)
  base: './',
  plugins: [react(), tailwindcss()],
  server: { port: 5178, strictPort: true },
  preview: { port: 5178, strictPort: true },
})
