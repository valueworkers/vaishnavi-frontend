import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function productsApiPlugin() {
  return {
    name: 'vaishnavi-products-api',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '')
      if (env.WIX_API_KEY) process.env.WIX_API_KEY = env.WIX_API_KEY
      if (env.WIX_SITE_ID) process.env.WIX_SITE_ID = env.WIX_SITE_ID

      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/products')) return next()
        try {
          const { handleProductsRequest } = await import('./server/productsApi.js')
          await handleProductsRequest(req, res)
        } catch (err) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: err?.message || 'Products API failed' }))
        }
      })
    },
    configurePreviewServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '')
      if (env.WIX_API_KEY) process.env.WIX_API_KEY = env.WIX_API_KEY
      if (env.WIX_SITE_ID) process.env.WIX_SITE_ID = env.WIX_SITE_ID

      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/products')) return next()
        try {
          const { handleProductsRequest } = await import('./server/productsApi.js')
          await handleProductsRequest(req, res)
        } catch (err) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: err?.message || 'Products API failed' }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), productsApiPlugin()],
})
