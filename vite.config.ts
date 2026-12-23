import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// relative base: works at https://<user>.github.io/<any-repo>/ without configuration
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 },
})
