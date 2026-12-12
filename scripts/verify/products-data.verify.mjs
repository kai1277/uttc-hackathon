import { startMockApi } from './mock-api.mjs'
// products feature のデータ取得（モック）・純粋関数の検証（ローカル通信モック）。
// 実行: node scripts/verify/products-data.verify.mjs
//
// Vite の ssrLoadModule でソース（TypeScript・@/ エイリアス）をそのまま読み込んで実行する。
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createCleanup } from './cleanup.mjs'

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

const NONEXISTENT_ID = 'ffffffff-ffff-4fff-bfff-ffffffffffff'

try {
  const envDir = await mkdtemp(join(tmpdir(), 'verify-env-'))
  cleanup.defer(() => rm(envDir, { recursive: true, force: true }))
  const api = await startMockApi()
  cleanup.defer(() => api.close())
  process.env.VITE_API_BASE_URL = api.url // モックのみで動作し、API の接続先に依存しないこと

  const vite = await createServer({
    root,
    envDir,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  cleanup.defer(() => vite.close())

  const load = (path) => vite.ssrLoadModule(`/src/features/products/${path}`)
  const { getProducts } = await load('api/get-products.ts')
  const { getProduct } = await load('api/get-product.ts')
  const params = await load('utils/list-search-params.ts')
  const { parseProductId } = await load('utils/product-id.ts')
  const { formatPrice } = await load('utils/format-price.ts')
  const { productKeys } = await load('hooks/query-keys.ts')
  const { ApiAbortError } = await vite.ssrLoadModule('/src/lib/api-client.ts')

  await test('公開一覧と詳細、ページ、検索クエリ、認証なし', async () => {
    const page = await getProducts({ ...params.defaultProductListFilters, offset: 1 })
    assert.equal(page.total, 12)
    assert.equal(page.items.length, 11)
    assert.ok(!api.requests.at(-1).search.includes('q='))
    const item = await getProduct(page.items[0].id)
    assert.equal(item.name, page.items[0].name)
    assert.equal(await getProduct(NONEXISTENT_ID), null)
    const result = await getProducts({ keyword: '線形', category: item.category.id, sort: 'price_desc' })
    assert.equal(result.items.length, 1)
    assert.ok(api.requests.at(-1).search.includes('sort=price_desc'))
    assert.ok(api.requests.every((r) => !r.authorization))
    assert.equal(params.normalizeKeyword('a b c d e f'), 'a b c d e')
    await assert.rejects(getProducts(params.defaultProductListFilters, AbortSignal.abort()), ApiAbortError)
  })
  await test('Query Key は products から始まり、一覧と詳細で区別される', () => {
    assert.deepEqual(productKeys.list(), ['products', 'list'])
    assert.deepEqual(productKeys.detail('abc'), ['products', 'detail', 'abc'])
  })

  console.log('認証・ユーザー登録・AI')

  const { apiClient, registerAuthSessionProvider, ApiError, ApiResponseFormatError } =
    await vite.ssrLoadModule('/src/lib/api-client.ts')
  const { retryDeadline, generateDescription, descriptionInput } = await vite.ssrLoadModule(
    '/src/features/listings/api/description.ts',
  )
  const { register, parseUserMe } = await vite.ssrLoadModule('/src/features/auth/api/me.ts')
  const { parseImageUpload } = await vite.ssrLoadModule('/src/features/listings/api/parsers.ts')
  const original = globalThis.fetch
  cleanup.defer(() => {
    globalThis.fetch = original
  })
  let session
  const begin = (getIdToken = async () => 'fixture') => {
    const controller = new AbortController()
    session = { signal: controller.signal, getIdToken }
    return controller
  }
  registerAuthSessionProvider({ current: () => session })
  const failure = (status, code) => Response.json({ error: { code } }, { status })
  await test('401 は同じセッションで強制更新、特定の認証拒否だけ再送', async () => {
    const flags = []
    begin(async (force) => {
      flags.push(force)
      return 'fixture'
    })
    let n = 0
    globalThis.fetch = async () =>
      ++n === 1 ? failure(401, 'unauthorized') : Response.json({ description: '生成結果' })
    assert.equal(await generateDescription({ name: '本' }), '生成結果')
    assert.deepEqual(flags, [false, true])
    for (const [status, code] of [
      [401, 'other'],
      [403, 'forbidden'],
      [429, 'too_many_requests'],
      [503, 'ai_unavailable'],
      [0, 'offline'],
    ]) {
      n = 0
      globalThis.fetch = async () => {
        n++
        if (!status) throw new TypeError()
        return failure(status, code)
      }
      await assert.rejects(generateDescription({ name: '本' }))
      assert.equal(n, 1)
    }
    n = 0
    globalThis.fetch = async () => {
      n++
      return failure(401, 'unauthorized')
    }
    await assert.rejects(apiClient.post('/api/items/' + NONEXISTENT_ID + '/purchase', {}, { auth: true }), ApiError)
    await assert.rejects(apiClient.get('/api/items'), ApiError)
    assert.equal(n, 2)
  })
  await test('強制更新中のログアウト・別UID・同一UIDの新セッションに旧POSTを再送しない', async () => {
    for (const next of [null, 'different', 'same']) {
      let n = 0
      globalThis.fetch = async () => {
        n++
        return failure(401, 'unauthorized')
      }
      const controller = begin(async (force) => {
        if (force) {
          controller.abort()
          if (next) begin(async () => next)
          else session = null
        }
        return 'same'
      })
      await assert.rejects(apiClient.post('/api/images', new FormData(), { auth: true }), ApiAbortError)
      assert.equal(n, 1)
    }
  })
  await test('登録成功と409後の再取得失敗・応答検証', async () => {
    begin()
    const me = {
      id: NONEXISTENT_ID,
      display_name: 'テスト',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }
    globalThis.fetch = async (_, options) => {
      assert.deepEqual(JSON.parse(options.body), { display_name: 'テスト' })
      return Response.json(me, { status: 201 })
    }
    assert.deepEqual(await register('テスト', () => true), me)
    globalThis.fetch = async (_, o) =>
      o.method === 'GET' ? failure(503, 'service_unavailable') : failure(409, 'user_already_exists')
    await assert.rejects(
      register('テスト', () => true),
      (e) => e.status === 503,
    )
    assert.throws(() => parseUserMe({ ...me, id: 'firebase' }), ApiResponseFormatError)
    assert.throws(
      () => parseImageUpload({ ...me, content_type: 'image/png', size_bytes: 12, expires_at: 'bad' }),
      ApiResponseFormatError,
    )
  })
  await test('AI 入力フィールド・応答上限・429 のヘッダーと日付', async () => {
    const input = descriptionInput(
      {
        name: ' 本 ',
        description: '非送信',
        brand: ' 本屋 ',
        categoryId: NONEXISTENT_ID,
        condition: 'good',
        price: '888',
      },
      '補足',
    )
    assert.deepEqual(input, {
      name: '本',
      brand: '本屋',
      category_id: NONEXISTENT_ID,
      condition: 'good',
      notes: '補足',
    })
    globalThis.fetch = async () => Response.json({ description: 'a'.repeat(2001) })
    await assert.rejects(generateDescription(input), ApiResponseFormatError)
    const now = Date.UTC(2026, 1, 1)
    for (const code of ['too_many_requests', 'rate_limit_exceeded']) {
      globalThis.fetch = async () =>
        Response.json({ error: { code } }, { status: 429, headers: { 'Retry-After': '5' } })
      await assert.rejects(generateDescription(input), (e) => retryDeadline(e.retryAfter, now) === now + 5000)
    }
    assert.equal(retryDeadline(new Date(now + 5000).toUTCString(), now), now + 5000)
    for (const h of [null, '0', '-1', '1.1', 'bad', new Date(now - 1000).toUTCString()])
      assert.equal(retryDeadline(h, now), 0)
  })
  console.log('URL Search Params・ID・価格表示')

  const parse = (search) => params.parseProductListParams(new URLSearchParams(search))

  await test('URL から条件を復元する', () => {
    assert.deepEqual(parse('?q=%E3%83%8E%E3%83%BC%E3%83%88&category=%E5%AE%B6%E9%9B%BB&sort=price-desc'), {
      keyword: 'ノート',
      category: '家電',
      sort: 'price-desc',
    })
    assert.deepEqual(parse(''), params.defaultProductListFilters)
  })

  await test('不正な値は既定値にフォールバックする', () => {
    assert.equal(parse('?sort=evil').sort, 'default')
    assert.equal(parse('?sort=PRICE-ASC').sort, 'default')
    assert.equal(parse('?sort=price-asc&sort=evil').sort, 'price-asc') // 先頭の値を使う
    assert.equal(parse('?q=%20%20%20').keyword, '')
    assert.equal(parse('?category=%20').category, null)
    assert.equal(parse(`?category=${'a'.repeat(101)}`).category, null)
    assert.equal(parse(`?q=${'あ'.repeat(500)}`).keyword.length, params.KEYWORD_MAX_LENGTH)
    assert.equal(parse('?q=%20%20abc%20%20').keyword, 'abc')
  })

  await test('存在しないカテゴリは全カテゴリとして扱う', () => {
    assert.equal(params.resolveCategory('存在しない', ['本', '家電']), null)
    assert.equal(params.resolveCategory('本', ['本', '家電']), '本')
    assert.equal(params.resolveCategory(null, ['本']), null)
  })

  await test('URL への書き出しは既定値を省略し、読み取りと往復で一致する', () => {
    assert.equal(params.toProductListParams(params.defaultProductListFilters).toString(), '')
    const filters = { keyword: 'ノート セット', category: '文房具', sort: 'price-asc' }
    assert.deepEqual(params.parseProductListParams(params.toProductListParams(filters)), filters)
  })

  await test('一覧に戻る search は検証・正規化し、不正な state は通常の一覧にする', () => {
    assert.equal(params.sanitizeListSearch('?q=abc&evil=1&sort=bad'), '?q=abc')
    assert.equal(params.sanitizeListSearch('javascript:alert(1)'), '')
    assert.equal(params.sanitizeListSearch(42), '')
    const state = params.createListLinkState('?sort=price-desc&x=1')
    assert.equal(params.readListSearchFromState(state), '?sort=price-desc')
    for (const bad of [null, undefined, 'str', [], { productListSearch: 1 }]) {
      assert.equal(params.readListSearchFromState(bad), '', JSON.stringify(bad))
    }
  })

  await test('商品 ID の検証（UUID のみ・小文字に正規化）', () => {
    assert.equal(parseProductId(NONEXISTENT_ID.toUpperCase()), NONEXISTENT_ID)
    for (const bad of [undefined, null, '', '42', 'new', 'not-a-uuid', `${NONEXISTENT_ID}/`]) {
      assert.equal(parseProductId(bad), null, String(bad))
    }
  })

  await test('価格は日本円の整数として表示する', () => {
    assert.match(formatPrice(1800), /^[¥￥]1,800$/)
    assert.match(formatPrice(24800), /^[¥￥]24,800$/)
    assert.match(formatPrice(0), /^[¥￥]0$/)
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
