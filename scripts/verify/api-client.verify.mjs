// 共通 API クライアントとヘルスチェック API 層の回帰検証（モック API のみ使用）。
// 実行: node scripts/verify/api-client.verify.mjs
//
// Vite の ssrLoadModule でソース（TypeScript・@/ エイリアス・import.meta.env）をそのまま読み込み、
// Node 組み込みの fetch でローカルのモック API に対して実行する。
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createCleanup } from './cleanup.mjs'
import { DIAG_MARKER, startMockApi } from './mock-api.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const cleanup = createCleanup()

const results = []
async function test(name, fn) {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`  ok   ${name}`)
  } catch (error) {
    results.push({ name, ok: false })
    console.log(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** promise が reject されることを確認し、そのエラーを返す */
async function rejection(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('reject されるはずが resolve された')
}

try {
  const mock = await startMockApi()
  cleanup.defer(() => mock.close())
  // .env.local 等の影響を受けないよう、空の envDir を使い、接続先はモックに固定する
  const envDir = await mkdtemp(join(tmpdir(), 'verify-env-'))
  cleanup.defer(() => rm(envDir, { recursive: true, force: true }))
  process.env.VITE_API_BASE_URL = mock.url

  const vite = await createServer({
    root,
    envDir,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  cleanup.defer(() => vite.close())

  const client = await vite.ssrLoadModule('/src/lib/api-client.ts')
  const { queryClient } = await vite.ssrLoadModule('/src/lib/query-client.ts')
  const { getPublicErrorMessage } = await vite.ssrLoadModule('/src/lib/error-message.ts')
  const { getHealth, HealthReportedFailureError } = await vite.ssrLoadModule(
    '/src/features/health/api/get-health.ts',
  )
  const { apiClient, ApiError, ApiNetworkError, ApiResponseFormatError, ApiAbortError } = client

  const assertSafeMessage = (error) => {
    const text = `${error.message} ${getPublicErrorMessage(error)}`
    assert.ok(!text.includes(DIAG_MARKER), `診断文字列が含まれている: ${text}`)
  }

  console.log('api-client / getHealth')

  await test('200 JSON: unknown としてボディを返す', async () => {
    const body = await apiClient.get('/s/normal/health')
    assert.equal(body.status, 'ok')
  })

  await test('getHealth 200 正常: detail を持つ定義済みオブジェクト', async () => {
    const data = await getHealth('/s/normal/health')
    assert.ok(data.detail?.includes(DIAG_MARKER))
  })

  await test('getHealth 確定契約 200（DB 利用可能・Gemini 設定済み）: 契約の detail を返す', async () => {
    assert.deepEqual(await getHealth('/s/confirmed-ok/health/db'), { detail: 'Database available' })
    assert.deepEqual(await getHealth('/s/confirmed-ok/health/gemini'), { detail: 'Gemini configured' })
  })

  await test('getHealth 確定契約 503（DB 利用不可・Gemini 未設定）: ApiError(503)、公開文言に detail を含まない', async () => {
    for (const [path, detail] of [
      ['/s/confirmed-ng/health/db', 'Database unavailable'],
      ['/s/confirmed-ng/health/gemini', 'Gemini not configured'],
    ]) {
      const error = await rejection(getHealth(path))
      assert.ok(error instanceof ApiError, path)
      assert.equal(error.status, 503)
      assert.equal(getPublicErrorMessage(error), 'サーバーがエラーを返しました（HTTP 503）')
      assert.ok(!`${error.message} ${getPublicErrorMessage(error)}`.includes(detail), path)
    }
  })

  await test('getHealth 200 detail/status なし: {} を返す（成功扱い）', async () => {
    assert.deepEqual(await getHealth('/s/no-fields/health'), {})
  })

  await test('getHealth 200 {"ok":true}: {} を返す（成功扱い）', async () => {
    assert.deepEqual(await getHealth('/s/ok-true/health'), {})
  })

  await test('getHealth 503 {"status":"ng"}（バックエンド契約の失敗）: ApiError(503)', async () => {
    const error = await rejection(getHealth('/s/backend-ng/health/db'))
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 503)
    assertSafeMessage(error)
  })

  await test('getHealth 200 {"status":"ng"}: 契約上の失敗表示として HealthReportedFailureError', async () => {
    const error = await rejection(getHealth('/s/reported-ng/health'))
    assert.ok(error instanceof HealthReportedFailureError)
    assert.ok(!error.message.includes(DIAG_MARKER))
  })

  await test('getHealth 204 No Content: {} を返す（成功扱い）', async () => {
    assert.deepEqual(await getHealth('/s/no-content/health'), {})
  })

  await test("responseBody 'json' で 204: ApiResponseFormatError(empty-body)", async () => {
    const error = await rejection(apiClient.get('/s/no-content/health'))
    assert.ok(error instanceof ApiResponseFormatError)
    assert.equal(error.problem, 'empty-body')
  })

  await test("responseBody 'json' で 200 空ボディ: ApiResponseFormatError(empty-body)", async () => {
    const error = await rejection(apiClient.get('/s/empty-json/health'))
    assert.ok(error instanceof ApiResponseFormatError)
    assert.equal(error.problem, 'empty-body')
  })

  await test("responseBody 'none': 非 JSON でもボディを読まず undefined", async () => {
    assert.equal(await apiClient.get('/s/non-json/health', { responseBody: 'none' }), undefined)
  })

  await test('4xx (JSON): ApiError(404)、body は保持するが message は固定', async () => {
    const error = await rejection(getHealth('/s/http-error/health'))
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 404)
    assert.equal(error.message, 'HTTP 404')
    assert.ok(typeof error.body === 'object' && error.body !== null)
    assertSafeMessage(error)
    assert.equal(getPublicErrorMessage(error), 'サーバーがエラーを返しました（HTTP 404）')
  })

  await test('5xx (text/plain): ApiError(500)、非 JSON のボディは保持しない', async () => {
    const error = await rejection(getHealth('/s/http-error/health/db'))
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 500)
    assert.equal(error.body, undefined)
    assertSafeMessage(error)
  })

  await test('5xx (text/html): ApiError(503)', async () => {
    const error = await rejection(getHealth('/s/http-error/health/gemini'))
    assert.ok(error instanceof ApiError)
    assert.equal(error.status, 503)
    assertSafeMessage(error)
  })

  await test('壊れた JSON: ApiResponseFormatError(invalid-json)', async () => {
    const error = await rejection(getHealth('/s/broken-json/health'))
    assert.ok(error instanceof ApiResponseFormatError)
    assert.equal(error.problem, 'invalid-json')
    assertSafeMessage(error)
    assert.equal(getPublicErrorMessage(error), 'サーバーの応答形式が不正です')
  })

  await test('予期しない非 JSON: ApiResponseFormatError(non-json)', async () => {
    const error = await rejection(getHealth('/s/non-json/health'))
    assert.ok(error instanceof ApiResponseFormatError)
    assert.equal(error.problem, 'non-json')
    assertSafeMessage(error)
  })

  await test('ネットワークエラー: ApiNetworkError（url はクエリ除外済み）', async () => {
    const error = await rejection(
      apiClient.get('/s/network-error/health', { query: { token: 'should-not-be-kept' } }),
    )
    assert.ok(error instanceof ApiNetworkError)
    assert.equal(error.url, `${mock.url}/s/network-error/health`)
    assert.equal(getPublicErrorMessage(error), 'サーバーに接続できませんでした')
  })

  await test('通信中のキャンセル: ApiAbortError（ネットワークエラーと区別）', async () => {
    const controller = new AbortController()
    const promise = getHealth('/s/slow/health', controller.signal)
    setTimeout(() => controller.abort(), 100)
    const error = await rejection(promise)
    assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
    assert.ok(!(error instanceof ApiNetworkError))
  })

  await test('開始前にキャンセル済み: ApiAbortError、リクエストを送らない', async () => {
    const before = mock.requests.length
    const error = await rejection(getHealth('/s/normal/health', AbortSignal.abort()))
    assert.ok(error instanceof ApiAbortError)
    assert.equal(mock.requests.length, before)
  })

  await test('クエリパラメータ: null/undefined を除外し配列は複数指定', async () => {
    await apiClient.get('/s/normal/items', {
      query: { q: 'a b', page: 2, tags: ['x', 'y'], skip: null, none: undefined },
    })
    const last = mock.requests.at(-1)
    assert.equal(last.search, '?q=a+b&page=2&tags=x&tags=y')
  })

  await test('ApiError.url からクエリ文字列・フラグメントを除外', async () => {
    const error = await rejection(
      apiClient.get('/s/http-error/health#frag-secret', { query: { token: 'should-not-be-kept' } }),
    )
    assert.ok(error instanceof ApiError)
    assert.equal(error.url, `${mock.url}/s/http-error/health`)
  })

  console.log('非 2xx 受信後のボディ読み取り失敗（FE01-R2-01）')

  // 実際の QueryClient の既定リトライ判定（テスト内で同じロジックを再実装しない）
  const retry = queryClient.getDefaultOptions().queries.retry
  assert.equal(typeof retry, 'function')

  /** 実際の QueryClient で fetchQuery し、モックが受けたリクエスト数を返す（リトライ間隔のみ 0 に上書き） */
  async function countQueryAttempts(path, query) {
    const before = mock.requests.filter((r) => r.path === path).length
    await rejection(
      queryClient.fetchQuery({
        queryKey: ['verify', path, query],
        queryFn: ({ signal }) => apiClient.get(`/s/body-fail${path}`, { query, signal }),
        retryDelay: 0,
      }),
    )
    queryClient.clear()
    return mock.requests.filter((r) => r.path === path).length - before
  }

  for (const status of [404, 401, 500]) {
    await test(`${status} 受信後にボディ読み取り失敗 → ApiError(status: ${status}, body: undefined)`, async () => {
      const error = await rejection(apiClient.get('/s/body-fail/x', { query: { status } }))
      assert.ok(error instanceof ApiError, `got ${error?.name}`)
      assert.equal(error.status, status)
      assert.equal(error.body, undefined)
    })
  }

  await test('404（ボディ読み取り失敗）の QueryClient 再試行判定 → false、実際の試行は 1 回', async () => {
    const error = await rejection(apiClient.get('/s/body-fail/x', { query: { status: 404 } }))
    assert.equal(retry(0, error), false)
    assert.equal(await countQueryAttempts('/q404', { status: 404 }), 1)
  })

  await test('401（ボディ読み取り失敗）の QueryClient 再試行判定 → false', async () => {
    const error = await rejection(apiClient.get('/s/body-fail/x', { query: { status: 401 } }))
    assert.equal(retry(0, error), false)
  })

  await test('5xx は既存の制限付き再試行を維持（判定 true, true, false、実際の試行は 3 回）', async () => {
    const error = await rejection(apiClient.get('/s/body-fail/x', { query: { status: 500 } }))
    assert.deepEqual([retry(0, error), retry(1, error), retry(2, error)], [true, true, false])
    assert.equal(await countQueryAttempts('/q500', { status: 500 }), 3)
  })

  await test('非 2xx のボディ読み取り中に明示的キャンセル → ApiAbortError', async () => {
    const controller = new AbortController()
    const promise = apiClient.get('/s/body-hang/x', { query: { status: 404 }, signal: controller.signal })
    setTimeout(() => controller.abort(), 150)
    const error = await rejection(promise)
    assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
  })

  await test('2xx のボディ読み取り失敗 → ApiNetworkError（非 2xx と区別）', async () => {
    const error = await rejection(apiClient.get('/s/body-fail/x', { query: { status: 200 } }))
    assert.ok(error instanceof ApiNetworkError, `got ${error?.name}`)
  })

  await test('HTTP レスポンス受信前の通信断 → ApiNetworkError', async () => {
    const error = await rejection(apiClient.get('/s/network-error/x'))
    assert.ok(error instanceof ApiNetworkError, `got ${error?.name}`)
    assert.equal(retry(0, error), true)
  })

  console.log('Content-Type の判定（FE01-R2-02）')

  const jsonTypes = [
    'application/json',
    'application/json; charset=utf-8',
    'application/problem+json',
    'application/vnd.example+json',
    'Application/JSON; Charset=UTF-8',
    'APPLICATION/VND.EXAMPLE+JSON',
    '  application/json  ',
  ]
  for (const ct of jsonTypes) {
    await test(`正例 ${JSON.stringify(ct)} → JSON として処理`, async () => {
      assert.deepEqual(await apiClient.get('/s/ctype/x', { query: { ct } }), { ok: true })
    })
  }

  const nonJsonTypes = [
    'text/plain',
    'text/plain; note="+json"',
    'text/plain; charset=utf-8; x=application/json',
    'application/json-invalid',
    'text/application/json',
    'application/+json',
    '+json',
    'application/js on',
    null, // Content-Type 未設定
  ]
  for (const ct of nonJsonTypes) {
    const label = ct === null ? 'Content-Type 未設定' : JSON.stringify(ct)
    await test(`負例 ${label} → ApiResponseFormatError(non-json)（json / json-optional）`, async () => {
      const query = ct === null ? {} : { ct }
      for (const responseBody of ['json', 'json-optional']) {
        const error = await rejection(apiClient.get('/s/ctype/x', { query, responseBody }))
        assert.ok(error instanceof ApiResponseFormatError, `${responseBody}: got ${error?.name}`)
        assert.equal(error.problem, 'non-json')
      }
    })
  }

  await test("'none' モードは Content-Type に関わらずボディを読まない", async () => {
    assert.equal(await apiClient.get('/s/ctype/x', { query: { ct: 'text/plain' }, responseBody: 'none' }), undefined)
  })
} catch (error) {
  results.push({ name: '初期化', ok: false })
  console.log(`  FAIL 初期化または実行に失敗: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  await cleanup.run()
}

const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed === 0 ? 0 : 1)
