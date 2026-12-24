import {
  createCategory,
  createProduct,
  deleteProduct,
  getProduct,
  listCategories,
  queryProducts,
  updateInventory,
  updateProduct,
  uploadMedia,
} from './wixCatalog.js'

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch (err) {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400, cause: err }))
      }
    })
    req.on('error', reject)
  })
}

function parsePath(url) {
  const u = new URL(url, 'http://localhost')
  const parts = u.pathname.replace(/^\/api\/products\/?/, '').split('/').filter(Boolean)
  return { parts, searchParams: u.searchParams }
}

function friendlyError(err) {
  const status = err?.status || 500
  if (err?.code === 'WIX_NOT_CONFIGURED') {
    return {
      status: 503,
      body: {
        error: 'Wix is not configured. Set WIX_API_KEY and WIX_SITE_ID on the server.',
        code: 'WIX_NOT_CONFIGURED',
      },
    }
  }
  return {
    status,
    body: {
      error: err?.message || 'Request failed',
      code: err?.code || 'WIX_ERROR',
    },
  }
}

export async function handleProductsRequest(req, res) {
  try {
    const method = String(req.method || 'GET').toUpperCase()
    const { parts, searchParams } = parsePath(req.url || '/')

    // GET /api/products
    if (method === 'GET' && parts.length === 0) {
      const data = await queryProducts({
        cursor: searchParams.get('cursor') || '',
        limit: searchParams.get('limit') || 50,
        q: searchParams.get('q') || '',
        categoryId: searchParams.get('categoryId') || '',
      })
      return sendJson(res, 200, data)
    }

    // GET /api/products/categories
    if (method === 'GET' && parts[0] === 'categories' && parts.length === 1) {
      const data = await listCategories()
      return sendJson(res, 200, data)
    }

    // POST /api/products/categories
    if (method === 'POST' && parts[0] === 'categories' && parts.length === 1) {
      const body = await readBody(req)
      const data = await createCategory(body)
      return sendJson(res, 201, { category: data })
    }

    // POST /api/products/media
    if (method === 'POST' && parts[0] === 'media' && parts.length === 1) {
      const body = await readBody(req)
      const data = await uploadMedia(body)
      return sendJson(res, 200, data)
    }

    // POST /api/products
    if (method === 'POST' && parts.length === 0) {
      const body = await readBody(req)
      const data = await createProduct(body)
      return sendJson(res, 201, { product: data })
    }

    // GET /api/products/:id
    if (method === 'GET' && parts.length === 1) {
      const data = await getProduct(parts[0])
      return sendJson(res, 200, { product: data })
    }

    // PATCH /api/products/:id
    if (method === 'PATCH' && parts.length === 1) {
      const body = await readBody(req)
      const data = await updateProduct(parts[0], body)
      return sendJson(res, 200, { product: data })
    }

    // DELETE /api/products/:id
    if (method === 'DELETE' && parts.length === 1) {
      const data = await deleteProduct(parts[0])
      return sendJson(res, 200, data)
    }

    // POST /api/products/:id/inventory
    if (method === 'POST' && parts.length === 2 && parts[1] === 'inventory') {
      const body = await readBody(req)
      const data = await updateInventory(parts[0], body?.inventoryItems || body)
      return sendJson(res, 200, data)
    }

    return sendJson(res, 404, { error: 'Not found' })
  } catch (err) {
    const { status, body } = friendlyError(err)
    return sendJson(res, status, body)
  }
}

export default handleProductsRequest
