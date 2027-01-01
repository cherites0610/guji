import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  // Windows 的 WebView2 會自動更新，以較新的 Chromium 為準
  build: { target: 'chrome120' },
  test: { environment: 'happy-dom', include: ['src/**/*.test.{ts,tsx}'] },
})
