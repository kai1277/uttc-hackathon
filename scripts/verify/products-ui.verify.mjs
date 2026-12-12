// 商品一覧・商品詳細画面の検証（ローカル通信モックを使用。バックエンド・外部サービスには接続しない）。
// 実行: node scripts/verify/products-ui.verify.mjs
//   Chrome の場所は CHROME_PATH で指定できる（既定は macOS の Google Chrome）。
//
// 公開環境と同じ本番ビルドを一時ディレクトリに作り、vite preview で配信して
// headless Chrome を DevTools Protocol（Node 組み込みの WebSocket）で操作する。
// ローディング・エラー状態の検証のみ、Vite dev server のプラグインで products feature の api/ を
// 検証専用のフィクスチャ（scripts/verify/fixtures/products-api.ts）に差し替える（本番コードには手を入れない）。
// 通信はすべてループバック（127.0.0.1）に限定し、それ以外への通信が発生しないことも確認する。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, createServer, preview } from 'vite'
import { createCleanup } from './cleanup.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const fixtureApi = fileURLToPath(new URL('./fixtures/products-api.ts', import.meta.url))
const chromePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(chromePath)) {
  console.error(`Chrome が見つかりません: ${chromePath}（CHROME_PATH で指定してください）`)
  process.exit(2)
}

const DIAG_MARKER = 'DIAG-MARKER-7f3a'
const NONEXISTENT_ID = 'ffffffff-ffff-4fff-bfff-ffffffffffff'
// モックデータの商品（fixtures/catalog.mjs と対応）
const PYTHON_BOOK = { id: '0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01', title: 'Python入門 教科書', price: '1,800' }
const NO_IMAGE = { id: '3e4f6071-ad74-4a9e-82f4-5cbd806e9f04', title: 'USB-C 充電器 65W' }
const MULTI_IMAGE = { id: '50618293-cf96-4cc0-a4b6-7edfa280b106', title: 'デニムジャケット', images: 3 }

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })

const cleanup = createCleanup()

const tempDir = async (prefix) => {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  cleanup.defer(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  return dir
}

// ---- 配信 -----------------------------------------------------------------

import {startMockApi} from './mock-api.mjs'
import {categories} from './fixtures/catalog.mjs'
const catId=name=>categories.find(c=>c.name===name).id
async function buildAndPreview() {
  const api=await startMockApi()
 cleanup.defer(()=>api.close())
 process.env.VITE_API_BASE_URL=api.url // 商品画面は API の接続先に依存しない
  const envDir = await tempDir('verify-env-')
  const outDir = await tempDir('verify-dist-')
  await build({ root, envDir, logLevel: 'error', build: { outDir, emptyOutDir: true } })
  const port = await freePort()
  const server = await preview({
    root,
    envDir,
    logLevel: 'error',
    build: { outDir },
    preview: { port, strictPort: true, host: '127.0.0.1' },
  })
  cleanup.defer(() => new Promise((resolve) => server.httpServer.close(() => resolve())))
  return `http://127.0.0.1:${port}`
}

/** products feature の取得関数をフィクスチャに差し替える（フィクスチャ自身からの import は差し替えない） */
const replaceProductsApi = {
  name: 'verify-replace-products-api',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer || importer === fixtureApi) return null
    if (importer.includes('/src/features/products/') && /^\.\.\/api\/get-products?$/.test(source)) {
      return fixtureApi
    }
    return null
  },
}

async function startFixtureDevServer() {
  const api=await startMockApi()
 cleanup.defer(()=>api.close())
 process.env.VITE_API_BASE_URL=api.url
  const envDir = await tempDir('verify-env-')
  const cacheDir = await tempDir('verify-vite-cache-')
  const port = await freePort()
  const server = await createServer({
    root,
    envDir,
    cacheDir,
    logLevel: 'error',
    plugins: [replaceProductsApi],
    server: { port, strictPort: true, host: '127.0.0.1', hmr: false },
  })
  cleanup.defer(() => server.close())
  await server.listen()
  return `http://127.0.0.1:${port}`
}

// ---- Chrome DevTools Protocol --------------------------------------------

async function launchChrome() {
  const port = await freePort()
  const userDataDir = await tempDir('verify-chrome-')
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  cleanup.defer(async () => {
    if (proc.exitCode === null && proc.signalCode === null) {
      const exited = new Promise((resolve) => proc.once('exit', resolve))
      proc.kill()
      await Promise.race([exited, delay(3000)])
    }
    await delay(300)
  })
  let target
  for (let i = 0; i < 100 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      target = list.find((t) => t.type === 'page')
    } catch {
      // 起動待ち
    }
    if (!target) await delay(100)
  }
  if (!target) throw new Error('Chrome の DevTools に接続できません')

  const ws = new WebSocket(target.webSocketDebuggerUrl)
  cleanup.defer(() => ws.close())
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(new Error('DevTools の WebSocket に接続できません'))
  })
  cleanup.defer(async () => {
    if (ws.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }))
    await Promise.race([new Promise((resolve) => proc.once('exit', resolve)), delay(3000)])
  })
  let nextId = 0
  const pending = new Map()
  const listeners = []
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    } else if (msg.method) {
      for (const listener of listeners) listener(msg)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  return { send, evaluate, onEvent: (listener) => listeners.push(listener) }
}

// ---- 画面の操作・読み取り ---------------------------------------------------

const READ_LIST = `(() => {
  const select = (label) => [...document.querySelectorAll('.product-search label')]
    .find((l) => l.textContent === label)?.control ?? null
  return {
    url: location.pathname + location.search,
    search: location.search,
    h1: document.querySelector('main h1')?.textContent ?? '',
    cards: [...document.querySelectorAll('.product-grid .product-card')].map((a) => ({
      href: a.getAttribute('href'),
      tag: a.tagName,
      title: a.querySelector('.product-card-title')?.textContent ?? '',
      price: a.querySelector('.product-card-price')?.textContent ?? '',
      category: a.querySelector('.product-card-category')?.textContent ?? '',
      hasImage: Boolean(a.querySelector('img')),
      hasPlaceholder: Boolean(a.querySelector('.product-image--empty')),
    })),
    count: document.querySelector('.product-result-count')?.textContent ?? '',
    keyword: document.querySelector('.product-search input[name="q"]')?.value ?? null,
    category: select('カテゴリ')?.value ?? null,
    sort: select('並び替え')?.value ?? null,
    categoryOptions: [...(select('カテゴリ')?.options ?? [])].map((o) => o.textContent),
    noResults: Boolean(document.querySelector('[data-testid="product-no-results"]')),
    loading: document.querySelector('main .loading[role="status"]')?.textContent ?? '',
    alert: document.querySelector('main [role="alert"]')?.innerText ?? '',
    text: document.querySelector('main')?.innerText ?? '',
  }
})()`

const READ_DETAIL = `(() => ({
  url: location.pathname + location.search,
  h1: document.querySelector('main h1')?.textContent ?? '',
  price: document.querySelector('.product-detail-price')?.textContent ?? '',
  category: document.querySelector('.product-detail-category')?.textContent ?? '',
  description: document.querySelector('.product-detail-description p')?.textContent ?? '',
  backHref: [...document.querySelectorAll('main a')].find((a) => a.textContent.includes('商品一覧に戻る'))
    ?.getAttribute('href') ?? null,
  mainImage: (() => {
    const el = document.querySelector('.product-gallery-main')
    if (!el) return null
    return el.tagName === 'IMG'
      ? { tag: 'IMG', src: el.getAttribute('src'), alt: el.getAttribute('alt') }
      : { tag: el.tagName, role: el.getAttribute('role'), label: el.getAttribute('aria-label'), text: el.textContent }
  })(),
  thumbs: [...document.querySelectorAll('.product-gallery-thumb')].map((b) => ({
    label: b.getAttribute('aria-label'),
    pressed: b.getAttribute('aria-pressed'),
  })),
  buttons: [...document.querySelectorAll('main button')].map((b) => b.textContent),
  loading: document.querySelector('main .loading[role="status"]')?.textContent ?? '',
  alert: document.querySelector('main [role="alert"]')?.innerText ?? '',
  text: document.querySelector('main')?.innerText ?? '',
}))()`

async function waitFor(page, expression, predicate, timeout = 8000) {
  const start = Date.now()
  let last
  while (Date.now() - start < timeout) {
    last = await page.evaluate(expression)
    if (predicate(last)) return last
    await delay(50)
  }
  const { text: _text, ...summary } = last ?? {}
  throw new Error(`タイムアウト。最後の状態: ${JSON.stringify(summary)}`)
}

const listReady = (p) => p.cards.length > 0 || p.noResults
const waitList = (page, predicate = listReady) => waitFor(page, READ_LIST, predicate)
const waitDetail = (page, predicate = (p) => p.h1 !== '' && p.loading === '') =>
  waitFor(page, READ_DETAIL, predicate)

async function open(page, url) {
  await page.send('Page.navigate', { url })
  await delay(100)
}

/** キーワード入力欄に入力して Enter で送信する（キーボード操作） */
async function searchByKeyboard(page, keyword) {
  await page.evaluate(`(() => {
    const input = document.querySelector('.product-search input[name="q"]')
    input.focus()
    input.select()
  })()`)
  if (keyword === '') {
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  } else {
    await page.send('Input.insertText', { text: keyword })
  }
  const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...enter, text: '\r' })
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
}

/** ラベル名で選択欄を変更する */
const choose = (page, label, value) =>
  page.evaluate(`(() => {
    const select = [...document.querySelectorAll('.product-search label')]
      .find((l) => l.textContent === ${JSON.stringify(label)}).control
    select.value = ${JSON.stringify(value)}
    if (select.value !== ${JSON.stringify(value)}) throw new Error('選択肢がありません: ${value}')
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)

const clickText = (page, selector, text) =>
  page.evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find((e) => e.textContent.includes(${JSON.stringify(text)}))
    if (!el) throw new Error('要素がありません: ${text}')
    el.click()
  })()`)

const toNumber = (price) => Number(price.replace(/[^\d]/g, ''))
const isAscending = (nums) => nums.every((n, i) => i === 0 || nums[i - 1] <= n)

// ---- テスト本体 -------------------------------------------------------------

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

try {
  const baseUrl = await buildAndPreview()
  const fixtureUrl = await startFixtureDevServer()
  const page = await launchChrome()
  await page.send('Page.enable')
  await page.send('Network.enable')
  const requestedUrls = []
  page.onEvent((msg) => {
    if (msg.method === 'Network.requestWillBeSent') requestedUrls.push(msg.params.request.url)
  })

  console.log('商品一覧（本番ビルド）')

  await test('ホームにサンプル注記なしで見出し・12 件の商品カード（商品名・価格・カテゴリ）', async () => {
    await open(page, `${baseUrl}/`)
    const p = await waitList(page)
    assert.equal(p.h1, '商品一覧')
    assert.ok(!p.text.includes('サンプルデータ'))
    assert.equal(p.cards.length, 12)
    assert.ok(p.count.includes('12 件'), p.count)
    const book = p.cards.find((c) => c.title === PYTHON_BOOK.title)
    assert.ok(book, '商品名が表示されない')
    assert.match(book.price, /^[¥￥]1,800$/)
    assert.equal(book.category, '本')
    assert.ok(p.cards.every((c) => c.title !== '' && /^[¥￥][\d,]+$/.test(c.price)))
    assert.deepEqual(p.categoryOptions, ['すべてのカテゴリ', '本', '家電', 'ファッション', '文房具', 'ホビー'])
    assert.equal(p.sort, 'default')
  })

  await test('商品カードは詳細へのリンク 1 つで、内部に操作要素を入れ子にしない', async () => {
    const p = await page.evaluate(READ_LIST)
    assert.ok(p.cards.every((c) => c.tag === 'A' && /^\/products\/[0-9a-f-]{36}$/.test(c.href)), JSON.stringify(p.cards))
    const nested = await page.evaluate(
      `document.querySelectorAll('.product-card a, .product-card button, .product-card input, .product-card select').length`,
    )
    assert.equal(nested, 0)
    // 画像の alt: カード内は商品名がリンクテキストになるため装飾扱い（alt=""）。alt 属性の欠落は不可
    const missingAlt = await page.evaluate(`[...document.querySelectorAll('img')].filter((i) => !i.hasAttribute('alt')).length`)
    assert.equal(missingAlt, 0)
  })

  await test('画像のない商品はカードにプレースホルダーを表示する', async () => {
    const p = await page.evaluate(READ_LIST)
    const card = p.cards.find((c) => c.title === NO_IMAGE.title)
    assert.ok(card.hasPlaceholder && !card.hasImage, JSON.stringify(card))
    assert.ok(p.cards.filter((c) => c.hasImage).length >= 10)
  })

  await test('キーワード検索（Enter キーで送信）: 結果が更新され、URL に保存される', async () => {
    await open(page, `${baseUrl}/`)
    await waitList(page)
    await searchByKeyboard(page, '  ノート  ')
    const p = await waitList(page, (s) => s.cards.length === 2)
    assert.deepEqual(p.cards.map((c) => c.title), ['ノートパソコンスタンド', '方眼ノート 5冊セット'])
    assert.equal(new URLSearchParams(p.search).get('q'), 'ノート') // 前後の空白は除去
    assert.ok(p.count.includes('検索結果 2 件'), p.count)
    assert.equal(p.keyword, 'ノート')
  })

  await test('大文字小文字が異なるキーワードでも検索できる', async () => {
    await searchByKeyboard(page, 'PYTHON')
    const p = await waitList(page, (s) => s.cards.length === 1)
    assert.equal(p.cards[0].title, PYTHON_BOOK.title)
  })

  await test('空のキーワードで送信すると絞り込みを解除する', async () => {
    await searchByKeyboard(page, '')
    const p = await waitList(page, (s) => s.cards.length === 12)
    assert.equal(new URLSearchParams(p.search).has('q'), false)
  })

  await test('カテゴリ絞り込みが反映される', async () => {
    await open(page, `${baseUrl}/`)
    await waitList(page)
    await choose(page, 'カテゴリ', catId('家電'))
    const p = await waitList(page, (s) => s.cards.length === 3)
    assert.ok(p.cards.every((c) => c.category === '家電'))
    assert.equal(new URLSearchParams(p.search).get('category'), catId('家電'))
  })

  await test('並び替え（価格の安い順・高い順）が反映され、カテゴリと組み合わせられる', async () => {
    await choose(page, '並び替え', 'price-asc')
    let p = await waitList(page, (s) => new URLSearchParams(s.search).get('sort') === 'price-asc')
    assert.deepEqual(p.cards.map((c) => toNumber(c.price)), [2980, 3200, 6500])
    await choose(page, 'カテゴリ', '')
    p = await waitList(page, (s) => s.cards.length === 12)
    assert.ok(isAscending(p.cards.map((c) => toNumber(c.price))), JSON.stringify(p.cards.map((c) => c.price)))
    await choose(page, '並び替え', 'price-desc')
    p = await waitList(page, (s) => new URLSearchParams(s.search).get('sort') === 'price-desc')
    const prices = p.cards.map((c) => toNumber(c.price))
    assert.ok(isAscending(prices.toReversed()), JSON.stringify(prices))
    assert.equal(prices[0], 24800)
    await choose(page, '並び替え', 'default')
    p = await waitList(page, (s) => s.search === '')
    assert.equal(p.cards[0].title, PYTHON_BOOK.title)
  })

  await test('検索結果 0 件: 専用の表示とリセット操作で全件に戻る', async () => {
    await open(page, `${baseUrl}/?q=${encodeURIComponent('存在しない商品名')}&category=${encodeURIComponent('本')}`)
    let p = await waitList(page)
    assert.equal(p.noResults, true)
    assert.equal(p.cards.length, 0)
    assert.ok(p.text.includes('条件に一致する商品が見つかりませんでした'))
    assert.ok(p.count.includes('検索結果 0 件'), p.count)
    await clickText(page, '[data-testid="product-no-results"] button', '条件をリセット')
    p = await waitList(page, (s) => s.cards.length === 12)
    assert.equal(p.search, '')
    assert.equal(p.keyword, '')
    assert.equal(p.category, '')
  })

  await test('URL Search Params から検索状態を復元する（直接アクセス・再読み込み）', async () => {
    const q = new URLSearchParams({ q: 'ノート', category: '家電', sort: 'price-desc' })
    await open(page, `${baseUrl}/?${q}`)
    let p = await waitList(page)
    const check = (s) => {
      assert.equal(s.keyword, 'ノート')
      assert.equal(s.category, catId('家電'))
      assert.equal(s.sort, 'price-desc')
      assert.deepEqual(s.cards.map((c) => c.title), ['ノートパソコンスタンド'])
    }
    check(p)
    await page.send('Page.reload', { ignoreCache: true })
    await delay(100)
    p = await waitList(page)
    check(p)
  })

  await test('不正な検索条件は既定値で安全に表示する', async () => {
    const q = new URLSearchParams({
      sort: 'evil',
      category: '<img src=x onerror=alert(1)>',
      q: '   ',
    })
    await open(page, `${baseUrl}/?${q}`)
    let p = await waitList(page)
    assert.equal(p.cards.length, 12)
    assert.equal(p.sort, 'default')
    assert.equal(p.category, '')
    assert.equal(p.keyword, '')
    assert.equal(await page.evaluate(`document.querySelectorAll('img[src="x"]').length`), 0)
    // 長すぎるキーワードは切り詰める
    await open(page, `${baseUrl}/?q=${'あ'.repeat(500)}`)
    p = await waitList(page)
    assert.equal(p.keyword.length, 100)
    assert.equal(p.noResults, true)
  })

  console.log('商品詳細（本番ビルド）')

  await test('商品カードから詳細へ SPA 遷移し、詳細を表示する', async () => {
    await open(page, `${baseUrl}/`)
    await waitList(page)
    await page.evaluate('window.__noReload = true')
    await page.evaluate(`document.querySelector('.product-card[href="/products/${PYTHON_BOOK.id}"]').click()`)
    const p = await waitDetail(page)
    assert.equal(p.url, `/products/${PYTHON_BOOK.id}`)
    assert.equal(await page.evaluate('window.__noReload === true'), true, 'ページ全体が再読み込みされた')
    assert.equal(p.h1, PYTHON_BOOK.title)
    assert.match(p.price, /^[¥￥]1,800$/)
    assert.equal(p.category, '本')
    assert.ok(p.description.includes('Python の入門書'))
    assert.ok(!p.description.includes('サンプル商品'))
    assert.equal(p.mainImage.tag, 'IMG')
    assert.equal(p.mainImage.alt, `${PYTHON_BOOK.title}の画像`)
    assert.equal(p.thumbs.length, 0)
  })

  await test('購入確認リンクを表示し、お気に入り等の未実装機能のボタンを表示しない', async () => {
    const p = await page.evaluate(READ_DETAIL)
    assert.deepEqual(p.buttons, [])
    assert.equal(await page.evaluate('document.querySelector(".product-detail a")?.pathname'), `/products/${PYTHON_BOOK.id}/purchase`)
    for (const word of ['カートに', 'お気に入り', '出品者に']) assert.ok(!p.text.includes(word), word)
  })

  await test('複数画像はサムネイルで切り替えられる', async () => {
    await open(page, `${baseUrl}/products/${MULTI_IMAGE.id}`)
    let p = await waitDetail(page)
    assert.equal(p.thumbs.length, MULTI_IMAGE.images)
    assert.deepEqual(p.thumbs.map((t) => t.pressed), ['true', 'false', 'false'])
    assert.equal(p.mainImage.alt, `${MULTI_IMAGE.title}の画像（1/3枚目）`)
    const firstSrc = p.mainImage.src
    await page.evaluate(`document.querySelectorAll('.product-gallery-thumb')[1].click()`)
    p = await waitDetail(page, (s) => s.mainImage?.alt?.includes('2/3'))
    assert.notEqual(p.mainImage.src, firstSrc)
    assert.deepEqual(p.thumbs.map((t) => t.pressed), ['false', 'true', 'false'])
  })

  await test('画像がない商品は代替表示（role="img" と「画像なし」）', async () => {
    await open(page, `${baseUrl}/products/${NO_IMAGE.id}`)
    const p = await waitDetail(page)
    assert.equal(p.h1, NO_IMAGE.title)
    assert.equal(p.mainImage.tag, 'DIV')
    assert.equal(p.mainImage.role, 'img')
    assert.ok(p.mainImage.label.includes('画像なし'))
    assert.ok(p.mainImage.text.includes('画像なし'))
    assert.equal(await page.evaluate(`document.querySelectorAll('.product-detail img').length`), 0)
  })

  await test('存在しない商品・不正な ID は「商品が見つかりません」（大文字の UUID は表示できる）', async () => {
    for (const id of [NONEXISTENT_ID, '42', 'not-a-uuid', `${PYTHON_BOOK.id}x`]) {
      await open(page, `${baseUrl}/products/${id}`)
      const p = await waitDetail(page)
      assert.equal(p.h1, '商品が見つかりません', id)
      assert.equal(p.backHref, '/', id)
    }
    await open(page, `${baseUrl}/products/${PYTHON_BOOK.id.toUpperCase()}`)
    const p = await waitDetail(page)
    assert.equal(p.h1, PYTHON_BOOK.title)
  })

  await test('詳細から一覧へ戻ると元の検索条件を復元する', async () => {
    const q = new URLSearchParams({ q: 'ノート', sort: 'price-asc' })
    await open(page, `${baseUrl}/?${q}`)
    await waitList(page)
    await page.evaluate(`document.querySelector('.product-grid .product-card').click()`)
    let d = await waitDetail(page)
    assert.equal(d.backHref, `/?${q}`)
    await clickText(page, 'main a', '商品一覧に戻る')
    const p = await waitList(page)
    assert.equal(p.search, `?${q}`)
    assert.equal(p.keyword, 'ノート')
    assert.equal(p.sort, 'price-asc')
    assert.deepEqual(p.cards.map((c) => c.title), ['方眼ノート 5冊セット', 'ノートパソコンスタンド'])
    // 直接アクセスした詳細からは通常の一覧へ戻る
    await open(page, `${baseUrl}/products/${PYTHON_BOOK.id}`)
    d = await waitDetail(page)
    assert.equal(d.backHref, '/')
    await clickText(page, 'main a', '商品一覧に戻る')
    const home = await waitList(page)
    assert.equal(home.search, '')
    assert.equal(home.cards.length, 12)
  })

  await test('詳細ページの再読み込み（SPA リライト経由）', async () => {
    await open(page, `${baseUrl}/products/${MULTI_IMAGE.id}`)
    await waitDetail(page)
    await page.send('Page.reload', { ignoreCache: true })
    await delay(100)
    const p = await waitDetail(page)
    assert.equal(p.h1, MULTI_IMAGE.title)
  })

  console.log('レスポンシブ・既存ルート（本番ビルド）')

  await test('モバイル幅（375px）で横方向にはみ出さない（一覧・詳細）', async () => {
    try {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true })
      for (const path of ['/', `/products/${MULTI_IMAGE.id}`, `/?q=${'あ'.repeat(100)}`]) {
        await open(page, `${baseUrl}${path}`)
        await waitFor(page, `document.querySelector('main h1')?.textContent ?? ''`, (t) => t !== '')
        const overflow = await page.evaluate(`document.documentElement.scrollWidth - window.innerWidth`)
        assert.ok(overflow <= 0, `${path}: ${overflow}px はみ出している`)
      }
      await open(page, `${baseUrl}/`)
      await waitList(page)
      const columns = await page.evaluate(
        `getComputedStyle(document.querySelector('.product-grid')).gridTemplateColumns.split(' ').length`,
      )
      assert.ok(columns >= 2, `モバイルの列数: ${columns}`)
    } finally {
      await page.send('Emulation.clearDeviceMetricsOverride')
    }
  })

  await test('既存ルートに回帰がない（/dev/health・/products/new・404）', async () => {
    const routes = [
      ['/dev/health', '疎通確認（開発用）'],
      // 商品出品は認証ガードの対象（FE-02 × FE-03 統合後）: Firebase 未設定のこのビルドではログイン画面へ移動する
      ['/products/new', '現在ログイン機能を利用できません', '/login'],
      ['/login', 'ログイン'],
      ['/no-such-page', 'ページが見つかりません'],
    ]
    for (const [path, expected, expectedPath = path] of routes) {
      await open(page, `${baseUrl}${path}`)
      await waitFor(
        page,
        `({ path: location.pathname, text: document.querySelector('main')?.innerText ?? '' })`,
        (p) => p.path === expectedPath && p.text.includes(expected),
      )
      const header = await page.evaluate(`document.querySelector('header nav')?.innerText ?? ''`)
      assert.ok(header.includes('ホーム'), `${path}: ヘッダーが表示されない`)
    }
  })

  await test('ループバック以外への通信（外部画像サービス・本番 API 等）が発生していない', async () => {
    const external = requestedUrls.filter((u) => {
      if (u.startsWith('data:')) return false
      const { hostname } = new URL(u)
      return hostname !== '127.0.0.1'
    })
    assert.deepEqual(external, [])
    assert.ok(requestedUrls.length > 0)
  })

  console.log('ローディング・エラー（Vite dev server + 検証用フィクスチャ）')

  const setScenario = async (scenario) => {
    await open(page, `${fixtureUrl}/no-such-page`) // 同一オリジンのページで sessionStorage を設定する
    await waitFor(page, `document.readyState`, (s) => s === 'complete', 15000)
    await page.evaluate(`sessionStorage.setItem('verify:products-api', ${JSON.stringify(scenario)})`)
  }

  await test('一覧の取得中はローディングを表示し、エラーや 0 件と区別する', async () => {
    await setScenario('loading')
    await open(page, `${fixtureUrl}/`)
    const p = await waitFor(page, READ_LIST, (s) => s.loading !== '', 15000)
    assert.ok(p.loading.includes('商品を読み込み中'), p.loading)
    assert.equal(p.alert, '')
    assert.equal(p.noResults, false)
    assert.equal(p.cards.length, 0)
  })

  await test('一覧の取得失敗はエラーを表示し、生のエラーメッセージを出さない', async () => {
    await setScenario('error')
    await open(page, `${fixtureUrl}/`)
    const p = await waitFor(page, READ_LIST, (s) => s.alert !== '', 15000)
    assert.ok(p.alert.includes('商品一覧を取得できませんでした'))
    assert.ok(p.alert.includes('予期しないエラーが発生しました'))
    assert.ok(!p.text.includes(DIAG_MARKER), '診断文字列が表示されている')
    assert.equal(p.loading, '')
    assert.equal(p.cards.length, 0)
    assert.equal(p.noResults, false)
  })

  await test('一覧の取得失敗から「再試行」で回復する', async () => {
    await setScenario('error-once')
    await open(page, `${fixtureUrl}/?category=${encodeURIComponent('本')}`)
    await waitFor(page, READ_LIST, (s) => s.alert !== '', 15000)
    await clickText(page, 'main [role="alert"] button', '再試行')
    const p = await waitList(page, (s) => s.cards.length === 2)
    assert.equal(p.alert, '')
    assert.equal(p.category, catId('本'))
  })

  await test('詳細の取得中・取得失敗の表示（戻り導線を維持）', async () => {
    await setScenario('loading')
    await open(page, `${fixtureUrl}/products/${PYTHON_BOOK.id}`)
    let p = await waitFor(page, READ_DETAIL, (s) => s.loading !== '', 15000)
    assert.ok(p.loading.includes('商品情報を読み込み中'))
    assert.equal(p.backHref, '/')
    assert.ok(!p.text.includes('商品が見つかりません'))
    await setScenario('error')
    await open(page, `${fixtureUrl}/products/${PYTHON_BOOK.id}`)
    p = await waitFor(page, READ_DETAIL, (s) => s.alert !== '', 15000)
    assert.ok(p.alert.includes('商品情報を取得できませんでした'))
    assert.ok(!p.text.includes(DIAG_MARKER))
    assert.ok(!p.text.includes('商品が見つかりません'), 'エラーを「見つかりません」と表示している')
    assert.equal(p.backHref, '/')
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
