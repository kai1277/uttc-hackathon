// UI・データ回帰検証用。実際の fetch には委譲しない。
export function marketplaceFetch(request, current) {
  return async (target, options) => {
    const url = new URL(target)
    const query = Object.fromEntries(url.searchParams)
    const actorUid = current()
    try {
      const value = await request(url.pathname, {
        actorUid,
        query,
        method: options.method,
        body: options.body ? JSON.parse(options.body) : undefined,
        signal: options.signal,
      })
      return Response.json(value)
    } catch (e) {
      if (!e.status) throw e
      return Response.json(e.body, { status: e.status })
    }
  }
}
