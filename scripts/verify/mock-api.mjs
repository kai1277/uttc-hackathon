// 検証用のローカルモック API サーバー（本番のバックエンドには一切接続しない）。
// 応答シナリオは次のどちらかで選ぶ。
//   1. パスの先頭に /s/<scenario> を付ける（例: /s/broken-json/health）
//   2. setScenario(name) で既定シナリオを切り替える（/health 等をそのまま叩く UI 検証用）
import {catalogResponse} from './fixtures/catalog.mjs'
import http from 'node:http'

/** 画面に表示されてはいけない診断文字列の目印 */
export const DIAG_MARKER = 'DIAG-MARKER-7f3a'

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

// 確定したバックエンド契約（BE-01-H）の detail
const CONFIRMED_DETAIL = {
  '/health/db': { ok: 'Database available', ng: 'Database unavailable' },
  '/health/gemini': { ok: 'Gemini configured', ng: 'Gemini not configured' },
}

const scenarios = {
  // detail に診断文字列の目印を含めた 200（本番ビルドで detail を表示しないことの検証用）
  normal: (_req, res) => json(res, 200, { status: 'ok', detail: `internal diagnostic ${DIAG_MARKER}` }),
  // 確定契約どおりの 200: /health/db・/health/gemini は契約の detail、/health は status のみ
  'confirmed-ok': (_req, res, path) => {
    const detail = CONFIRMED_DETAIL[path]?.ok
    json(res, 200, detail ? { status: 'ok', detail } : { status: 'ok' })
  },
  // 確定契約どおりの 503（DB 利用不可・Gemini 未設定）。/health は 200 のまま
  'confirmed-ng': (_req, res, path) => {
    const detail = CONFIRMED_DETAIL[path]?.ng
    if (detail) json(res, 503, { status: 'ng', detail })
    else json(res, 200, { status: 'ok' })
  },
  'no-fields': (_req, res) => json(res, 200, {}),
  'ok-true': (_req, res) => json(res, 200, { ok: true }),
  // バックエンドの契約どおりの失敗（503 + status: "ng"）。detail に診断文字列を含める
  'backend-ng': (_req, res) => json(res, 503, { status: 'ng', detail: `OperationalError ${DIAG_MARKER}` }),
  // 契約上の失敗表示が 2xx で返った場合
  'reported-ng': (_req, res) => json(res, 200, { status: 'ng', detail: `Boom ${DIAG_MARKER}` }),
  'no-content': (_req, res) => {
    res.writeHead(204)
    res.end()
  },
  'empty-json': (_req, res) => json(res, 200, ''),
  'http-error': (_req, res, path) => {
    if (path.endsWith('/db')) {
      res.writeHead(500, { 'Content-Type': 'text/plain' })
      res.end(`Traceback (most recent call last): ${DIAG_MARKER}`)
    } else if (path.endsWith('/gemini')) {
      res.writeHead(503, { 'Content-Type': 'text/html' })
      res.end(`<h1>Service Unavailable ${DIAG_MARKER}</h1>`)
    } else {
      json(res, 404, { detail: `secret internal path /srv/app ${DIAG_MARKER}` })
    }
  },
  'broken-json': (_req, res) => json(res, 200, `{"status": "ok", ${DIAG_MARKER}`),
  'non-json': (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(`<html><body>${DIAG_MARKER}</body></html>`)
  },
  'network-error': (req) => req.socket.destroy(),
  // ヘッダー（?status= のステータス、JSON）とボディの一部を送った後に接続を切る
  'body-fail': (_req, res, _path, url) => {
    res.writeHead(Number(url.searchParams.get('status') ?? '404'), { 'Content-Type': 'application/json' })
    res.write('{"detail": "partial')
    setTimeout(() => res.socket?.destroy(), 50)
  },
  // ヘッダー（?status=）とボディの一部を送った後、応答を完了しない（ボディ読み取り中のキャンセル検証用）
  'body-hang': (_req, res, _path, url) => {
    res.writeHead(Number(url.searchParams.get('status') ?? '404'), { 'Content-Type': 'application/json' })
    res.write('{"detail": "partial')
  },
  // ?ct= の値を Content-Type として {"ok":true} を返す（ct 未指定なら Content-Type ヘッダーなし）
  ctype: (_req, res, _path, url) => {
    const ct = url.searchParams.get('ct')
    res.writeHead(200, ct === null ? {} : { 'Content-Type': ct })
    res.end('{"ok":true}')
  },
  slow: (_req, res) => {
    const timer = setTimeout(() => json(res, 200, { status: 'ok' }), 1500)
    res.on('close', () => clearTimeout(timer))
  },
  // 認証付きリクエストの検証用。受け取った Authorization はレスポンスに含めず、リクエスト記録（requests）で確認する
  'auth-echo': (_req, res) => json(res, 200, { ok: true }),
  // ?to= の URL へ 307 でリダイレクトする
  redirect: (_req, res, _path, url) => {
    res.writeHead(307, { Location: url.searchParams.get('to') ?? '/' })
    res.end()
  },
  // 認証エラー（共通エラー形式は未確定のため、診断文字列入りの JSON を返す）
  'auth-401': (_req, res) => json(res, 401, { detail: `Token expired for uid-secret ${DIAG_MARKER}` }),
  'auth-401-slow': (_req, res) => {
    const timer = setTimeout(() => json(res, 401, { detail: `Token expired ${DIAG_MARKER}` }), 300)
    res.on('close', () => clearTimeout(timer))
  },
  'auth-403': (_req, res) => json(res, 403, { detail: `Forbidden: role check failed ${DIAG_MARKER}` }),
}

export async function startMockApi() {
  let current = 'normal'
  /** 受け付けたリクエストの記録（path・query・クライアントが途中で切断したか） */
  const requests = []

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://mock.local')
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (req.method === 'OPTIONS') {
      // Authorization はワイルドカード（*）の対象外のため、要求されたヘッダーをそのまま許可する
      res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*')
      res.writeHead(204)
      res.end()
      return
    }
    let path = url.pathname
    let name = current
    const m = /^\/s\/([^/]+)(\/.*)$/.exec(path)
    if (m) {
      name = m[1]
      path = m[2]
    }
    // authorization: 受け取った Authorization ヘッダー（なければ null）。検証用のダミートークンのみを扱う
    const record = {
      scenario: name,
      path,
      search: url.search,
      aborted: false,
      authorization: req.headers.authorization ?? null,
    }
    requests.push(record)
    res.on('close', () => {
      if (!res.writableEnded) record.aborted = true
    })
    if(['/api/me','/api/categories','/api/items'].includes(path)||path.startsWith('/api/items/')||path.startsWith('/api/users/')){
 const data=catalogResponse(path,url.searchParams)
 return json(res,data?200:404,data??{error:{code:'not_found'}})
 }
    const handler = scenarios[name]
    if (!handler) {
      json(res, 400, { detail: `unknown scenario ${name}` })
      return
    }
    handler(req, res, path, url)
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    setScenario: (name) => {
      if (!scenarios[name]) throw new Error(`unknown scenario ${name}`)
      current = name
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
