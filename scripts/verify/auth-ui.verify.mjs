// 認証画面・認証ガード・ヘッダー・セッション切替の UI 回帰検証（FE-02）。
// 実行: node scripts/verify/auth-ui.verify.mjs
//   Chrome の場所は CHROME_PATH で指定できる（既定は macOS の Google Chrome）。
//
// 本番ビルドを一時ディレクトリに作り、vite preview で配信して headless Chrome を DevTools Protocol で操作する。
// - フェイク版: Vite プラグインで firebase-adapter.ts を fixtures/fake-firebase-adapter.ts に差し替えたビルド
// - Firebase 未設定版: 実際の firebase-adapter.ts（VITE_FIREBASE_* なし）
// - 実 SDK 版: 実際の Firebase SDK にダミー設定を渡したビルド。外部への通信は Chrome で遮断し、発生しないことを確認する
// - 本番ビルド: フェイク・検証用フィクスチャ・不要な Firebase 製品が含まれないことを確認する
// 通信はループバック（127.0.0.1）のみ。実際の Firebase・本番 API には接続しない。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, preview } from 'vite'
import { createCleanup } from './cleanup.mjs'
import { withIsolatedEnv } from './env.mjs'
import { DIAG_MARKER, startMockApi } from './mock-api.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const realAdapterPath = join(root, 'src/features/auth/lib/firebase-adapter.ts')
const fakeAdapterPath = join(root, 'scripts/verify/fixtures/fake-firebase-adapter.ts')
const FAKE_MARKERS = ['FAKE-AUTH-ADAPTER-9c1e', '__fakeAuth', 'fake-auth:', 'alice-password']
const chromePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(chromePath)) {
  console.error(`Chrome が見つかりません: ${chromePath}（CHROME_PATH で指定してください）`)
  process.exit(2)
}

const DUMMY_FIREBASE = {
  VITE_FIREBASE_API_KEY: 'verify-dummy-api-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'verify-dummy.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'verify-dummy',
  VITE_FIREBASE_APP_ID: '1:000000000000:web:verifydummy',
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

const cleanup = createCleanup()

const tempDir = async (prefix) => {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  cleanup.defer(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  return dir
}

/** 検証ビルド専用: 実際の firebase-adapter.ts の解決結果をフェイクに差し替える */
const fakeAdapterPlugin = () => ({
  name: 'verify-fake-firebase-adapter',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!source.includes('firebase-adapter')) return null
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
    return resolved && resolved.id.split('?')[0] === realAdapterPath ? fakeAdapterPath : null
  },
})

async function buildApp({ apiBaseUrl, firebase = null, fakeAdapter = false }) {
  const envDir = await tempDir('verify-env-') // .env.local 等の影響を受けない
  const outDir = await tempDir('verify-dist-')
  // シェルの VITE_* は持ち込まず、指定した値だけでビルドする
  const output = await withIsolatedEnv({ VITE_API_BASE_URL: apiBaseUrl, ...(firebase ?? {}) }, () =>
    build({
      root,
      envDir,
      logLevel: 'error',
      // テストビルドだけでループバックを有効化
 define:fakeAdapter?{'import.meta.env.DEV':'true'}:{},
 plugins: fakeAdapter ? [fakeAdapterPlugin()] : [],
      build: { outDir, emptyOutDir: true },
    }),
  )
  return { envDir, outDir, output: Array.isArray(output) ? output : [output] }
}

const closePreview = (server) => new Promise((resolve) => server.httpServer.close(() => resolve()))

async function serve({ envDir, outDir }) {
  const port = await freePort()
  const server = await preview({
    root,
    envDir,
    logLevel: 'error',
    build: { outDir },
    preview: { port, strictPort: true, host: '127.0.0.1' },
  })
  cleanup.defer(() => closePreview(server))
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
  const eventHandlers = new Map()
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    } else if (msg.method) {
      eventHandlers.get(msg.method)?.(msg.params)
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
  const on = (method, handler) => eventHandlers.set(method, handler)
  return { send, evaluate, on }
}

// ---- ページ操作 ------------------------------------------------------------

const READ_STATE = `({
  path: location.pathname + location.search + location.hash,
  origin: location.origin,
  main: document.querySelector('main')?.innerText ?? '',
  header: document.querySelector('header')?.innerText ?? '',
  body: document.body.innerText,
  hasForm: Boolean(document.querySelector('form.auth-form')),
  alert: [...document.querySelectorAll('main [role="alert"]')].map((el) => el.innerText).join(' | '),
  submitDisabled: document.querySelector('form.auth-form button[type="submit"]')?.disabled ?? null,
})`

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
  const mock = await startMockApi()
  cleanup.defer(() => mock.close())

  const fakeBuild = await buildApp({ apiBaseUrl: mock.url, fakeAdapter: true })
  const unconfiguredBuild = await buildApp({ apiBaseUrl: mock.url })
  const realSdkBuild = await buildApp({ apiBaseUrl: mock.url, firebase: DUMMY_FIREBASE })
  const fakeUrl = await serve(fakeBuild)
  const unconfiguredUrl = await serve(unconfiguredBuild)
  const realSdkUrl = await serve(realSdkBuild)

  const page = await launchChrome()
  await page.send('Page.enable')
  await page.send('Network.enable')

  const read = () => page.evaluate(READ_STATE)
  async function waitFor(predicate, message = '条件', timeout = 8000) {
    const start = Date.now()
    let last
    while (Date.now() - start < timeout) {
      try {
        last = await read()
        if (predicate(last)) return last
      } catch {
        // 遷移中
      }
      await delay(50)
    }
    throw new Error(`タイムアウト（${message}）。最後の状態: ${JSON.stringify(last)}`)
  }
  async function open(url) {
    await page.send('Page.navigate', { url })
    await delay(100)
  }
  /** フェイク版の初期状態に戻す（ログアウト・遅延なし） */
  async function resetFake(settings = {}) {
    await open(`${fakeUrl}/no-such-page-reset`)
    await waitFor((s) => s.main.includes('ページが見つかりません'), 'リセット用ページ')
    await page.evaluate(
      `(() => { localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(settings)})) localStorage.setItem(k, String(v)) })()`,
    )
  }
  const setInput = (name, value) =>
    page.evaluate(`(() => {
      const el = document.querySelector('form.auth-form input[name=${JSON.stringify(name)}]')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(el, ${JSON.stringify(value)})
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  const submit = () => page.evaluate(`document.querySelector('form.auth-form button[type="submit"]').click()`)
  async function login(email, password) {
    await waitFor((s) => s.hasForm && s.submitDisabled === false, 'ログインフォーム')
    await setInput('email', email)
    await setInput('password', password)
    await submit()
  }
  const fakeCalls = () => page.evaluate('({ ...window.__fakeAuth.calls })')
  const assertNoRawError = (s) => {
    for (const raw of [DIAG_MARKER, 'auth/', 'Firebase', 'FAKE-AUTH']) {
      assert.ok(!s.body.includes(raw), `生のエラー情報が表示されている: ${raw}`)
    }
  }

  const PROTECTED_TEXT = 'マイページ'
  console.log('認証ガードと初期化（フェイクの認証基盤）')

  await test('検証ビルドでフェイクの認証基盤に差し替わっている（前提）', async () => {
    await resetFake()
    assert.equal(await page.evaluate('window.__fakeAuth?.marker'), 'FAKE-AUTH-ADAPTER-9c1e')
  })

  await test('初期化中: 保護画面でリダイレクトせず「確認中」を表示、ヘッダーに未ログイン表示を出さない → 確定後にログイン画面へ', async () => {
    await resetFake({ 'fake-auth:init-delay': 1500 })
    await open(`${fakeUrl}/mypage`)
    const s = await waitFor((x) => x.main.includes('ログイン状態を確認しています'), '確認中の表示')
    assert.equal(s.path, '/mypage')
    assert.ok(!s.main.includes(PROTECTED_TEXT), '保護コンテンツが表示された')
    assert.ok(!s.header.includes('ログイン') && !s.header.includes('ログアウト'), `ヘッダー: ${s.header}`)
    await delay(500)
    assert.equal((await read()).path, '/mypage', '初期化中にリダイレクトした')
    await waitFor((x) => x.path === '/login' && x.hasForm, 'ログイン画面')
  })

  await test('未ログインで /mypage → /login、ログイン後に /mypage へ戻る（ヘッダーにメールアドレスとログアウト）', async () => {
    await resetFake()
    await open(`${fakeUrl}/mypage`)
    await waitFor((s) => s.path === '/login', 'ログイン画面へのリダイレクト')
    await login('alice@example.com', 'alice-password')
    const s = await waitFor((x) => x.path === '/mypage' && x.main.includes('マイページ'), 'マイページ')
    assert.ok(s.header.includes('alice@example.com') && s.header.includes('ログアウト'), s.header)
    assert.ok(!s.header.includes('新規登録'))
  })

  await test('/products/new・/transactions/:id も保護され、クエリ・ハッシュを含めて元の画面に戻る', async () => {
    await resetFake()
    await open(`${fakeUrl}/products/new`)
    await waitFor((s) => s.path === '/login', '/products/new のガード')
    await open(`${fakeUrl}/products/0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01/purchase`)
    await waitFor((s) => s.path === '/login' && s.hasForm, '購入確認のガード')
    await open(`${fakeUrl}/transactions/7?tab=chat#latest`)
    await waitFor((s) => s.path === '/login', '/transactions のガード')
    await login('alice@example.com', 'alice-password')
    const s = await waitFor((x) => x.path === '/transactions/7?tab=chat#latest', '戻り先')
    assert.ok(s.main.includes('取引が見つかりません'))
  })

  const badFroms = [
    '//evil.example/x',
    'https://evil.example/',
    '/\\evil.example',
    '/\t/evil.example',
    'javascript:alert(1)',
    '/login',
    '/x/..//example.invalid',
    '/LOGIN/',
  ]
  /** history.state.usr（React Router の location.state）に戻り先を書き込んで再読み込みし、ログインする */
  async function loginWithInjectedFrom(from) {
    await resetFake()
    await open(`${fakeUrl}/login`)
    await waitFor((s) => s.hasForm, 'ログイン画面')
    await page.evaluate(`history.replaceState({ usr: { from: ${JSON.stringify(from)} }, key: 'verify', idx: 0 }, '', '/login')`)
    await page.send('Page.reload', {})
    await delay(100)
    await login('alice@example.com', 'alice-password')
  }

  await test('（陽性対照）同じ方法で書き込んだ安全な戻り先は採用される', async () => {
    await loginWithInjectedFrom('/transactions/9?x=1')
    await waitFor((s) => s.path === '/transactions/9?x=1', '書き込んだ戻り先への遷移')
  })

  await test(`不正な戻り先（${badFroms.length} 種）は採用せずホームへ（外部オリジンへ移動しない）`, async () => {
    for (const from of badFroms) {
      await loginWithInjectedFrom(from)
      const s = await waitFor((x) => x.path !== '/login' && x.main.includes('商品一覧'), `ホームへの遷移（${JSON.stringify(from)}）`)
      assert.equal(s.origin, fakeUrl, `${JSON.stringify(from)}: 外部オリジンへ移動した`)
      assert.equal(s.path, '/', `${JSON.stringify(from)}: ${s.path}`)
    }
  })

  await test('ログイン済み: 再読み込みでログインを維持し、/login・/register はホームへ移動', async () => {
    await resetFake()
    await open(`${fakeUrl}/login`)
    await login('bob@example.com', 'bob-password')
    await waitFor((s) => s.path === '/' && s.header.includes('bob@example.com'), 'ログイン後のホーム')
    await page.send('Page.reload', {})
    await delay(100)
    await waitFor((s) => s.header.includes('bob@example.com'), '再読み込み後もログイン中')
    for (const p of ['/login', '/register']) {
      await open(`${fakeUrl}${p}`)
      await waitFor((s) => s.path === '/' && !s.hasForm, `${p} からの移動`)
    }
  })

  await test('ログアウト: ログイン画面へ移動、ヘッダーが未ログイン表示に戻り、保護画面はログイン画面へ', async () => {
    await resetFake()
    await open(`${fakeUrl}/mypage`)
    await login('alice@example.com', 'alice-password')
    await waitFor((s) => s.path === '/mypage', 'マイページ')
    await page.evaluate(`[...document.querySelectorAll('header button')].find((b) => b.innerText === 'ログアウト').click()`)
    const s = await waitFor((x) => x.path === '/login' && x.hasForm, 'ログアウト後のログイン画面')
    assert.ok(s.header.includes('ログイン') && s.header.includes('新規登録') && !s.header.includes('alice'), s.header)
    assert.equal((await fakeCalls()).signOut, 1)
    await open(`${fakeUrl}/mypage`)
    await waitFor((x) => x.path === '/login', 'ログアウト後のガード')
  })

  const clickHeaderButton = (label) =>
    page.evaluate(`[...document.querySelectorAll('header button')].find((b) => b.innerText === ${JSON.stringify(label)}).click()`)

  await test('ログアウト処理中: 保護画面の内容を隠して「ログアウトしています」を表示し、ログアウト操作を重ねない → 完了後にログイン画面へ', async () => {
    await resetFake({ 'fake-auth:signout-delay': 1500 })
    await open(`${fakeUrl}/mypage`)
    await login('alice@example.com', 'alice-password')
    await waitFor((s) => s.path === '/mypage' && s.main.includes(PROTECTED_TEXT), 'マイページ')
    await clickHeaderButton('ログアウト')
    const s = await waitFor((x) => x.main.includes('ログアウトしています'), 'ログアウト処理中の表示')
    assert.equal(s.path, '/mypage', '処理中にリダイレクトした')
    assert.ok(!s.main.includes(PROTECTED_TEXT), '処理中に保護コンテンツが表示されている')
    assert.ok(!s.header.includes('alice@example.com'), `処理中にユーザーを表示している: ${s.header}`)
    assert.ok(s.header.includes('ログアウトしています'), s.header)
    assert.equal(await page.evaluate(`[...document.querySelectorAll('header button')].length`), 0, 'ヘッダーにボタンが残っている')
    await waitFor((x) => x.path === '/login' && x.hasForm, 'ログアウト後のログイン画面')
    assert.equal((await fakeCalls()).signOut, 1)
  })

  await test('ログアウト失敗: 固定文言を表示し、保護画面は停止したまま（旧セッションを復活させない）→ 再試行で成功', async () => {
    await resetFake()
    await open(`${fakeUrl}/mypage`)
    await login('alice@example.com', 'alice-password')
    await waitFor((s) => s.path === '/mypage' && s.main.includes(PROTECTED_TEXT), 'マイページ')
    await page.evaluate(`localStorage.setItem('fake-auth:signout-fail', '1')`)
    await clickHeaderButton('ログアウト')
    let s = await waitFor((x) => x.alert.includes('ログアウトに失敗しました'), 'ログアウト失敗の表示')
    assert.ok(s.alert.includes('ログインが必要な機能は停止しています'), s.alert)
    assert.ok(!s.main.includes(PROTECTED_TEXT), '失敗後に保護コンテンツが表示された')
    assert.ok(!s.header.includes('alice@example.com'), `失敗後にユーザーを表示している: ${s.header}`)
    assert.ok(s.header.includes('ログアウトに失敗しました'), s.header)
    assertNoRawError(s)
    // 他の保護画面・ログイン画面へ移動しても、旧セッションでは表示しない
    await page.evaluate(`history.pushState({}, '', '/products/new'); dispatchEvent(new PopStateEvent('popstate'))`)
    s = await waitFor((x) => x.path === '/products/new' && x.alert.includes('ログアウトに失敗しました'), '別の保護画面')
    assert.ok(!s.main.includes(PROTECTED_TEXT))
    await page.evaluate(`history.pushState({}, '', '/login'); dispatchEvent(new PopStateEvent('popstate'))`)
    s = await waitFor((x) => x.path === '/login' && x.alert.includes('ログアウトに失敗しました'), 'ログイン画面')
    assert.ok(!s.hasForm, '失敗中にログインフォームを表示した')
    // 再試行（失敗が続く場合も固定文言）
    await page.evaluate(`document.querySelector('[data-auth-notice="sign-out-failed"] button').click()`)
    s = await waitFor((x) => x.alert.includes('サーバーに接続できませんでした'), '再試行の失敗')
    assertNoRawError(s)
    // 再試行で成功
    await page.evaluate(`localStorage.removeItem('fake-auth:signout-fail')`)
    await page.evaluate(`document.querySelector('[data-auth-notice="sign-out-failed"] button').click()`)
    s = await waitFor((x) => x.hasForm && !x.alert.includes('ログアウトに失敗しました'), '再試行の成功')
    assert.ok(s.header.includes('ログイン') && s.header.includes('新規登録') && !s.header.includes('alice'), s.header)
    assert.equal((await fakeCalls()).signOut, 3)
    await open(`${fakeUrl}/mypage`)
    await waitFor((x) => x.path === '/login', 'ログアウト後のガード')
  })

  await test('保護画面の表示中に他タブでユーザー切替・ログアウト: 表示ユーザーが切り替わり、ログアウトでログイン画面へ', async () => {
    await resetFake()
    await open(`${fakeUrl}/mypage`)
    await login('alice@example.com', 'alice-password')
    await waitFor((s) => s.path === '/mypage', 'マイページ')
    await page.evaluate(`window.__fakeAuth.external('uid-bob')`)
    let s = await waitFor((x) => x.header.includes('bob@example.com'), 'B への切替')
    assert.equal(s.path, '/mypage')
    assert.ok(!s.header.includes('alice'))
    await page.evaluate(`window.__fakeAuth.external(null)`)
    s = await waitFor((x) => x.path === '/login', '他タブでのログアウト')
  })

  console.log('ログイン・登録フォーム')

  await test('ログイン失敗（パスワード違い・未登録）: 同じ固定文言、パスワード欄を空にし、生のエラーを出さない', async () => {
    await resetFake()
    await open(`${fakeUrl}/login`)
    const texts = []
    for (const [email, password] of [['alice@example.com', 'wrong-password'], ['nobody@example.com', 'whatever-pass']]) {
      await login(email, password)
      const s = await waitFor((x) => x.alert !== '' && x.submitDisabled === false, 'エラー表示')
      texts.push(s.alert)
      assertNoRawError(s)
      assert.ok(!s.alert.includes(email), 'エラー文言に入力値が含まれている')
      assert.equal(await page.evaluate(`document.querySelector('input[name="password"]').value`), '')
    }
    assert.equal(texts[0], texts[1])
    assert.equal(texts[0], 'メールアドレスまたはパスワードが正しくありません')
  })

  await test('通信失敗・試行回数超過・未知のエラー: それぞれ固定文言', async () => {
    await resetFake()
    await open(`${fakeUrl}/login`)
    for (const [email, expected] of [
      ['network@example.com', 'サーバーに接続できませんでした'],
      ['locked@example.com', '試行回数が上限'],
      ['raw@example.com', 'ログインに失敗しました'],
    ]) {
      await login(email, 'some-password')
      const s = await waitFor((x) => x.alert.includes(expected), expected)
      assertNoRawError(s)
    }
  })

  await test('二重送信の防止: 送信中はボタンを無効化し、submit を重ねても signIn は 1 回', async () => {
    await resetFake({ 'fake-auth:op-delay': 800 })
    await open(`${fakeUrl}/login`)
    await waitFor((s) => s.hasForm, 'ログイン画面')
    await setInput('email', 'alice@example.com')
    await setInput('password', 'alice-password')
    await page.evaluate(`(() => {
      const form = document.querySelector('form.auth-form')
      for (let i = 0; i < 3; i++) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })()`)
    const s = await waitFor((x) => x.submitDisabled === true, '送信中')
    assert.ok(s.main.includes('ログイン中'))
    await waitFor((x) => x.path === '/', 'ログイン完了')
    assert.equal((await fakeCalls()).signIn, 1)
  })

  await test('入力チェック: 不正な入力では認証基盤を呼ばない（ログイン・登録）', async () => {
    await resetFake()
    await open(`${fakeUrl}/login`)
    await login('', 'x')
    await waitFor((s) => s.alert.includes('メールアドレスを入力してください'), '空のメールアドレス')
    await login('not-an-email', 'x')
    await waitFor((s) => s.alert.includes('形式が正しくありません'), '形式不正')
    await open(`${fakeUrl}/register`)
    await waitFor((s) => s.hasForm, '登録画面')
    for (const [pw, confirm, expected] of [['12345', '12345', '6 文字以上'], ['123456', '654321', '一致しません']]) {
      await setInput('email', 'new@example.com')
      await setInput('password', pw)
      await setInput('passwordConfirm', confirm)
      await submit()
      await waitFor((s) => s.alert.includes(expected), expected)
    }
    const calls = await fakeCalls()
    assert.equal(calls.signIn + calls.signUp, 0)
    assert.equal(await page.evaluate(`document.querySelector('input[name="password"]').type`), 'password')
  })

  await test('登録: 既存のメールアドレスは存在を断定しない固定文言、新規はログイン状態になりホームへ', async () => {
    await resetFake()
    await open(`${fakeUrl}/register`)
    await waitFor((s) => s.hasForm, '登録画面')
    const fill = async (email) => {
      await setInput('email', email)
      await setInput('password', 'new-password-1')
      await setInput('passwordConfirm', 'new-password-1')
      await submit()
    }
    await fill('alice@example.com')
    let s = await waitFor((x) => x.alert.includes('このメールアドレスでは登録できませんでした'), '既存アドレス')
    assert.ok(s.alert.includes('ログインしてください'), s.alert)
    assert.ok(!s.alert.includes('既に登録されています'), 'アカウントの存在を断定している')
    assertNoRawError(s)
    await fill('carol@example.com')
    s = await waitFor((x) => x.path === '/' && x.header.includes('carol@example.com'), '登録後のホーム')
  })

  await test('ログイン画面から登録画面へ移っても、検証済みの戻り先を引き継ぐ', async () => {
    await resetFake()
    await open(`${fakeUrl}/mypage`)
    await waitFor((s) => s.path === '/login' && s.hasForm, 'ログイン画面')
    await page.evaluate(`[...document.querySelectorAll('main a')].find((a) => a.innerText === '新規登録').click()`)
    await waitFor((s) => s.path === '/register' && s.hasForm, '登録画面')
    await setInput('email', 'dave@example.com')
    await setInput('password', 'dave-password')
    await setInput('passwordConfirm', 'dave-password')
    await submit()
    await waitFor((s) => s.path === '/mypage', '登録後に元の画面へ')
  })

  console.log('認証と商品閲覧の共存（フェイクの認証基盤）')

  await test('商品一覧・詳細はセッション変更（ログイン・ユーザー切替・ログアウト）後も表示され、Authorization を送らない', async () => {
    await resetFake()
    const before = mock.requests.length
    const clickCard = (title) => page.evaluate(`[...document.querySelectorAll('a.product-card')].find((a) => a.innerText.includes(${JSON.stringify(title)})).click()`)
    const clickBack = () => page.evaluate(`[...document.querySelectorAll('main a')].find((a) => a.innerText.includes('商品一覧に戻る')).click()`)
    const listOk = (x) => x.path.split('?')[0] === '/' && x.main.includes('Python入門 教科書') && x.main.includes('ワイヤレスイヤホン')
    const detailOk = (title) => (x) => x.path.startsWith('/products/') && x.main.includes(title) && x.main.includes('商品の説明')
    // 未ログイン
    await open(`${fakeUrl}/`)
    await waitFor(listOk, '未ログインの一覧')
    await clickCard('Python入門 教科書')
    await waitFor(detailOk('Python入門 教科書'), '未ログインの詳細')
    // 詳細表示中にログイン（ヘッダーのリンク→ログイン→戻る）
    await open(`${fakeUrl}/login`)
    await login('alice@example.com', 'alice-password')
    let s = await waitFor((x) => x.header.includes('alice@example.com') && listOk(x), 'ログイン後の一覧')
    await clickCard('線形代数の参考書')
    await waitFor(detailOk('線形代数の参考書'), 'ログイン中の詳細')
    // 詳細表示中に他タブでユーザー切替（キャッシュ全除去）
    await page.evaluate(`window.__fakeAuth.external('uid-bob')`)
    s = await waitFor((x) => x.header.includes('bob@example.com') && detailOk('線形代数の参考書')(x), 'B 切替後も詳細が表示される')
    assert.ok(!s.body.includes('見つかりません') && !s.alert, s.body)
    await clickBack()
    await waitFor(listOk, 'B 切替後の一覧（SPA 内遷移）')
    // 一覧表示中に他タブでログアウト：公開画面なのでリダイレクトせず一覧を維持
    await page.evaluate(`window.__fakeAuth.external(null)`)
    s = await waitFor((x) => x.header.includes('ログイン') && !x.header.includes('bob') && listOk(x), 'ログアウト後の一覧')
    await clickCard('ワイヤレスイヤホン')
    s = await waitFor(detailOk('ワイヤレスイヤホン'), 'ログアウト後の詳細')
    assert.ok(!s.alert, s.alert)
    // ログアウト操作（ヘッダー）経由でも一覧が出ること
    await open(`${fakeUrl}/login`)
    await login('alice@example.com', 'alice-password')
    await waitFor((x) => x.header.includes('alice@example.com') && listOk(x), '再ログイン後の一覧')
    await page.evaluate(`[...document.querySelectorAll('header button')].find((b) => b.innerText.includes('ログアウト')).click()`)
    await waitFor((x) => x.path === '/login', 'ログアウト操作後')
    await open(`${fakeUrl}/`)
    await waitFor(listOk, 'ログアウト操作後の一覧')
    // 通信の確認：商品閲覧中にモック API へ Authorization 付きリクエストが届いていない
    const all=mock.requests.slice(before)
 assert.ok(all.some(r=>r.path==='/api/me'&&r.authorization))
 const reqs=all.filter(r=>r.path!=='/api/me')
    assert.equal(reqs.filter((r) => r.authorization).length, 0, JSON.stringify(reqs.map((r) => r.path ?? r.url)))
    console.log(`       （この間のモック API へのリクエスト ${reqs.length} 件、うち Authorization 付き 0 件）`)
  })

  console.log('Firebase 未設定のビルド')

  await test('公開画面は表示でき、ログイン・登録は「利用できません」、保護画面はログイン画面へ（認証通信なし）', async () => {
    const before = mock.requests.length
    await open(`${unconfiguredUrl}/`)
    let s = await waitFor((x) => x.main.includes('商品一覧'), 'ホーム')
    assert.ok(s.header.includes('ログイン') && s.header.includes('新規登録') && s.header.includes('疎通確認'), s.header)
    for (const p of ['/login', '/register']) {
      await open(`${unconfiguredUrl}${p}`)
      s = await waitFor((x) => x.main.includes('現在ログイン機能を利用できません'), p)
      assert.equal(s.hasForm, false)
    }
    await open(`${unconfiguredUrl}/mypage`)
    s = await waitFor((x) => x.path === '/login' && x.main.includes('現在ログイン機能を利用できません'), 'ガード')
    // 商品詳細は公開画面（ログイン画面へ移動しない）。UUID でない ID は「商品が見つかりません」（FE-03）
    await open(`${unconfiguredUrl}/products/42`)
    s = await waitFor((x) => x.path === '/products/42' && x.main.includes('商品が見つかりません'), '存在しない商品の詳細')
    assert.ok(!s.main.includes('現在ログイン機能を利用できません'), s.main)
    await open(`${unconfiguredUrl}/products/0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01`)
    s = await waitFor(
      (x) => x.path === '/products/0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01' && x.main.includes('Python入門 教科書') && x.main.includes('商品の説明'),
      '公開の商品詳細',
    )
    assert.ok(!s.main.includes('商品が見つかりません') && !s.main.includes('現在ログイン機能を利用できません'), s.main)
    assert.ok(mock.requests.slice(before).every(r=>!r.authorization&&r.path!=="/api/me"))
  })

  console.log('実際の Firebase SDK（ダミー設定・外部通信は遮断）')

  await test('SDK の初期化と認証状態の復元が完了し未ログインになる。外部への通信は発生しない', async () => {
    const external = []
    let local = 0
    page.on('Network.requestWillBeSent', ({ request }) => {
      const { hostname, protocol } = new URL(request.url)
      if (hostname === '127.0.0.1') local++
      if (!['127.0.0.1', 'localhost'].includes(hostname) && !['data:', 'blob:'].includes(protocol)) {
        external.push(hostname)
      }
    })
    await page.send('Network.setBlockedURLs', { urls: ['*googleapis.com*', '*firebaseapp.com*', '*gstatic.com*', '*google.com*'] })
    try {
      await open(`${realSdkUrl}/mypage`)
      const s = await waitFor((x) => x.path === '/login' && x.hasForm, '未ログインとしてログイン画面', 15000)
      assert.ok(s.header.includes('ログイン'))
      await delay(500)
      assert.ok(local > 0, '通信の監視が機能していない（前提）')
      assert.deepEqual(external, [], `外部への通信: ${[...new Set(external)].join(', ')}`)
    } finally {
      page.on('Network.requestWillBeSent', () => {})
      await page.send('Network.setBlockedURLs', { urls: [] })
    }
  })

  console.log('本番ビルドの内容')

  await test('本番ビルドにフェイク・検証用フィクスチャ・Firestore 等の不要な製品が含まれない', async () => {
    const prod = await buildApp({ apiBaseUrl: 'https://api.example.test', firebase: DUMMY_FIREBASE })
    const moduleIds = prod.output.flatMap((o) =>
      o.output.flatMap((chunk) => (chunk.type === 'chunk' ? Object.keys(chunk.modules) : [])),
    )
    assert.ok(moduleIds.some((id) => id.includes('@firebase/auth')), 'Firebase Auth が含まれていない（前提）')
    assert.ok(moduleIds.some((id) => id.split('?')[0] === realAdapterPath), '実際の firebase-adapter.ts が含まれていない')
    for (const forbidden of ['scripts/verify', 'fake-firebase-adapter', '@firebase/firestore', 'grpc', '@firebase/database', '@firebase/storage', '@firebase/functions', '@firebase/messaging', '@firebase/analytics']) {
      const hit = moduleIds.find((id) => id.includes(forbidden))
      assert.equal(hit, undefined, `含まれてはいけないモジュール: ${hit}`)
    }
    const assetsDir = join(prod.outDir, 'assets')
    for (const file of await readdir(assetsDir)) {
      const text = await readFile(join(assetsDir, file), 'utf8')
      for (const marker of FAKE_MARKERS) assert.ok(!text.includes(marker), `${file} に ${marker} が含まれる`)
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
