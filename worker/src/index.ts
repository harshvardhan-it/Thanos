export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  BACKEND_URL: string
}

const ALLOWED_REQUEST_HEADERS =
  'Authorization, Content-Type, X-Thanos-User-Id, Accept, Origin'

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    // API: proxy to the FastAPI backend on Render. Same-origin from the
    // browser, so the backend's CORS allowlist never applies.
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('Origin')

      if (request.method === 'OPTIONS') {
        const headers = new Headers({
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': ALLOWED_REQUEST_HEADERS,
          'Access-Control-Max-Age': '600',
        })
        if (origin) {
          headers.set('Access-Control-Allow-Origin', origin)
          headers.set('Vary', 'Origin')
        }
        return new Response(null, { status: 204, headers })
      }

      const target = `${env.BACKEND_URL}${url.pathname}${url.search}`
      const headers = new Headers()
      request.headers.forEach((value, key) => {
        const lower = key.toLowerCase()
        if (
          lower === 'host' ||
          lower === 'content-length' ||
          lower === 'connection' ||
          lower === 'accept-encoding'
        ) {
          return
        }
        headers.set(key, value)
      })
      // Ask the backend for an uncompressed body; the Worker passes bytes
      // through without re-encoding.
      headers.set('accept-encoding', 'identity')

      const init: RequestInit & { duplex?: 'half' } = {
        method: request.method,
        headers,
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = request.body
        init.duplex = 'half'
      }

      const upstream = await fetch(target, init)

      // Drop the backend's CORS headers (they describe the Render origin,
      // not the Worker's origin) and the hop-by-hop length header.
      const responseHeaders = new Headers()
      upstream.headers.forEach((value, key) => {
        const lower = key.toLowerCase()
        if (
          lower.startsWith('access-control-') ||
          lower === 'content-length' ||
          lower === 'connection'
        ) {
          return
        }
        responseHeaders.set(key, value)
      })
      if (origin) {
        responseHeaders.set('Access-Control-Allow-Origin', origin)
        responseHeaders.set('Vary', 'Origin')
      }

      return new Response(upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      })
    }

    // Static assets, with an SPA fallback for client-side routes.
    if (request.method === 'GET' || request.method === 'HEAD') {
      const asset = await env.ASSETS.fetch(request)
      if (asset.status !== 404) return asset

      const index = await env.ASSETS.fetch(new Request(new URL('/', url), request))
      return new Response(index.body, {
        status: 200,
        headers: index.headers,
      })
    }

    return env.ASSETS.fetch(request)
  },
}