import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { execFileSync } from 'child_process'

const gitHash = execFileSync('git', ['rev-parse', 'HEAD']).toString().trim().slice(0, 7)

// The browser tests use the preview, and answer every API call themselves. Without this, a
// call that a test forgot would reach a dev server on this computer, through the proxy below.
const previewWithoutApi = {
  name: 'preview-without-api',
  configurePreviewServer(server) {
    server.middlewares.use('/api', (request, response) => {
      response.statusCode = 404
      response.end()
    })
  },
}

export default defineConfig({
  define: {
    __GIT_HASH__: JSON.stringify(gitHash),
  },
  plugins: [react(), previewWithoutApi],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': 'http://localhost:8788',
    },
  },
})
