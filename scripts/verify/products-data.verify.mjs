// products feature のデータ取得（モック）・純粋関数の検証（ブラウザ・ネットワーク不要）。
// 実行: node scripts/verify/products-data.verify.mjs
//
// Vite の ssrLoadModule でソース（TypeScript・@/ エイリアス）をそのまま読み込んで実行する。
// 先行実装用のモックデータ（src/features/products/mocks）を対象に、一覧と詳細の整合性も確認する。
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const NONEXISTENT_ID = 'ffffffff-ffff-4fff-bfff-ffffffffffff'

/** 配列と要素を再帰的に凍結する（破壊的変更があれば TypeError になる） */
const deepFreeze = (value) => {
  if (typeof value === 'object' && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v)
    Object.freeze(value)
  }
  return value
}

try {
  const envDir = await mkdtemp(join(tmpdir(), 'verify-env-'))
  cleanup.defer(() => rm(envDir, { recursive: true, force: true }))
  delete process.env.VITE_API_BASE_URL // モックのみで動作し、API の接続先に依存しないこと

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
  const { mockProducts } = await load('mocks/products.ts')
  const { filterProducts, sortProducts, applyProductListFilters, getCategoryLabels, toSearchTerms } =
    await load('utils/filter-products.ts')
  const params = await load('utils/list-search-params.ts')
  const { parseProductId } = await load('utils/product-id.ts')
  const { formatPrice } = await load('utils/format-price.ts')
  const { productKeys } = await load('hooks/query-keys.ts')
  const { ApiAbortError } = await vite.ssrLoadModule('/src/lib/api-client.ts')

  const titles = (list) => list.map((p) => p.title)
  const prices = (list) => list.map((p) => p.price)

  console.log('モックデータ')

  await test('12 件・UUID 形式の一意な ID・正の整数の価格・複数カテゴリ・画像なしの商品を含む', () => {
    assert.equal(mockProducts.length, 12)
    const ids = mockProducts.map((p) => p.id)
    assert.ok(ids.every((id) => UUID.test(id)), `UUID でない ID: ${ids}`)
    assert.equal(new Set(ids).size, ids.length, 'ID が重複している')
    assert.ok(mockProducts.every((p) => Number.isSafeInteger(p.price) && p.price > 0))
    assert.ok(new Set(mockProducts.map((p) => p.categoryLabel)).size >= 3)
    assert.ok(mockProducts.filter((p) => p.imageUrls.length === 0).length >= 1)
    assert.ok(mockProducts.some((p) => p.imageUrls.length > 1), '複数画像の商品がない')
    assert.ok(Math.max(...prices(mockProducts)) >= 10 * Math.min(...prices(mockProducts)), '価格帯が狭い')
  })

  await test('サンプルであることを説明文で明示し、画像はローカルのアセットのみ', () => {
    assert.ok(mockProducts.every((p) => p.description.includes('サンプル商品')))
    const urls = mockProducts.flatMap((p) => [p.thumbnailUrl, ...p.imageUrls]).filter((u) => u !== null)
    assert.ok(urls.every((u) => !/^https?:/i.test(u) && !u.startsWith('//')), `外部 URL: ${urls}`)
  })

  console.log('取得関数（getProducts / getProduct）')

  await test('getProducts: 一覧用の項目のみを持つ 12 件を元の順序で返す', async () => {
    const list = await getProducts()
    assert.equal(list.length, 12)
    assert.deepEqual(list.map((p) => p.id), mockProducts.map((p) => p.id))
    for (const p of list) {
      assert.deepEqual(Object.keys(p).sort(), ['categoryLabel', 'id', 'price', 'thumbnailUrl', 'title'])
    }
  })

  await test('一覧と詳細の情報が矛盾しない（全商品）', async () => {
    const list = await getProducts()
    for (const summary of list) {
      const detail = await getProduct(summary.id)
      assert.ok(detail, `詳細が取得できない: ${summary.id}`)
      for (const key of Object.keys(summary)) assert.equal(detail[key], summary[key], `${summary.id}.${key}`)
      assert.equal(summary.thumbnailUrl, detail.imageUrls[0] ?? null, `${summary.id}: サムネイルと画像 1 枚目`)
      assert.ok(detail.description.length > 0)
    }
  })

  await test('getProduct: 大文字の UUID も同じ商品として取得できる', async () => {
    const id = mockProducts[2].id
    const detail = await getProduct(id.toUpperCase())
    assert.equal(detail?.id, id)
    assert.equal(detail?.imageUrls.length, 2)
  })

  await test('getProduct: 存在しない UUID・不正な ID は null', async () => {
    assert.equal(await getProduct(NONEXISTENT_ID), null)
    for (const bad of ['42', '', 'new', `${mockProducts[0].id}x`, ' ' + mockProducts[0].id, '../etc']) {
      assert.equal(await getProduct(bad), null, `不正な ID: ${JSON.stringify(bad)}`)
    }
  })

  await test('キャンセル済みの AbortSignal では ApiAbortError', async () => {
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(getProducts(controller.signal), (e) => e instanceof ApiAbortError)
    await assert.rejects(getProduct(mockProducts[0].id, controller.signal), (e) => e instanceof ApiAbortError)
  })

  await test('取得結果を変更してもモックデータ・次回の取得結果に影響しない', async () => {
    const before = JSON.stringify(mockProducts)
    const list = await getProducts()
    list[0].title = 'changed'
    list.pop()
    const detail = await getProduct(mockProducts[5].id)
    detail.imageUrls.push('changed')
    detail.price = 1
    assert.equal(JSON.stringify(mockProducts), before)
    assert.equal((await getProducts()).length, 12)
    assert.equal((await getProduct(mockProducts[5].id)).imageUrls.length, 3)
  })

  await test('Query Key は products から始まり、一覧と詳細で区別される', () => {
    assert.deepEqual(productKeys.list(), ['products', 'list'])
    assert.deepEqual(productKeys.detail('abc'), ['products', 'detail', 'abc'])
  })

  console.log('検索・絞り込み・並び替え')

  const list = deepFreeze(await getProducts())
  const snapshot = JSON.stringify(list)
  const filter = (keyword, category = null) => filterProducts(list, { keyword, category })

  await test('空文字・空白のみの検索は絞り込まない', () => {
    assert.equal(filter('').length, 12)
    assert.equal(filter('   ').length, 12)
    assert.equal(filter('　 \t').length, 12)
    assert.deepEqual(toSearchTerms('  '), [])
  })

  await test('商品名による検索（部分一致）', () => {
    assert.deepEqual(titles(filter('ノート')), ['ノートパソコンスタンド', '方眼ノート 5冊セット'])
    assert.deepEqual(titles(filter('カメラ')), ['フィルムカメラ'])
  })

  await test('前後の空白（全角を含む）を含む検索', () => {
    assert.deepEqual(titles(filter('  ノート　')), titles(filter('ノート')))
  })

  await test('英字の大文字小文字・全角英字の違いで検索漏れしない', () => {
    for (const q of ['python', 'PYTHON', 'Python', 'ｐｙｔｈｏｎ']) {
      assert.deepEqual(titles(filter(q)), ['Python入門 教科書'], q)
    }
    assert.deepEqual(titles(filter('usb-c')), ['USB-C 充電器 65W'])
  })

  await test('空白区切りの複数語はすべてを含む商品に絞り込む', () => {
    assert.deepEqual(titles(filter('ノート セット')), ['方眼ノート 5冊セット'])
  })

  await test('カテゴリ絞り込み', () => {
    assert.deepEqual(titles(filter('', '本')), ['Python入門 教科書', '線形代数の参考書'])
    assert.ok(filter('', '家電').every((p) => p.categoryLabel === '家電'))
    assert.equal(filter('', '家電').length, 3)
    assert.equal(filter('', '存在しないカテゴリ').length, 0)
  })

  await test('検索とカテゴリの組み合わせ', () => {
    assert.deepEqual(titles(filter('ノート', '家電')), ['ノートパソコンスタンド'])
    assert.deepEqual(titles(filter('ノート', '文房具')), ['方眼ノート 5冊セット'])
    assert.equal(filter('Python', '家電').length, 0)
  })

  await test('検索結果 0 件', () => {
    assert.deepEqual(filter('存在しない商品名'), [])
  })

  await test('価格の昇順・降順（同じ価格は元の順序を保つ）', () => {
    const asc = sortProducts(list, 'price-asc')
    const desc = sortProducts(list, 'price-desc')
    const sortedAsc = prices(list).toSorted((a, b) => a - b)
    assert.deepEqual(prices(asc), sortedAsc)
    assert.deepEqual(prices(desc), sortedAsc.toReversed())
    // 600 円の 2 件は元の順序（方眼ノート → ボールペン）のまま
    for (const sorted of [asc, desc]) {
      const ties = titles(sorted.filter((p) => p.price === 600))
      assert.deepEqual(ties, ['方眼ノート 5冊セット', 'ボールペン 10本セット'])
    }
    assert.deepEqual(titles(sortProducts(list, 'default')), titles(list))
  })

  await test('絞り込み → 並び替えの組み合わせ', () => {
    const result = applyProductListFilters(list, { keyword: '', category: 'ファッション', sort: 'price-desc' })
    assert.deepEqual(titles(result), ['スニーカー 26cm', 'デニムジャケット', 'キャンバストートバッグ'])
  })

  await test('元の配列・要素を変更せず、新しい配列を返す', () => {
    // list は deepFreeze 済みのため、破壊的な変更があれば TypeError になる
    const sorted = sortProducts(list, 'price-asc')
    const all = sortProducts(list, 'default')
    const filtered = filterProducts(list, { keyword: '', category: null })
    assert.notEqual(sorted, list)
    assert.notEqual(all, list)
    assert.notEqual(filtered, list)
    applyProductListFilters(list, { keyword: 'ノート', category: '家電', sort: 'price-desc' })
    assert.equal(JSON.stringify(list), snapshot)
  })

  await test('カテゴリの選択肢は出現順・重複なし', () => {
    assert.deepEqual(getCategoryLabels(list), ['本', '家電', 'ファッション', '文房具', 'ホビー'])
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
    assert.equal(parseProductId(mockProducts[0].id.toUpperCase()), mockProducts[0].id)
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
