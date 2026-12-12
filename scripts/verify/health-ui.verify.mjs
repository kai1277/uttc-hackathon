// /dev/health 画面の回帰検証（モック API のみ使用。本番のバックエンドには接続しない）。
// 実行: node scripts/verify/health-ui.verify.mjs
//   Chrome の場所は CHROME_PATH で指定できる（既定は macOS の Google Chrome）。
//
// 公開環境と同じ本番ビルドを一時ディレクトリに作り、vite preview で配信して
// headless Chrome を DevTools Protocol（Node 組み込みの WebSocket）で操作する。
// Hook 側ガードの検証のみ、Vite dev server で scripts/verify/fixtures/ のページを配信する。
// 通信はすべてループバック（127.0.0.1）に限定する。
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
import { withIsolatedEnv } from './env.mjs'
import { DIAG_MARKER, startMockApi } from './mock-api.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const chromePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(chromePath)) {
  console.error(`Chrome が見つかりません: ${chromePath}（CHROME_PATH で指定してください）`)
  process.exit(2)
}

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

// ---- ビルドと配信 ---------------------------------------------------------

// 作成したリソースは作成直後に cleanup.defer で解放処理を登録する（初期化途中の失敗でも解放される）
const cleanup = createCleanup()

/** このスクリプトが作成した一時ディレクトリのみを削除対象として登録する */
const tempDir = async (prefix) => {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  // Chrome の補助プロセスが終了間際に書き込む場合があるため、リトライ付きで削除する
  cleanup.defer(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  return dir
}

const closePreview = (server) => new Promise((resolve) => server.httpServer.close(() => resolve()))

async function buildAndPreview(apiBaseUrl) {
  const envDir = await tempDir('verify-env-') // .env.local 等の影響を受けない
  const outDir = await tempDir('verify-dist-')
  // シェルの VITE_*（VITE_FIREBASE_* 等）も持ち込まない
  await withIsolatedEnv({ VITE_API_BASE_URL: apiBaseUrl }, () =>
    build({ root, envDir, logLevel: 'error', build: { outDir, emptyOutDir: true } }),
  )
  const port = await freePort()
  const server = await preview({
    root,
    envDir,
    logLevel: 'error',
    build: { outDir },
    preview: { port, strictPort: true, host: '127.0.0.1' },
  })
  cleanup.defer(() => closePreview(server))
  return { baseUrl: `http://127.0.0.1:${port}` }
}

/** API 未設定の Vite dev server（Hook 側ガード検証用のフィクスチャを配信する） */
async function startUnconfiguredDevServer() {
  // dev server は起動後も process.env を参照しうるため、スクリプトの実行中は VITE_* を外したままにする
  for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key]
  const envDir = await tempDir('verify-env-')
  const cacheDir = await tempDir('verify-vite-cache-') // 作業ツリーの node_modules/.vite を使わない
  const port = await freePort()
  const server = await createServer({
    root,
    envDir,
    cacheDir,
    logLevel: 'error',
    server: { port, strictPort: true, host: '127.0.0.1', hmr: false },
  })
  cleanup.defer(() => server.close())
  await server.listen()
  return { baseUrl: `http://127.0.0.1:${port}` }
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
  // 接続に失敗しても Chrome を終了させる（終了を待ってから user-data-dir を削除する）
  cleanup.defer(async () => {
    if (proc.exitCode === null && proc.signalCode === null) {
      const exited = new Promise((resolve) => proc.once('exit', resolve))
      proc.kill()
      await Promise.race([exited, delay(3000)])
    }
    await delay(300) // 補助プロセスの終了待ち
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
  // 接続できた場合は Browser.close で正常終了させる（補助プロセスも含めて終了させるため）
  cleanup.defer(async () => {
    if (ws.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }))
    await Promise.race([new Promise((resolve) => proc.once('exit', resolve)), delay(3000)])
  })
  let nextId = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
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
    if (exceptionDetails) throw new Error(exceptionDetails.text)
    return result.value
  }

  return { send, evaluate }
}

// ---- 画面の読み取り --------------------------------------------------------

const READ_CHECKS = `[...document.querySelectorAll('.checks li')].map((li) => ({
  state: li.dataset.state,
  label: li.querySelector('.state')?.textContent ?? '',
  message: li.querySelector('.detail')?.textContent ?? '',
}))`

async function readPage(page) {
  return page.evaluate(`({
    checks: ${READ_CHECKS},
    text: document.body.innerText,
    buttonDisabled: document.querySelector('.card button')?.disabled ?? null,
  })`)
}

/** 条件を満たすまで待つ（predicate はページ状態を受け取る Node 側の関数） */
async function waitFor(page, predicate, timeout = 8000) {
  const start = Date.now()
  let last
  while (Date.now() - start < timeout) {
    last = await readPage(page)
    if (last.checks.length > 0 && predicate(last)) return last
    await delay(50)
  }
  throw new Error(`タイムアウト。最後の状態: ${JSON.stringify(last?.checks)}`)
}

const allIn = (states) => (p) => p.checks.every((c) => states.includes(c.state))
const settled = allIn(['ok', 'ng', 'skipped'])

async function open(page, url) {
  await page.send('Page.navigate', { url })
  await delay(100)
}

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

const assertNoDiagnostics = (p) =>
  assert.ok(!p.text.includes(DIAG_MARKER), '診断文字列が画面に表示されている')

const ONLINE = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }
const OFFLINE = { ...ONLINE, offline: true }

try {
  const mock = await startMockApi()
  cleanup.defer(() => mock.close())
  const configured = await buildAndPreview(mock.url)
  const unconfigured = await buildAndPreview(undefined)
  const devServer = await startUnconfiguredDevServer()
  const page = await launchChrome()
  await page.send('Page.enable')
  await page.send('Network.enable')

  const healthUrl = `${configured.baseUrl}/dev/health`
  console.log('/dev/health（本番ビルド）')

  const expectations = [
    ['normal', '正常な 200', ['ok', 'ok', 'ok'], null],
    ['no-fields', '200 で detail/status なし', ['ok', 'ok', 'ok'], null],
    ['ok-true', '200 で {"ok":true}', ['ok', 'ok', 'ok'], null],
    ['no-content', '204 No Content', ['ok', 'ok', 'ok'], null],
    ['http-error', 'HTTP エラー（404 / 500 / 503）', ['ng', 'ng', 'ng'], ['HTTP 404', 'HTTP 500', 'HTTP 503']],
    ['backend-ng', 'バックエンド契約の失敗（503 + status:"ng"）', ['ng', 'ng', 'ng'], ['HTTP 503']],
    ['reported-ng', '200 で status:"ng"', ['ng', 'ng', 'ng'], ['サーバーが異常を報告しました']],
    ['broken-json', '壊れた JSON', ['ng', 'ng', 'ng'], ['応答形式が不正']],
    ['non-json', '予期しない非 JSON', ['ng', 'ng', 'ng'], ['応答形式が不正']],
    ['network-error', 'ネットワークエラー', ['ng', 'ng', 'ng'], ['接続できませんでした']],
  ]
  for (const [scenario, title, states, messages] of expectations) {
    await test(`${title} → ${states[0].toUpperCase()}、診断文字列を表示しない`, async () => {
      mock.setScenario(scenario)
      await open(page, healthUrl)
      const p = await waitFor(page, settled)
      assert.deepEqual(p.checks.map((c) => c.state), states)
      if (messages) {
        // messages が 3 件なら行ごと、1 件なら全行に同じ文言を期待する
        p.checks.forEach((c, i) => {
          const expected = messages.length === 3 ? messages[i] : messages[0]
          assert.ok(c.message.includes(expected), `「${expected}」が表示されていない: ${c.message}`)
        })
      } else {
        // 本番ビルドではバックエンドの補足情報（detail）を表示しない
        assert.ok(p.checks.every((c) => c.message === ''), `補足情報が表示されている: ${JSON.stringify(p.checks)}`)
      }
      assertNoDiagnostics(p)
    })
  }

  // 確定したバックエンド契約（BE-01-H）での表示。Gemini は設定状態の確認として表示し、実推論の成功を示す文言を出さない
  const READ_LABELS = `[...document.querySelectorAll('.checks li .label')].map((el) => el.innerText)`
  const INFERENCE_SUCCESS_WORDING = [
    'AI (Gemini API',
    'Gemini API へ',
    '各サービスと通信できている',
    '推論に成功',
    '推論が成功',
    '生成に成功',
  ]
  const CONFIRMED_DETAILS = ['Database available', 'Database unavailable', 'Gemini configured', 'Gemini not configured']
  const assertConfirmedContractView = async (p) => {
    const labels = await page.evaluate(READ_LABELS)
    assert.equal(labels.length, 3)
    assert.ok(labels[2].includes('Gemini設定確認'), `Gemini 行の表示名: ${labels[2]}`)
    assert.ok(labels[2].includes('設定状態のみ確認します。実際のAI推論の動作確認ではありません。'))
    for (const w of INFERENCE_SUCCESS_WORDING) assert.ok(!p.text.includes(w), `実推論の成功を示す文言: ${w}`)
    // 本番ビルドではバックエンドの detail（契約の固定文言も含む）を表示しない
    for (const d of CONFIRMED_DETAILS) assert.ok(!p.text.includes(d), `detail が表示されている: ${d}`)
  }

  await test('確定契約 200（DB 利用可能・Gemini 設定済み）→ OK、Gemini は設定確認として表示', async () => {
    mock.setScenario('confirmed-ok')
    await open(page, healthUrl)
    const p = await waitFor(page, settled)
    assert.deepEqual(p.checks.map((c) => c.state), ['ok', 'ok', 'ok'])
    assert.ok(p.checks.every((c) => c.message === ''), JSON.stringify(p.checks))
    await assertConfirmedContractView(p)
  })

  await test('確定契約 503（DB 利用不可・Gemini 未設定）→ NG（HTTP 503）、detail を表示しない', async () => {
    mock.setScenario('confirmed-ng')
    await open(page, healthUrl)
    const p = await waitFor(page, settled)
    assert.deepEqual(p.checks.map((c) => c.state), ['ok', 'ng', 'ng'])
    assert.ok(p.checks.slice(1).every((c) => c.message.includes('HTTP 503')), JSON.stringify(p.checks))
    await assertConfirmedContractView(p)
  })

  await test('/dev/health への直接アクセスと再読み込み（SPA リライト経由）', async () => {
    mock.setScenario('normal')
    await open(page, healthUrl)
    await waitFor(page, allIn(['ok']))
    const before = mock.requests.length
    await page.send('Page.reload', { ignoreCache: true })
    await delay(100)
    const p = await waitFor(page, allIn(['ok']))
    assert.ok(p.text.includes('疎通確認（開発用）'))
    assert.equal(mock.requests.length - before, 3, '再読み込みで 3 件のチェックが再実行されること')
  })

  await test('既存ルートの表示（直接アクセス）', async () => {
    // ログイン必須の画面（出品・マイページ・取引）は、Firebase 未設定のこのビルドではログイン画面へ移動する（FE-02）
    const AUTH_UNAVAILABLE = '現在ログイン機能を利用できません'
    const routes = [
      ['/', '商品一覧'],
      // 商品詳細（FE-03）: モックの商品 ID は詳細を表示し、UUID でない ID は「見つかりません」を表示する
      ['/products/0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01', 'Python入門 教科書'],
      ['/products/42', '商品が見つかりません'],
      // 商品出品も認証ガードの対象（FE-02 × FE-03 統合後）: 未ログインではログイン画面へ移動する
      ['/products/new', AUTH_UNAVAILABLE, '/login'],
      ['/login', 'ログイン'],
      ['/register', 'ユーザー登録'],
      ['/mypage', AUTH_UNAVAILABLE],
      ['/transactions/7', AUTH_UNAVAILABLE],
      ['/no-such-page', 'ページが見つかりません'],
    ]
    for (const [path, expected, expectedPath] of routes) {
      await open(page, `${configured.baseUrl}${path}`)
      const start = Date.now()
      let text = ''
      while (Date.now() - start < 5000) {
        text = await page.evaluate(`document.querySelector('main')?.innerText ?? ''`)
        if (text.includes(expected)) break
        await delay(50)
      }
      assert.ok(text.includes(expected), `${path}: 「${expected}」が表示されない`)
      if (expectedPath) {
        assert.equal(await page.evaluate('location.pathname'), expectedPath, `${path}: 遷移先のパス`)
      }
      const header = await page.evaluate(`document.querySelector('header nav')?.innerText ?? ''`)
      assert.ok(header.includes('疎通確認'), `${path}: ヘッダーが表示されない`)
    }
  })

  await test('通信中は「確認中…」と表示する', async () => {
    mock.setScenario('slow')
    await open(page, healthUrl)
    const p = await waitFor(page, allIn(['loading']))
    assert.ok(p.checks.every((c) => c.label === '確認中…'))
    assert.equal(p.buttonDisabled, true)
    await waitFor(page, allIn(['ok']))
  })

  await test('リクエストのキャンセル（画面遷移）を NG と表示しない', async () => {
    mock.setScenario('slow')
    const before = mock.requests.length
    await open(page, healthUrl)
    await waitFor(page, allIn(['loading']))
    // SPA 内で別画面へ遷移 → クエリのオブザーバーがいなくなり、TanStack Query が通信を中断する
    await page.evaluate(`document.querySelector('a[href="/"]').click()`)
    await delay(300)
    const aborted = mock.requests.slice(before).filter((r) => r.aborted)
    assert.equal(aborted.length, 3, `中断されたリクエスト数: ${aborted.length}`)
    // 疎通確認画面に戻る → 中断はエラーとして残らず、再取得して OK になる
    await page.evaluate(`document.querySelector('a[href="/dev/health"]').click()`)
    const seen = new Set()
    await waitFor(page, (p) => {
      p.checks.forEach((c) => seen.add(c.state))
      return allIn(['ok'])(p)
    })
    assert.ok(!seen.has('ng'), `途中で NG が表示された: ${[...seen]}`)
  })

  await test('オフライン時は「接続待ち」と表示し、通信中と区別する', async () => {
    mock.setScenario('normal')
    await open(page, healthUrl)
    await waitFor(page, allIn(['ok']))
    try {
      await page.send('Network.emulateNetworkConditions', OFFLINE)
      const onLine = await page.evaluate('navigator.onLine')
      assert.equal(onLine, false, 'navigator.onLine が false にならない')
      const before = mock.requests.length
      await page.evaluate(`document.querySelector('.card button').click()`)
      const p = await waitFor(page, allIn(['paused']))
      assert.ok(p.checks.every((c) => c.label === '接続待ち'))
      assert.ok(!p.checks.some((c) => c.label === '確認中…'))
      assert.equal(mock.requests.length, before, 'オフライン中にリクエストが送られた')
    } finally {
      // 失敗時も後続のケースに影響しないよう、必ずオンラインに戻す
      await page.send('Network.emulateNetworkConditions', ONLINE)
    }
    // オンライン復帰で自動的に再開する
    await waitFor(page, allIn(['ok']))
  })

  console.log('/dev/health（VITE_API_BASE_URL 未設定の本番ビルド）')

  await test('API 未設定: 「未設定」表示、再チェックボタン無効、強制クリックでも通信しない', async () => {
    const before = mock.requests.length
    await open(page, `${unconfigured.baseUrl}/dev/health`)
    let p = await waitFor(page, allIn(['skipped']))
    assert.equal(p.buttonDisabled, true)
    // disabled を外してクリックしても表示は変わらず、通信も発生しない。
    // ※ api-client も通信前に ApiConfigError になるため、これだけでは Hook 側ガードを保証できない（次のケースで直接検証する）
    await page.evaluate(`(() => { const b = document.querySelector('.card button'); b.disabled = false; b.click() })()`)
    await delay(300)
    p = await readPage(page)
    assert.ok(allIn(['skipped'])(p), JSON.stringify(p.checks))
    assert.ok(p.text.includes('API: (未設定)'))
    assert.equal(mock.requests.length, before)
  })

  await test('API 未設定: Hook 側ガードにより refetchAll で queryFn が実行されない（QueryCache を直接観測）', async () => {
    await open(page, `${devServer.baseUrl}/scripts/verify/fixtures/hook-guard.html`)
    const start = Date.now()
    while (!(await page.evaluate('Boolean(window.__verify)'))) {
      if (Date.now() - start > 15000) throw new Error('フィクスチャが読み込まれない')
      await delay(100)
    }
    assert.equal(await page.evaluate('window.__verify.canRefetch'), false)
    const before = await page.evaluate('window.__verify.queryStates()')
    assert.equal(before.length, 3)
    await page.evaluate('window.__verify.refetchAll()')
    await delay(500)
    const after = await page.evaluate('window.__verify.queryStates()')
    // ガードが無いと queryFn が実行され、ApiConfigError で status: error / errorUpdateCount: 1 になる
    for (const q of after) {
      assert.deepEqual(
        q,
        { status: 'pending', fetchStatus: 'idle', dataUpdateCount: 0, errorUpdateCount: 0, fetchFailureCount: 0 },
        `queryFn が実行された: ${JSON.stringify(after)}`,
      )
    }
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
