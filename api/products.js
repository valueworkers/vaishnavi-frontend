import { handleProductsRequest } from '../server/productsApi.js'

function withPathRewrite(req) {
  const rawPath = req.query?.__path
  if (!rawPath) return req
  const suffix = Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath)
  const u = new URL(req.url || '/api/products', 'http://localhost')
  u.searchParams.delete('__path')
  const qs = u.searchParams.toString()
  req.url = `/api/products/${suffix}${qs ? `?${qs}` : ''}`
  return req
}

export default async function handler(req, res) {
  return handleProductsRequest(withPathRewrite(req), res)
}
