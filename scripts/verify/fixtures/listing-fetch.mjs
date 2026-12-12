export function installListingApi(market, categories) {
  const state = (window.fixture = {
    ai: [],
    uploads: [],
    items: [],
    reads: [],
    registration: [],
    failImage: 2,
    mode: 'normal',
  })
  const error = (status, code, headers) =>
    Response.json({ error: { code, message: 'private diagnostic' } }, { status, headers })
  const id = crypto.randomUUID()
  const now = () => new Date().toISOString()
  let item
  window.fetch = async (target, options) => {
    const path = new URL(target).pathname
    const auth = options.headers.has('Authorization')
    const data = typeof options.body === 'string' ? JSON.parse(options.body) : null
    if (path === '/api/me' && state.registrationMode) return error(403, state.registrationMode)
    if (path === '/api/users') {
      state.registration.push(data)
      if (state.registration.length === 1) return error(503, 'service_unavailable')
      state.registrationMode = null
      return error(409, 'user_already_exists')
    }
    if (path === '/api/categories') return Response.json({ items: categories })
    if (path === '/api/ai/description') {
      state.ai.push({ data, auth })
      await new Promise((r) => setTimeout(r, 300))
      if (state.mode === 'limit') return error(429, 'rate_limit_exceeded', { 'Retry-After': '1' })
      if (state.mode === 'offline') throw new TypeError('private diagnostic')
      return Response.json({ description: '候補 <b>文字</b>' })
    }
    if (path === '/api/images') {
      const file = options.body.get('file')
      const imageId = crypto.randomUUID()
      state.uploads.push({ name: file.name, id: imageId, auth, multipart: !options.headers.has('Content-Type') })
      if (state.mode === 'uploadSlow') await new Promise((r) => setTimeout(r, 550))
      if (state.uploads.length === state.failImage) return error(503, 'storage_unavailable')
      return Response.json({
        id: imageId,
        content_type: file.type,
        size_bytes: file.size,
        created_at: new Date(Date.now() - 60000).toISOString(),
        expires_at: new Date(Date.now() + (state.mode === 'expired' ? -5000 : 60000)).toISOString(),
      })
    }
    if (path === '/api/items' && options.method === 'POST') {
      state.items.push(data)
      if (state.mode === 'createSlow') await new Promise((r) => setTimeout(r, 550))
      if (state.mode === 'invalid') return error(400, 'invalid_image')
      const seller = await (
        await market(new URL('/api/me', target), { ...options, method: 'GET', body: undefined })
      ).json()
      item = {
        ...data,
        id,
        seller,
        category: categories[0],
        created_at: now(),
        updated_at: now(),
        status: 'listed',
        images: data.image_ids.map((_, sort_order) => ({
          id: crypto.randomUUID(),
          url:
            'data:image/svg+xml,' +
            encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'),
          sort_order,
        })),
      }
      return Response.json(item, { status: 201, headers: { Location: 'https://outside.invalid' } })
    }
    if (item && path === '/api/items/' + id) {
      if (options.method === 'DELETE') {
        item.status = 'withdrawn'
        return new Response(null, { status: 204 })
      }
      if (options.method === 'PATCH') {
        state.items.push(data)
        Object.assign(item, data, { updated_at: now() })
      }
      if (options.method === 'GET') {
        state.reads.push(auth)
        if (state.broken) item.images.forEach((i) => (i.url = 'data:image/png,broken'))
      }
      if (!auth && item.status === 'withdrawn') return error(404, 'not_found')
      return Response.json(item)
    }
    return market(target, options)
  }
}
