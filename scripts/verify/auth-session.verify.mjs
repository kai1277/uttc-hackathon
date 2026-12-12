// 認証付きリクエスト・認証セッション・認証操作の競合・キャッシュ管理・認証エラー表示の回帰検証（FE-02 / FE-02-R1）。
// 実行: node scripts/verify/auth-session.verify.mjs
//
// Vite の ssrLoadModule で実際のソース（api-client・session-manager 等）を読み込み、ローカルのモック API に対して実行する。
// Firebase には接続しない（認証基盤は AuthAdapter のフェイクを session-manager に渡す）。トークンは検証用のダミー値のみ。
// 想定外の未処理 Promise rejection は、発生したテスト（または終了時の確認）の失敗として扱う
// （内容はトークン等を含みうるため、例外の名前のみ出力する）。
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MutationCache, QueryClient } from '@tanstack/react-query'
import { createServer } from 'vite'
import { createCleanup } from './cleanup.mjs'
import { withIsolatedEnv } from './env.mjs'
import { buildGuardedMutation, pendingKey, profileKey, startGuardedMutation } from './fixtures/session-guarded-mutation.mjs'
import { DIAG_MARKER, startMockApi } from './mock-api.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const cleanup = createCleanup()

// ---- 未処理 rejection の検出 -------------------------------------------------

const unhandled = []
/** テストの失敗として報告済みの件数 */
let attributed = 0
process.on('unhandledRejection', (reason) => {
  unhandled.push(reason instanceof Error ? reason.name : typeof reason)
})
/** 未処理 rejection の通知が届くまで、マクロタスクを数回進める */
const flushRejections = async () => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve))
}

const TEST_TIMEOUT_MS = 15000
const results = []
async function test(name, fn) {
  let timer
  try {
    // 不具合で Promise が完了しない場合も、検証全体を止めずにそのテストの失敗として扱う
    await Promise.race([
      fn(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`タイムアウト（${TEST_TIMEOUT_MS}ms 以内に完了しない）`)), TEST_TIMEOUT_MS)
      }),
    ])
    await flushRejections()
    if (unhandled.length > attributed) {
      throw new Error(`想定外の未処理 rejection: ${unhandled.slice(attributed).join(', ')}`)
    }
    results.push({ name, ok: true })
    console.log(`  ok   ${name}`)
  } catch (error) {
    await flushRejections()
    results.push({ name, ok: false })
    console.log(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    clearTimeout(timer)
    attributed = unhandled.length
  }
}

/** promise が reject されることを確認し、そのエラーを返す。作成直後に呼んで reject を必ず処理する。 */
async function rejection(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('reject されるはずが resolve された')
}

/** promise の結果を { ok, value | error } で返す（reject を必ず処理する） */
const settle = (promise) =>
  promise.then(
    (value) => ({ ok: true, value }),
    (error) => ({ ok: false, error }),
  )

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function until(predicate, timeout = 3000) {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error('タイムアウト')
    await delay(10)
  }
}

// ---- フェイクの認証基盤（AuthAdapter） ----------------------------------------
// 状態通知（emit）・現在のユーザー（sdkUser）・操作の Promise（manual 時は ops）をそれぞれ独立して制御できる。

const makeUser = (uid, token = `token-${uid}`) => ({
  uid,
  email: `${uid}@example.com`,
  getIdToken: async () => token,
})

function createFakeAdapter() {
  const listeners = new Set()
  const calls = { signIn: 0, signUp: 0, signOut: 0 }
  const pending = (kind) => {
    const d = deferred()
    fake.ops.push({ kind, ...d })
    return d.promise
  }
  const fake = {
    listeners,
    calls,
    /** adapter.currentUser() の戻り値（Firebase の auth.currentUser に相当） */
    sdkUser: null,
    /** true: 操作の Promise はテストが ops から resolve / reject する（sdkUser・通知も自動では変えない） */
    manual: false,
    ops: [],
    /** 自動モードで signIn / signUp が返すユーザー。emitOnSignIn が true なら Firebase と同様に先に通知する */
    nextUser: null,
    emitOnSignIn: true,
    signOutGate: null,
    signOutError: null,
    /** 状態通知。setCurrent が true なら sdkUser も同じ値にする */
    emit(user, { setCurrent = true } = {}) {
      if (setCurrent) fake.sdkUser = user
      for (const listener of [...listeners]) listener(user)
    },
    adapter: {
      onUserChanged(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      currentUser: () => fake.sdkUser,
      async signIn() {
        calls.signIn++
        if (fake.manual) return pending('signIn')
        fake.sdkUser = fake.nextUser
        if (fake.emitOnSignIn) fake.emit(fake.nextUser)
        return fake.nextUser
      },
      async signUp() {
        calls.signUp++
        if (fake.manual) return pending('signUp')
        fake.sdkUser = fake.nextUser
        if (fake.emitOnSignIn) fake.emit(fake.nextUser)
        return fake.nextUser
      },
      async signOut() {
        calls.signOut++
        if (fake.manual) return pending('signOut')
        if (fake.signOutGate) await fake.signOutGate
        if (fake.signOutError) throw fake.signOutError
        fake.emit(null)
      },
    },
  }
  return fake
}

// ---- Vite（環境ごとに別のモジュールインスタンスを読み込む） -------------------

async function loadApp({ apiBaseUrl, production = false, firebase = {} }) {
  const envDir = await mkdtemp(join(tmpdir(), 'verify-env-'))
  cleanup.defer(() => rm(envDir, { recursive: true, force: true }))
  const vars = { VITE_API_BASE_URL: apiBaseUrl, ...firebase, NODE_ENV: production ? 'production' : 'development' }
  return withIsolatedEnv(vars, async () => {
    const vite = await createServer({
      root,
      envDir,
      mode: production ? 'production' : 'development',
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, ws: false },
    })
    cleanup.defer(() => vite.close())
    const load = (p) => vite.ssrLoadModule(p)
    return {
      client: await load('/src/lib/api-client.ts'),
      env: (await load('/src/config/env.ts')).env,
      errors: await load('/src/lib/error-message.ts'),
      sessionManager: await load('/src/features/auth/lib/session-manager.ts'),
      authError: await load('/src/features/auth/utils/auth-error.ts'),
      redirect: await load('/src/features/auth/utils/redirect.ts'),
      validation: await load('/src/features/auth/utils/validation.ts'),
      adapterModule: await load('/src/features/auth/lib/firebase-adapter.ts'),
    }
  })
}

/** 固定のセッションを api-client に直接登録する（session-manager を介さない低レベルの検証用） */
function staticProvider(client, token = 'static-token') {
  const controller = new AbortController()
  const session = { signal: controller.signal, getIdToken: async () => token }
  const registration = client.registerAuthSessionProvider({ current: () => session })
  return { session, controller, unregister: () => registration.unregister() }
}

try {
  const mock = await startMockApi()
  cleanup.defer(() => mock.close())
  const mock2 = await startMockApi() // リダイレクト先（別オリジン）
  cleanup.defer(() => mock2.close())

  const app = await loadApp({ apiBaseUrl: mock.url })
  const { client } = app
  const { apiClient, ApiAuthError, ApiAbortError, ApiNetworkError, ApiError } = client
  const { createAuthSessionManager } = app.sessionManager
  const { AuthBusyError, AuthOperationCancelledError, SignOutUnconfirmedError } = app.authError
  assert.equal(app.env.isDevelopment, true)

  let seq = 0
  const uniquePath = (scenario = 'auth-echo') => `/s/${scenario}/t${++seq}`
  const requestsTo = (path) => mock.requests.filter((r) => `/s/${r.scenario}${r.path}` === path)
  const totalRequests = () => mock.requests.length
  const seed = (qc, key, value = { seeded: true }) => qc.setQueryData(key, value)
  const has = (qc, key) => qc.getQueryData(key) !== undefined

  /** session-manager を作り、開始してから返す（終了時に stop） */
  function startManager(fake = createFakeAdapter(), queryClient = new QueryClient()) {
    const manager = createAuthSessionManager(fake.adapter, queryClient)
    manager.start()
    return { manager, fake, queryClient, stop: () => manager.stop() }
  }

  /** ログイン済み（初回復元で uid がログイン中）の manager */
  function signedInManager(uid = 'uid-a', token, queryClient) {
    const ctx = startManager(createFakeAdapter(), queryClient)
    ctx.fake.emit(makeUser(uid, token))
    assert.equal(ctx.manager.getState().status, 'signed-in')
    return ctx
  }

  console.log('Authorization ヘッダーの付与条件')

  await test('公開 API（auth 未指定）: ログイン中でも Authorization を送らない', async () => {
    const ctx = signedInManager()
    try {
      const path = uniquePath()
      await apiClient.get(path)
      await apiClient.post(path, { a: 1 })
      assert.deepEqual(requestsTo(path).map((r) => r.authorization), [null, null])
    } finally {
      ctx.stop()
    }
  })

  await test('auth: true: 現在のセッションの ID トークンを Bearer で送る', async () => {
    const ctx = signedInManager('uid-a', 'token-for-a')
    try {
      const path = uniquePath()
      await apiClient.get(path, { auth: true })
      await apiClient.patch(path, { x: 1 }, { auth: true })
      assert.deepEqual(requestsTo(path).map((r) => r.authorization), ['Bearer token-for-a', 'Bearer token-for-a'])
    } finally {
      ctx.stop()
    }
  })

  await test('呼び出し側の Authorization 指定は auth の有無・書式に関わらず送信せず forbidden-header', async () => {
    const ctx = signedInManager()
    try {
      const before = totalRequests()
      const variants = [
        { Authorization: 'Bearer attacker' },
        { authorization: 'Bearer attacker' },
        [['AUTHORIZATION', 'Bearer attacker']],
        new Headers({ Authorization: 'Basic x' }),
      ]
      for (const headers of variants) {
        for (const auth of [false, true]) {
          const error = await rejection(apiClient.get(uniquePath(), { headers, auth }))
          assert.ok(error instanceof ApiAuthError, `auth=${auth}: got ${error?.name}`)
          assert.equal(error.reason, 'forbidden-header')
        }
      }
      assert.equal(totalRequests(), before, 'リクエストが送信された')
    } finally {
      ctx.stop()
    }
  })

  await test('auth: true で未ログイン・初期化中・Provider 未登録: 送信せず no-session', async () => {
    const before = totalRequests()
    let error = await rejection(apiClient.get(uniquePath(), { auth: true }))
    assert.equal(error.reason, 'no-session')
    const ctx = startManager() // 初期化中（まだ通知なし）
    try {
      assert.equal(ctx.manager.getState().status, 'initializing')
      error = await rejection(apiClient.get(uniquePath(), { auth: true }))
      assert.equal(error.reason, 'no-session')
      ctx.fake.emit(null)
      error = await rejection(apiClient.get(uniquePath(), { auth: true }))
      assert.ok(error instanceof ApiAuthError)
      assert.equal(error.reason, 'no-session')
      assert.equal(app.errors.getPublicErrorMessage(error), 'ログインが必要です')
    } finally {
      ctx.stop()
    }
    assert.equal(totalRequests(), before)
  })

  console.log('送信先の検証（オリジン・https・ベース URL）')

  await test('パスの細工（//host・\\host・@host）でも送信先は API のオリジンから変わらない', async () => {
    const ctx = signedInManager()
    try {
      mock.setScenario('auth-echo')
      for (const p of ['//evil.example/x', '/\\evil.example/x', '@evil.example/x', '/%2F%2Fevil.example']) {
        const before = totalRequests()
        await apiClient.get(p, { auth: true })
        assert.equal(totalRequests(), before + 1, `${p}: モック（API のオリジン）に届いていない`)
        assert.equal(mock.requests.at(-1).authorization, 'Bearer token-uid-a')
      }
    } finally {
      mock.setScenario('normal')
      ctx.stop()
    }
  })

  for (const [title, options] of [
    ['開発時でも http の非ループバックホスト', { apiBaseUrl: 'http://api.example.test' }],
    ['本番ビルドでの http（ループバックでも不可）', { apiBaseUrl: mock.url, production: true }],
  ]) {
    await test(`${title}: 認証付きは送信せず untrusted-target`, async () => {
      const other = await loadApp(options)
      assert.equal(other.env.isDevelopment, !options.production)
      const { unregister } = staticProvider(other.client)
      try {
        const before = totalRequests()
        const error = await rejection(other.client.apiClient.get('/s/auth-echo/x', { auth: true }))
        assert.ok(error instanceof other.client.ApiAuthError, `got ${error?.name}`)
        assert.equal(error.reason, 'untrusted-target')
        assert.equal(other.errors.getPublicErrorMessage(error), 'API の接続先の設定が不正です')
        assert.equal(totalRequests(), before, 'リクエストが送信された')
        if (options.production) {
          // 公開 API は従来どおり送れる（認証付き通信だけを止めている）
          await other.client.apiClient.get('/s/normal/health')
          assert.equal(totalRequests(), before + 1)
          assert.equal(mock.requests.at(-1).authorization, null)
        }
      } finally {
        unregister()
      }
    })
  }

  await test('ベース URL の検証: 構文不正・クエリ・フラグメント・認証情報・不正なスキームは送信せず ApiConfigError(invalid)', async () => {
    const host = new URL(mock.url).host
    const bad = [
      'http://exa mple.test',
      'not a url',
      `http://${host}/?q=1`,
      `http://${host}/#frag`,
      `http://${host}?`,
      `http://user:pass@${host}`,
      `ftp://${host}`,
      'javascript:alert(1)',
    ]
    for (const base of bad) {
      const other = await loadApp({ apiBaseUrl: base })
      const { unregister } = staticProvider(other.client)
      try {
        const before = totalRequests()
        for (const auth of [false, true]) {
          const error = await rejection(other.client.apiClient.get('/s/auth-echo/x', { auth }))
          assert.ok(error instanceof other.client.ApiConfigError, `${base} auth=${auth}: got ${error?.name}`)
          assert.equal(error.reason, 'invalid')
          assert.equal(other.errors.getPublicErrorMessage(error), 'API の接続先の設定が不正です')
          assert.ok(!error.message.includes(base) && !error.message.includes('pass'), error.message)
        }
        assert.equal(totalRequests(), before, `${base}: リクエストが送信された`)
      } finally {
        unregister()
      }
    }
    const missing = await loadApp({ apiBaseUrl: undefined })
    const error = await rejection(missing.client.apiClient.get('/x'))
    assert.equal(error.reason, 'missing')
    assert.equal(missing.errors.getPublicErrorMessage(error), 'API の接続先が設定されていません')
  })

  await test('開発時のループバック（127.0.0.1 / localhost / [::1]）は許可', async () => {
    for (const h of ['localhost', '[::1]']) {
      const other = await loadApp({ apiBaseUrl: `http://${h}:9` })
      const { unregister } = staticProvider(other.client)
      // 送信を試みる（接続先が無いので通信エラー）＝送信先の検証は通過している
      const error = await rejection(other.client.apiClient.get('/x', { auth: true }))
      assert.ok(!(error instanceof other.client.ApiAuthError), `${h}: ${error?.name} ${error?.reason}`)
      unregister()
    }
  })

  await test('ベースパスの外（ドットセグメント）へは送らない。ベースパス配下には送る（公開 API も）', async () => {
    const other = await loadApp({ apiBaseUrl: `${mock.url}/api-base` })
    const { unregister } = staticProvider(other.client, 'base-token')
    mock.setScenario('auth-echo')
    try {
      const before = totalRequests()
      for (const p of ['/../outside', '/./../x', '/sub/../../x']) {
        const error = await rejection(other.client.apiClient.get(p, { auth: true }))
        assert.ok(error instanceof other.client.ApiAuthError, `${p}: got ${error?.name}`)
        assert.equal(error.reason, 'untrusted-target')
      }
      assert.equal(totalRequests(), before, 'ベースパスの外に送信された')
      await other.client.apiClient.get('/ok', { auth: true })
      assert.equal(mock.requests.at(-1).path, '/api-base/ok')
      assert.equal(mock.requests.at(-1).authorization, 'Bearer base-token')
      await other.client.apiClient.get('/public')
      assert.equal(mock.requests.at(-1).path, '/api-base/public')
      assert.equal(mock.requests.at(-1).authorization, null)
    } finally {
      mock.setScenario('normal')
      unregister()
    }
  })

  console.log('リダイレクト')

  await test('認証付き: 別オリジンへの 307 を追従せず ApiNetworkError、リダイレクト先にトークンは届かない', async () => {
    const ctx = signedInManager()
    try {
      const before2 = mock2.requests.length
      const error = await rejection(
        apiClient.get('/s/redirect/x', { auth: true, query: { to: `${mock2.url}/s/auth-echo/leak` } }),
      )
      assert.ok(error instanceof ApiNetworkError, `got ${error?.name}`)
      assert.equal(mock2.requests.length, before2, 'リダイレクト先にリクエストが届いた')
    } finally {
      ctx.stop()
    }
  })

  await test('認証付き: 同一オリジン内の 307 も追従しない', async () => {
    const ctx = signedInManager()
    try {
      const target = uniquePath()
      const error = await rejection(apiClient.get('/s/redirect/x', { auth: true, query: { to: target } }))
      assert.ok(error instanceof ApiNetworkError, `got ${error?.name}`)
      assert.equal(requestsTo(target).length, 0)
    } finally {
      ctx.stop()
    }
  })

  await test('公開 API のリダイレクトは従来どおり追従する（認証付き通信のみの方針）', async () => {
    const target = uniquePath('normal')
    await apiClient.get('/s/redirect/x', { query: { to: target } })
    assert.equal(requestsTo(target).length, 1)
    assert.equal(requestsTo(target)[0].authorization, null)
  })

  console.log('セッション切替と通信（FE02-06 を含む）')

  await test('トークン取得中にユーザー切替（A→B）: A のトークンを送らず ApiAbortError（送信 0 件）', async () => {
    const ctx = startManager()
    try {
      const gate = deferred()
      ctx.fake.emit({ uid: 'uid-a', email: null, getIdToken: () => gate.promise })
      const before = totalRequests()
      const pending = rejection(apiClient.get(uniquePath(), { auth: true }))
      await delay(20)
      ctx.fake.emit(makeUser('uid-b'))
      gate.resolve('token-of-a-late')
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      assert.equal(totalRequests(), before)
      assert.ok(!mock.requests.some((r) => r.authorization === 'Bearer token-of-a-late'))
    } finally {
      ctx.stop()
    }
  })

  await test('トークン取得中にログアウト: SDK の完了を待たずに ApiAbortError、後で届いたトークンは送らない', async () => {
    const ctx = startManager()
    try {
      const gate = deferred()
      ctx.fake.emit({ uid: 'uid-a', email: null, getIdToken: () => gate.promise })
      const before = totalRequests()
      const pending = rejection(apiClient.get(uniquePath(), { auth: true }))
      await delay(20)
      await ctx.manager.signOut()
      const error = await pending // gate は未解決のまま終わる
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      gate.resolve('token-late')
      await delay(20)
      assert.equal(totalRequests(), before)
    } finally {
      ctx.stop()
    }
  })

  await test('トークン取得の後の世代確認（signal を abort しないセッションでも、切替後に取得したトークンは送らない）', async () => {
    const gate = deferred()
    const s1 = { signal: new AbortController().signal, getIdToken: () => gate.promise }
    const s2 = { signal: new AbortController().signal, getIdToken: async () => 'token-s2' }
    let current = s1
    const registration = client.registerAuthSessionProvider({ current: () => current })
    try {
      const before = totalRequests()
      const pending = rejection(apiClient.get(uniquePath(), { auth: true }))
      await delay(20)
      current = s2
      gate.resolve('token-s1-late')
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      assert.equal(totalRequests(), before, '旧セッションのトークンで送信された')
    } finally {
      registration.unregister()
    }
  })

  await test('トークン取得の失敗中にセッション切替: 失敗内容ではなく ApiAbortError', async () => {
    const ctx = startManager()
    try {
      const gate = deferred()
      ctx.fake.emit({ uid: 'uid-a', email: null, getIdToken: () => gate.promise })
      const pending = rejection(apiClient.get(uniquePath(), { auth: true }))
      await delay(20)
      ctx.fake.emit(makeUser('uid-b'))
      gate.reject(Object.assign(new Error('boom'), { code: 'auth/internal-error' }))
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
    } finally {
      ctx.stop()
    }
  })

  await test('トークン取得中に呼び出し側がキャンセル: SDK の完了を待たずに終了し、後でトークンが届いても送信しない', async () => {
    const ctx = startManager()
    try {
      const gate = deferred()
      ctx.fake.emit({ uid: 'uid-a', email: null, getIdToken: () => gate.promise })
      const controller = new AbortController()
      const before = totalRequests()
      const pending = rejection(apiClient.get(uniquePath(), { auth: true, signal: controller.signal }))
      await delay(20)
      const start = Date.now()
      controller.abort()
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      assert.ok(Date.now() - start < 200, 'SDK の完了まで待った')
      gate.resolve('token-after-cancel')
      await delay(20)
      assert.equal(totalRequests(), before)
      assert.equal(ctx.manager.getState().status, 'signed-in', 'セッションは継続する')
    } finally {
      ctx.stop()
    }
  })

  await test('キャンセルとトークン取得失敗が重なる: 通信エラー・認証エラーよりキャンセルを優先、遅れた reject は未処理にならない', async () => {
    for (const code of ['auth/network-request-failed', 'auth/internal-error']) {
      const ctx = startManager()
      try {
        const gate = deferred()
        ctx.fake.emit({ uid: 'uid-a', email: null, getIdToken: () => gate.promise })
        const controller = new AbortController()
        const pending = rejection(apiClient.get(uniquePath(), { auth: true, signal: controller.signal }))
        await delay(20)
        controller.abort()
        gate.reject(Object.assign(new Error(`late ${DIAG_MARKER}`), { code }))
        const error = await pending
        assert.ok(error instanceof ApiAbortError, `${code}: got ${error?.name}`)
      } finally {
        ctx.stop()
      }
    }
    // 早期終了した後に SDK 側が reject する（未処理 rejection になればテスト枠組みが検出する）
    const ctx = startManager()
    try {
      const gate = deferred()
      ctx.fake.emit({ uid: 'uid-a', email: null, getIdToken: () => gate.promise })
      const controller = new AbortController()
      const pending = rejection(apiClient.get(uniquePath(), { auth: true, signal: controller.signal }))
      await delay(20)
      controller.abort()
      assert.ok((await pending) instanceof ApiAbortError)
      gate.reject(Object.assign(new Error('late'), { code: 'auth/network-request-failed' }))
      await delay(20)
    } finally {
      ctx.stop()
    }
  })

  await test('API 通信中にユーザー切替: 旧セッションの通信を中断し ApiAbortError', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath('slow')
      const pending = rejection(apiClient.get(path, { auth: true }))
      await until(() => requestsTo(path).length === 1)
      ctx.fake.emit(makeUser('uid-b'))
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      await until(() => requestsTo(path)[0].aborted)
    } finally {
      ctx.stop()
    }
  })

  await test('レスポンスボディ読み取り中にユーザー切替: ApiAbortError', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath('body-hang')
      const pending = rejection(apiClient.get(path, { auth: true, query: { status: 200 } }))
      await until(() => requestsTo(path).length === 1)
      await delay(50) // ヘッダー受信後、ボディ待ちの状態にする
      ctx.fake.emit(makeUser('uid-b'))
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
    } finally {
      ctx.stop()
    }
  })

  await test('中断されずに完了した旧セッションの成功レスポンスも破棄する（完了時の世代確認）', async () => {
    const s1 = { signal: new AbortController().signal, getIdToken: async () => 'token-s1' }
    const s2 = { signal: new AbortController().signal, getIdToken: async () => 'token-s2' }
    let current = s1
    const registration = client.registerAuthSessionProvider({ current: () => current })
    try {
      const path = uniquePath('slow')
      const pending = rejection(apiClient.get(path, { auth: true }))
      await until(() => requestsTo(path).length === 1)
      current = s2
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      assert.equal(requestsTo(path)[0].aborted, false, 'このケースは通信が最後まで完了していること')
    } finally {
      registration.unregister()
    }
  })

  await test('旧セッションの 401 も新しいセッションには ApiError として渡さない', async () => {
    const s1 = { signal: new AbortController().signal, getIdToken: async () => 'token-s1' }
    const s2 = { signal: new AbortController().signal, getIdToken: async () => 'token-s2' }
    let current = s1
    const registration = client.registerAuthSessionProvider({ current: () => current })
    try {
      const path = uniquePath('auth-401-slow')
      const pending = rejection(apiClient.get(path, { auth: true }))
      await until(() => requestsTo(path).length === 1)
      current = s2
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      assert.equal(requestsTo(path)[0].aborted, false)
    } finally {
      registration.unregister()
    }
  })

  await test('呼び出し側（TanStack Query）の signal と両立: 呼び出し側の中断は ApiAbortError、セッションは継続', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const controller = new AbortController()
      const path = uniquePath('slow')
      const pending = rejection(apiClient.get(path, { auth: true, signal: controller.signal }))
      await until(() => requestsTo(path).length === 1)
      controller.abort()
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      const next = uniquePath()
      await apiClient.get(next, { auth: true })
      assert.equal(requestsTo(next)[0].authorization, 'Bearer token-uid-a')
      assert.equal(ctx.manager.getState().status, 'signed-in')
    } finally {
      ctx.stop()
    }
  })

  await test('トークン取得失敗の分類: 通信失敗は ApiNetworkError、それ以外は token-unavailable（送信 0 件・内容を含めない）', async () => {
    const cases = [
      [Object.assign(new Error(`network ${DIAG_MARKER}`), { code: 'auth/network-request-failed' }), 'network'],
      [Object.assign(new Error(`internal ${DIAG_MARKER}`), { code: 'auth/user-token-expired' }), 'token-unavailable'],
      [new Error(`plain ${DIAG_MARKER}`), 'token-unavailable'],
    ]
    for (const [thrown, expected] of cases) {
      const ctx = startManager()
      try {
        ctx.fake.emit({ uid: 'uid-x', email: null, getIdToken: async () => Promise.reject(thrown) })
        const before = totalRequests()
        const error = await rejection(apiClient.get(uniquePath(), { auth: true }))
        assert.equal(totalRequests(), before)
        if (expected === 'network') assert.ok(error instanceof ApiNetworkError, `got ${error?.name}`)
        else {
          assert.ok(error instanceof ApiAuthError, `got ${error?.name}`)
          assert.equal(error.reason, 'token-unavailable')
        }
        const text = `${error.message} ${app.errors.getPublicErrorMessage(error)}`
        assert.ok(!text.includes(DIAG_MARKER), text)
      } finally {
        ctx.stop()
      }
    }
  })

  await test('不正なトークン（改行・空・非文字列）は送信せず token-unavailable、例外にトークンを含めない', async () => {
    for (const token of ['abc\r\nX-Injected: 1', '', 'has space', 42]) {
      const ctx = startManager()
      try {
        ctx.fake.emit({ uid: 'uid-x', email: null, getIdToken: async () => token })
        const before = totalRequests()
        const error = await rejection(apiClient.get(uniquePath(), { auth: true }))
        assert.ok(error instanceof ApiAuthError, `${JSON.stringify(token)}: got ${error?.name}`)
        assert.equal(error.reason, 'token-unavailable')
        assert.equal(totalRequests(), before)
        if (typeof token === 'string' && token) assert.ok(!error.message.includes(token))
      } finally {
        ctx.stop()
      }
    }
  })

  await test('403: ApiError のまま返し（自動リトライ・自動ログアウトなし）、公開文言に診断文字列を含めない', async () => {
    const ctx = signedInManager()
    try {
      for (const status of [403]) {
        const before = totalRequests()
        const error = await rejection(apiClient.get(`/s/auth-${status}/x`, { auth: true }))
        assert.ok(error instanceof ApiError, `got ${error?.name}`)
        assert.equal(error.status, status)
        assert.equal(totalRequests(), before + 1, '再送された')
        const text = `${error.message} ${app.errors.getPublicErrorMessage(error)}`
        assert.ok(!text.includes(DIAG_MARKER) && !text.includes('uid-secret'), text)
      }
      assert.equal(ctx.manager.getState().status, 'signed-in')
    } finally {
      ctx.stop()
    }
  })

  await test('401 が続く場合は 1 回だけ再送してセッションを終了', async () => {
    const ctx = signedInManager()
    try {
      const before = totalRequests()
      const error = await rejection(apiClient.get('/s/auth-401/x', { auth: true }))
      assert.ok(error instanceof ApiAbortError)
      assert.equal(totalRequests(), before + 2)
      assert.notEqual(ctx.manager.getState().status, 'signed-in')
      assert.ok(!String(error).includes('uid-secret'))
      assert.ok(!app.errors.getPublicErrorMessage(error).includes(DIAG_MARKER))
    } finally {
      ctx.stop()
    }
  })

  console.log('Provider（manager）の停止・再作成（FE02-01）')

  await test('［再現手順］A のトークン取得中に停止 → 同じ QueryClient で再作成 → B を復元 → A のトークン完了: fetch しない・旧キャッシュなし', async () => {
    const queryClient = new QueryClient()
    const m1 = startManager(createFakeAdapter(), queryClient)
    const gate = deferred()
    m1.fake.emit({ uid: 'uid-a', email: null, getIdToken: () => gate.promise })
    seed(queryClient, profileKey('uid-a'))
    const before = totalRequests()
    const pending = rejection(apiClient.get(uniquePath(), { auth: true }))
    await delay(20)
    m1.stop()
    const m2 = startManager(createFakeAdapter(), queryClient)
    try {
      m2.fake.emit(makeUser('uid-b', 'token-b'))
      gate.resolve('token-a-late')
      const error = await pending
      assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
      await delay(20)
      assert.equal(totalRequests(), before, 'A のトークンで送信された')
      assert.ok(!has(queryClient, profileKey('uid-a')), '旧キャッシュが残っている')
      const path = uniquePath()
      await apiClient.get(path, { auth: true })
      assert.equal(requestsTo(path)[0].authorization, 'Bearer token-b')
    } finally {
      m2.stop()
    }
  })

  await test('停止で実行中の HTTP 通信を中断し、旧セッションのレスポンスを返さない', async () => {
    const ctx = signedInManager('uid-a')
    const path = uniquePath('slow')
    const pending = rejection(apiClient.get(path, { auth: true }))
    await until(() => requestsTo(path).length === 1)
    ctx.stop()
    const error = await pending
    assert.ok(error instanceof ApiAbortError, `got ${error?.name}`)
    await until(() => requestsTo(path)[0].aborted)
  })

  await test('古い manager の cleanup は新しい登録を解除せず、新しいセッションのキャッシュも消さない', async () => {
    const queryClient = new QueryClient()
    const m1 = signedInManager('uid-a', 'token-a', queryClient)
    seed(queryClient, profileKey('uid-a'))
    // m1 の通信中に m2 が登録を引き継ぐ（m1 のセッションの signal は abort されていない）
    const slowPath = uniquePath('slow')
    const m1Request = rejection(apiClient.get(slowPath, { auth: true }))
    await until(() => requestsTo(slowPath).length === 1)
    const m2 = startManager(createFakeAdapter(), queryClient)
    try {
      assert.ok(!has(queryClient, profileKey('uid-a')), '引き継ぎ時に旧 Provider のキャッシュが残っている')
      m2.fake.emit(makeUser('uid-b', 'token-b'))
      seed(queryClient, profileKey('uid-b'))
      const m1Error = await m1Request
      assert.ok(m1Error instanceof ApiAbortError, `置き換えられた Provider の結果が返った: ${m1Error?.name}`)
      m1.stop() // 古い cleanup
      assert.ok(has(queryClient, profileKey('uid-b')), '新しいセッションのキャッシュが消された')
      const path = uniquePath()
      await apiClient.get(path, { auth: true })
      assert.equal(requestsTo(path)[0].authorization, 'Bearer token-b', '新しい登録が解除された')
    } finally {
      m2.stop()
    }
  })

  await test('manager の再作成で旧キャッシュを引き継がない（停止時に除去）', async () => {
    const queryClient = new QueryClient()
    const m1 = signedInManager('uid-a', undefined, queryClient)
    seed(queryClient, profileKey('uid-a'))
    m1.stop()
    assert.equal(queryClient.getQueryCache().getAll().length, 0)
    const m2 = startManager(createFakeAdapter(), queryClient)
    m2.fake.emit(makeUser('uid-a'))
    assert.ok(!has(queryClient, profileKey('uid-a')))
    m2.stop()
  })

  await test('StrictMode 相当の start → stop → start: 停止でセッションを無効化し、再購読で新しいセッションとして復元', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const oldRef = ctx.manager.captureSession()
      const path = uniquePath('slow')
      const oldRequest = rejection(apiClient.get(path, { auth: true }))
      await until(() => requestsTo(path).length === 1)
      ctx.manager.stop()
      assert.ok((await oldRequest) instanceof ApiAbortError)
      assert.equal(ctx.manager.getState().status, 'initializing')
      ctx.manager.start()
      ctx.manager.start() // 重複呼び出し
      assert.equal(ctx.fake.listeners.size, 1)
      ctx.fake.emit(makeUser('uid-a')) // 再購読後の通知
      const s = ctx.manager.getState()
      assert.equal(s.status, 'signed-in')
      assert.notEqual(s.sessionId, oldRef.sessionId)
      assert.equal(ctx.manager.isCurrentSession(oldRef), false)
      const next = uniquePath()
      await apiClient.get(next, { auth: true })
      assert.equal(requestsTo(next).length, 1)
    } finally {
      ctx.stop()
    }
  })

  await test('manager を何度作り直してもセッション識別子が衝突しない', async () => {
    const ids = new Set()
    for (let i = 0; i < 5; i++) {
      const ctx = signedInManager('uid-a')
      ids.add(ctx.manager.getState().sessionId)
      ctx.stop()
      ctx.manager.start()
      ctx.fake.emit(makeUser('uid-a'))
      ids.add(ctx.manager.getState().sessionId)
      ctx.stop()
    }
    assert.equal(ids.size, 10)
  })

  await test('停止したライフサイクルへの古い認証状態通知は、現在の状態を更新しない', async () => {
    const ctx = startManager()
    try {
      const oldListener = [...ctx.fake.listeners][0]
      ctx.manager.stop()
      ctx.manager.start()
      ctx.fake.emit(makeUser('uid-a'))
      const before = ctx.manager.getState()
      oldListener(makeUser('uid-z'))
      oldListener(null)
      assert.equal(ctx.manager.getState(), before)
    } finally {
      ctx.stop()
    }
  })

  await test('［再現 R2-01］A の stop 前に同じ QueryClient で B を開始: A の通信は即座に中断、A の参照は失効、A の通知で B のキャッシュは消えない', async () => {
    const queryClient = new QueryClient()
    const a = signedInManager('uid-a', 'token-a', queryClient)
    let b = null
    try {
      const oldRef = a.manager.captureSession()
      const path = uniquePath('slow')
      const aRequest = rejection(apiClient.get(path, { auth: true }))
      await until(() => requestsTo(path).length === 1)
      b = startManager(createFakeAdapter(), queryClient)
      // stop を待たずに無効化されている
      assert.equal(a.manager.captureSession(), null, '置き換え後も A が参照を返した')
      assert.equal(a.manager.isCurrentSession(oldRef), false)
      assert.ok((await aRequest) instanceof ApiAbortError)
      await until(() => requestsTo(path)[0].aborted)
      b.fake.emit(makeUser('uid-b', 'token-b'))
      seed(queryClient, profileKey('uid-b'))
      // A の購読に古い null 通知・別ユーザーの通知が届いても、B の状態・キャッシュに影響しない
      const aState = a.manager.getState()
      for (const listener of [...a.fake.listeners]) listener(null)
      a.fake.emit(null)
      a.fake.emit(makeUser('uid-z'))
      assert.equal(a.manager.getState(), aState)
      assert.ok(has(queryClient, profileKey('uid-b')), 'A の通知で B のキャッシュが消えた')
      assert.equal(a.fake.listeners.size, 0, 'A の購読が残っている')
      // A の後続 stop も B の登録・キャッシュを消さない
      a.stop()
      assert.ok(has(queryClient, profileKey('uid-b')))
      const next = uniquePath()
      await apiClient.get(next, { auth: true })
      assert.equal(requestsTo(next)[0].authorization, 'Bearer token-b')
      assert.equal(b.manager.getState().user.uid, 'uid-b')
    } finally {
      a.stop()
      b?.stop()
    }
  })

  await test('［R2-01］置き換え時に A の保留中の認証操作は無効になり、完了しても状態・キャッシュに影響しない。A の新規操作も拒否', async () => {
    for (const kind of ['signIn', 'signOut']) {
      const queryClient = new QueryClient()
      const a = startManager(createFakeAdapter(), queryClient)
      let b = null
      try {
        a.fake.emit(kind === 'signIn' ? null : makeUser('uid-a'))
        a.fake.manual = true
        const running = settle(kind === 'signIn' ? a.manager.signIn('a@example.com', 'pw') : a.manager.signOut())
        await delay(5)
        b = startManager(createFakeAdapter(), queryClient)
        b.fake.emit(makeUser('uid-b', 'token-b'))
        seed(queryClient, profileKey('uid-b'))
        const aState = a.manager.getState()
        a.fake.sdkUser = makeUser('uid-a') // A の認証基盤ではログイン（ログアウトは未確認）の状態で完了する
        a.fake.ops.shift().resolve(kind === 'signIn' ? makeUser('uid-a') : undefined)
        const r = await running
        assert.ok(r.error instanceof AuthOperationCancelledError, `${kind}: got ${r.error?.name}`)
        assert.equal(a.manager.getState(), aState, `${kind}: A の状態が変わった`)
        assert.ok(has(queryClient, profileKey('uid-b')), `${kind}: B のキャッシュが消えた`)
        assert.equal(b.manager.getState().user.uid, 'uid-b')
        const callsBefore = { ...a.fake.calls }
        for (const op of ['signIn', 'signUp', 'signOut']) {
          const error = await rejection(a.manager[op]('a@example.com', 'pw'))
          assert.ok(error instanceof AuthOperationCancelledError, `${kind} 後の ${op}: got ${error?.name}`)
        }
        assert.deepEqual({ ...a.fake.calls }, callsBefore, `${kind}: 置き換え後の A が認証基盤を呼んだ`)
      } finally {
        a.stop()
        b?.stop()
      }
    }
  })

  console.log('認証操作の競合（FE02-02）')

  await test('［再現手順］A のログイン中に B への変更が通知され、その後 A の Promise が完了: B のまま、A は成功扱いにしない', async () => {
    const ctx = startManager()
    try {
      ctx.fake.emit(null)
      ctx.fake.manual = true
      const signIn = settle(ctx.manager.signIn('a@example.com', 'pw'))
      await delay(10)
      ctx.fake.emit(makeUser('uid-b')) // 他タブ等で B がログイン（sdkUser も B）
      const sessionB = ctx.manager.getState().sessionId
      ctx.fake.ops.shift().resolve(makeUser('uid-a'))
      const result = await signIn
      assert.equal(result.ok, false)
      assert.ok(result.error instanceof AuthOperationCancelledError, `got ${result.error?.name}`)
      const s = ctx.manager.getState()
      assert.equal(s.user.uid, 'uid-b')
      assert.equal(s.sessionId, sessionB)
    } finally {
      ctx.stop()
    }
  })

  await test('ログイン中・登録中に別の認証操作を始める: AuthBusyError（認証基盤を呼ばない）', async () => {
    const ctx = startManager()
    try {
      ctx.fake.emit(null)
      ctx.fake.manual = true
      for (const first of ['signIn', 'signUp']) {
        const running = settle(ctx.manager[first]('a@example.com', 'pw'))
        await delay(5)
        for (const second of ['signIn', 'signUp']) {
          const error = await rejection(ctx.manager[second]('b@example.com', 'pw'))
          assert.ok(error instanceof AuthBusyError, `${first} 中の ${second}: got ${error?.name}`)
        }
        ctx.fake.ops.shift().reject(Object.assign(new Error('x'), { code: 'auth/invalid-credential' }))
        await running
      }
      assert.deepEqual({ ...ctx.fake.calls }, { signIn: 1, signUp: 1, signOut: 0 })
      assert.equal(
        app.authError.getAuthErrorMessage(new AuthBusyError(), 'sign-in'),
        '他の認証処理を実行中です。完了してから再度お試しください',
      )
    } finally {
      ctx.stop()
    }
  })

  await test('ログアウト完了前にログイン・登録・ログアウトを始める: AuthBusyError', async () => {
    const ctx = signedInManager('uid-a')
    try {
      ctx.fake.manual = true
      const signOut = settle(ctx.manager.signOut())
      assert.equal(ctx.manager.getState().status, 'signing-out')
      for (const op of ['signIn', 'signUp']) {
        const error = await rejection(ctx.manager[op]('a@example.com', 'pw'))
        assert.ok(error instanceof AuthBusyError, `${op}: got ${error?.name}`)
      }
      assert.ok((await rejection(ctx.manager.signOut())) instanceof AuthBusyError)
      assert.equal(ctx.fake.calls.signIn + ctx.fake.calls.signUp, 0)
      ctx.fake.sdkUser = null
      ctx.fake.ops.shift().resolve()
      assert.equal((await signOut).ok, true)
      assert.equal(ctx.manager.getState().status, 'signed-out')
    } finally {
      ctx.stop()
    }
  })

  await test('停止後にログイン・登録が完了（成功・失敗とも）: 状態・画面に反映しない（AuthOperationCancelled）', async () => {
    const ctx = startManager()
    try {
      ctx.fake.emit(null)
      ctx.fake.manual = true
      const signIn = settle(ctx.manager.signIn('a@example.com', 'pw'))
      await delay(5)
      ctx.manager.stop()
      ctx.manager.start()
      ctx.fake.emit(null)
      ctx.fake.sdkUser = makeUser('uid-a') // 認証基盤には A がいるが、通知はまだ（古い操作の結果では反映しない）
      ctx.fake.ops.shift().resolve(makeUser('uid-a'))
      const r1 = await signIn
      assert.ok(r1.error instanceof AuthOperationCancelledError, `got ${r1.error?.name}`)
      assert.equal(ctx.manager.getState().status, 'signed-out', '古い操作の結果で状態が変わった')

      ctx.fake.sdkUser = null
      const signUp = settle(ctx.manager.signUp('b@example.com', 'pw'))
      await delay(5)
      ctx.manager.stop()
      ctx.manager.start()
      ctx.fake.emit(null)
      ctx.fake.ops.shift().reject(Object.assign(new Error(`raw ${DIAG_MARKER}`), { code: 'auth/email-already-in-use' }))
      const r2 = await signUp
      assert.ok(r2.error instanceof AuthOperationCancelledError, `古い操作のエラーがそのまま返った: ${r2.error?.name}`)
    } finally {
      ctx.stop()
    }
  })

  await test('通知より先に Promise が完了: 認証基盤の現在のユーザーで確定し、後から届いた通知で重複しない', async () => {
    const ctx = startManager()
    try {
      ctx.fake.emit(null)
      ctx.fake.manual = true
      const signIn = settle(ctx.manager.signIn('a@example.com', 'pw'))
      await delay(5)
      ctx.fake.sdkUser = makeUser('uid-a')
      ctx.fake.ops.shift().resolve(makeUser('uid-a'))
      assert.equal((await signIn).ok, true)
      const s = ctx.manager.getState()
      assert.equal(s.user.uid, 'uid-a')
      ctx.fake.emit(makeUser('uid-a')) // 遅れて届いた通知
      assert.equal(ctx.manager.getState().sessionId, s.sessionId)
    } finally {
      ctx.stop()
    }
  })

  await test('Promise は A で完了したが認証基盤にユーザーがいない（直後に他タブでログアウト等）: 未ログインのまま', async () => {
    const ctx = startManager()
    try {
      ctx.fake.emit(null)
      ctx.fake.manual = true
      const signIn = settle(ctx.manager.signIn('a@example.com', 'pw'))
      await delay(5)
      ctx.fake.ops.shift().resolve(makeUser('uid-a')) // sdkUser は null のまま
      const r = await signIn
      assert.ok(r.error instanceof AuthOperationCancelledError)
      assert.equal(ctx.manager.getState().status, 'signed-out')
      assert.equal((await rejection(apiClient.get(uniquePath(), { auth: true }))).reason, 'no-session')
    } finally {
      ctx.stop()
    }
  })

  await test('有効な操作の失敗はそのまま返し（画面で固定文言にする）、次の操作を始められる', async () => {
    const ctx = startManager()
    try {
      ctx.fake.emit(null)
      ctx.fake.manual = true
      const signIn = settle(ctx.manager.signIn('a@example.com', 'pw'))
      await delay(5)
      ctx.fake.ops.shift().reject(Object.assign(new Error('x'), { code: 'auth/invalid-credential' }))
      const r = await signIn
      assert.equal(app.authError.getAuthErrorCode(r.error), 'auth/invalid-credential')
      assert.equal(ctx.manager.getState().status, 'signed-out')
      ctx.fake.manual = false
      ctx.fake.nextUser = makeUser('uid-a')
      await ctx.manager.signIn('a@example.com', 'pw')
      assert.equal(ctx.manager.getState().status, 'signed-in')
    } finally {
      ctx.stop()
    }
  })

  await test('通常のログイン・ログアウト・登録・同じ UID の再ログインは従来どおり（通知が来ない場合も currentUser で確定）', async () => {
    const ctx = startManager()
    try {
      ctx.fake.emit(null)
      seed(ctx.queryClient, ['public', 'x'])
      ctx.fake.nextUser = makeUser('uid-a')
      await ctx.manager.signIn('a@example.com', 'pw')
      const first = ctx.manager.getState().sessionId
      assert.ok(!has(ctx.queryClient, ['public', 'x']), 'ログインでキャッシュが除去されていない')
      await ctx.manager.signOut()
      assert.equal(ctx.manager.getState().status, 'signed-out')
      ctx.fake.emitOnSignIn = false // 同じ UID の再ログインで通知が来ない
      await ctx.manager.signIn('a@example.com', 'pw')
      const s = ctx.manager.getState()
      assert.equal(s.status, 'signed-in')
      assert.notEqual(s.sessionId, first)
      await ctx.manager.signOut()
      ctx.fake.emitOnSignIn = true
      ctx.fake.nextUser = makeUser('uid-new')
      await ctx.manager.signUp('new@example.com', 'pw1234')
      assert.equal(ctx.manager.getState().user.uid, 'uid-new')
    } finally {
      ctx.stop()
    }
  })

  console.log('遅延した認証状態の通知と currentUser の照合（FE02-R2-02）')

  await test('［再現 R2-02-1］A のログイン中に B へ変更 → A の Promise 完了 → currentUser が B のまま遅れて A の通知: B のまま', async () => {
    const ctx = startManager()
    try {
      ctx.fake.emit(null)
      ctx.fake.manual = true
      const signIn = settle(ctx.manager.signIn('a@example.com', 'pw'))
      await delay(5)
      ctx.fake.emit(makeUser('uid-b'))
      const sessionB = ctx.manager.getState().sessionId
      ctx.fake.ops.shift().resolve(makeUser('uid-a'))
      assert.ok((await signIn).error instanceof AuthOperationCancelledError)
      ctx.fake.emit(makeUser('uid-a'), { setCurrent: false }) // 遅れて届いた A の通知（currentUser は B）
      const s = ctx.manager.getState()
      assert.equal(s.user.uid, 'uid-b', 'A に上書きされた')
      assert.equal(s.sessionId, sessionB)
    } finally {
      ctx.stop()
    }
  })

  await test('［再現 R2-02-2］sign-out-failed 中に古い null 通知と A 通知が連続（currentUser は A）: 復活せず保護したまま', async () => {
    const ctx = signedInManager('uid-a')
    try {
      ctx.fake.manual = true
      const signOut = settle(ctx.manager.signOut())
      ctx.fake.ops.shift().resolve() // 成功が返ったが currentUser には A が残る
      assert.ok((await signOut).error instanceof SignOutUnconfirmedError)
      assert.equal(ctx.manager.getState().status, 'sign-out-failed')
      ctx.fake.emit(null, { setCurrent: false }) // 古い null 通知
      assert.equal(ctx.manager.getState().status, 'sign-out-failed', '古い null 通知でログアウト済みと判定した')
      ctx.fake.emit(makeUser('uid-a')) // A の通知
      assert.equal(ctx.manager.getState().status, 'sign-out-failed', 'signed-in に戻った')
      assert.equal(ctx.manager.captureSession(), null)
      assert.equal((await rejection(apiClient.get(uniquePath(), { auth: true }))).reason, 'no-session')
      // 実際に currentUser が null になった通知ではログアウト済みへ移行する
      ctx.fake.emit(null)
      assert.equal(ctx.manager.getState().status, 'signed-out')
    } finally {
      ctx.stop()
    }
  })

  await test('ログイン中（A）に currentUser が A のまま遅れて null 通知: セッションを維持する', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const before = ctx.manager.getState()
      seed(ctx.queryClient, profileKey('uid-a'))
      ctx.fake.emit(null, { setCurrent: false })
      assert.equal(ctx.manager.getState(), before)
      assert.ok(has(ctx.queryClient, profileKey('uid-a')))
      ctx.fake.emit(makeUser('uid-b'), { setCurrent: false }) // currentUser と一致しない別ユーザーの通知も無視
      assert.equal(ctx.manager.getState(), before)
    } finally {
      ctx.stop()
    }
  })

  await test('初期化中: currentUser と一致しない通知では復元完了と判断しない（null の通知・currentUser が null でも）', async () => {
    const ctx = startManager()
    try {
      ctx.fake.sdkUser = makeUser('uid-a')
      ctx.fake.emit(null, { setCurrent: false })
      assert.equal(ctx.manager.getState().status, 'initializing', 'null 通知で未ログインと判断した')
      ctx.fake.sdkUser = null
      ctx.fake.emit(makeUser('uid-a'), { setCurrent: false })
      assert.equal(ctx.manager.getState().status, 'initializing')
      assert.equal(ctx.fake.calls.signIn, 0)
      ctx.fake.emit(makeUser('uid-a'))
      assert.equal(ctx.manager.getState().status, 'signed-in')
    } finally {
      ctx.stop()
    }
  })

  await test('ログアウト中の古い通知は確定に使わず、完了時の currentUser で確定する（Promise と通知の順序の逆転）', async () => {
    const ctx = signedInManager('uid-a')
    try {
      ctx.fake.manual = true
      const signOut = settle(ctx.manager.signOut())
      ctx.fake.sdkUser = null
      ctx.fake.ops.shift().resolve() // Promise が先
      assert.equal((await signOut).ok, true)
      assert.equal(ctx.manager.getState().status, 'signed-out')
      ctx.fake.emit(makeUser('uid-a'), { setCurrent: false }) // 遅れて届いたログアウト前の A の通知
      assert.equal(ctx.manager.getState().status, 'signed-out', '古い通知でログイン状態に戻った')
    } finally {
      ctx.stop()
    }
  })

  console.log('ログアウトの状態整合性（FE02-03）')

  await test('正常ログアウト: 即座に signing-out（旧セッション破棄・キャッシュ除去・認証付き通信拒否）→ 完了後に signed-out', async () => {
    const ctx = signedInManager('uid-a')
    try {
      seed(ctx.queryClient, profileKey('uid-a'))
      const oldRef = ctx.manager.captureSession()
      const gate = deferred()
      ctx.fake.signOutGate = gate.promise
      const statuses = []
      const unsubscribe = ctx.manager.subscribe(() => statuses.push(ctx.manager.getState().status))
      const signOut = settle(ctx.manager.signOut())
      assert.equal(ctx.manager.getState().status, 'signing-out')
      assert.ok(!has(ctx.queryClient, profileKey('uid-a')))
      assert.equal(ctx.manager.captureSession(), null)
      assert.equal(ctx.manager.isCurrentSession(oldRef), false)
      const error = await rejection(apiClient.get(uniquePath(), { auth: true }))
      assert.equal(error.reason, 'no-session', 'ログアウト中に認証付き通信が送れた')
      gate.resolve()
      assert.equal((await signOut).ok, true)
      unsubscribe()
      assert.deepEqual(statuses, ['signing-out', 'signed-out'])
      assert.equal(ctx.fake.calls.signOut, 1)
    } finally {
      ctx.stop()
    }
  })

  await test('Firebase のログアウト失敗: sign-out-failed、エラーを返し、旧セッション・キャッシュは復活しない', async () => {
    const ctx = signedInManager('uid-a')
    try {
      seed(ctx.queryClient, profileKey('uid-a'))
      const oldRef = ctx.manager.captureSession()
      ctx.fake.signOutError = Object.assign(new Error(`Firebase: ${DIAG_MARKER}`), { code: 'auth/network-request-failed' })
      const error = await rejection(ctx.manager.signOut())
      assert.equal(app.authError.getAuthErrorCode(error), 'auth/network-request-failed')
      assert.equal(ctx.manager.getState().status, 'sign-out-failed')
      assert.equal(ctx.manager.captureSession(), null)
      assert.equal(ctx.manager.isCurrentSession(oldRef), false)
      assert.ok(!has(ctx.queryClient, profileKey('uid-a')))
      assert.equal((await rejection(apiClient.get(uniquePath(), { auth: true }))).reason, 'no-session')
      // 認証基盤が同じユーザー・別のユーザーを通知しても、旧セッションを復活させない
      ctx.fake.emit(makeUser('uid-a'))
      ctx.fake.emit(makeUser('uid-b'))
      assert.equal(ctx.manager.getState().status, 'sign-out-failed')
      assert.equal((await rejection(apiClient.get(uniquePath(), { auth: true }))).reason, 'no-session')
      // 失敗中はログイン・登録も始められない
      assert.ok((await rejection(ctx.manager.signIn('a@example.com', 'pw'))) instanceof AuthBusyError)
    } finally {
      ctx.stop()
    }
  })

  await test('ログアウト失敗後の再試行で成功する', async () => {
    const ctx = signedInManager('uid-a')
    try {
      ctx.fake.signOutError = Object.assign(new Error('x'), { code: 'auth/network-request-failed' })
      await rejection(ctx.manager.signOut())
      assert.equal(ctx.manager.getState().status, 'sign-out-failed')
      ctx.fake.signOutError = null
      await ctx.manager.signOut()
      assert.equal(ctx.manager.getState().status, 'signed-out')
    } finally {
      ctx.stop()
    }
  })

  await test('失敗が返ったが認証基盤ではログアウト済み: 未ログインとして確定（エラーにしない）', async () => {
    const ctx = signedInManager('uid-a')
    try {
      ctx.fake.manual = true
      const signOut = settle(ctx.manager.signOut())
      ctx.fake.sdkUser = null
      ctx.fake.ops.shift().reject(new Error('reported failure'))
      assert.equal((await signOut).ok, true)
      assert.equal(ctx.manager.getState().status, 'signed-out')
    } finally {
      ctx.stop()
    }
  })

  await test('成功が返ったがユーザーが残っている: 確認できないため sign-out-failed（安全側）', async () => {
    const ctx = signedInManager('uid-a')
    try {
      ctx.fake.manual = true
      const signOut = settle(ctx.manager.signOut())
      ctx.fake.ops.shift().resolve() // sdkUser は A のまま
      const r = await signOut
      assert.ok(r.error instanceof SignOutUnconfirmedError, `got ${r.error?.name}`)
      assert.equal(ctx.manager.getState().status, 'sign-out-failed')
    } finally {
      ctx.stop()
    }
  })

  await test('ログアウト操作と通知の順序: 処理中の通知では確定せず完了時に確定、失敗中の null 通知（他タブ）で未ログインへ', async () => {
    const ctx = signedInManager('uid-a')
    try {
      ctx.fake.manual = true
      const signOut = settle(ctx.manager.signOut())
      ctx.fake.emit(null) // 通知が先
      assert.equal(ctx.manager.getState().status, 'signing-out')
      ctx.fake.emit(makeUser('uid-a')) // 処理中の同じユーザーの通知でも復活しない
      assert.equal(ctx.manager.getState().status, 'signing-out')
      ctx.fake.sdkUser = null
      ctx.fake.ops.shift().resolve()
      assert.equal((await signOut).ok, true)
      assert.equal(ctx.manager.getState().status, 'signed-out')

      ctx.fake.manual = false
      ctx.fake.emit(makeUser('uid-a'))
      ctx.fake.signOutError = new Error('x')
      await rejection(ctx.manager.signOut())
      assert.equal(ctx.manager.getState().status, 'sign-out-failed')
      ctx.fake.emit(null) // 他タブでログアウトされた
      assert.equal(ctx.manager.getState().status, 'signed-out')
    } finally {
      ctx.stop()
    }
  })

  await test('ログアウト中に Provider が停止: 結果は無効で、状態を更新しない', async () => {
    const ctx = signedInManager('uid-a')
    try {
      ctx.fake.manual = true
      const signOut = settle(ctx.manager.signOut())
      ctx.manager.stop()
      ctx.fake.ops.shift().reject(new Error('x'))
      const r = await signOut
      assert.ok(r.error instanceof AuthOperationCancelledError, `got ${r.error?.name}`)
      assert.equal(ctx.manager.getState().status, 'initializing')
    } finally {
      ctx.stop()
    }
  })

  console.log('セッション管理とキャッシュ')

  await test('初回の復元: initializing → signed-in / signed-out、キャッシュは消さない', async () => {
    for (const user of [makeUser('uid-a'), null]) {
      const ctx = startManager()
      try {
        seed(ctx.queryClient, ['public', 'x'])
        assert.equal(ctx.manager.getState().status, 'initializing')
        ctx.fake.emit(user)
        assert.equal(ctx.manager.getState().status, user ? 'signed-in' : 'signed-out')
        assert.ok(has(ctx.queryClient, ['public', 'x']))
      } finally {
        ctx.stop()
      }
    }
  })

  await test('ID トークンの更新（同じ UID の再通知）: セッション・キャッシュを維持し、新しいトークンを使う', async () => {
    const ctx = signedInManager('uid-a', 'token-1')
    try {
      const before = ctx.manager.getState()
      seed(ctx.queryClient, profileKey('uid-a'))
      let notified = 0
      const unsubscribe = ctx.manager.subscribe(() => notified++)
      ctx.fake.emit(makeUser('uid-a', 'token-2'))
      unsubscribe()
      assert.equal(ctx.manager.getState(), before)
      assert.equal(notified, 0)
      assert.ok(has(ctx.queryClient, profileKey('uid-a')))
      const path = uniquePath()
      await apiClient.get(path, { auth: true })
      assert.equal(requestsTo(path)[0].authorization, 'Bearer token-2')
    } finally {
      ctx.stop()
    }
  })

  await test('ユーザー A → B（他タブ）: 新しいセッション、実行中のクエリをキャンセルし、キャッシュを除去', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const idA = ctx.manager.getState().sessionId
      seed(ctx.queryClient, profileKey('uid-a'))
      const path = uniquePath('slow')
      const inflight = rejection(
        ctx.queryClient.fetchQuery({
          queryKey: ['users', 'detail', 'uid-a'],
          queryFn: ({ signal }) => apiClient.get(path, { auth: true, signal }),
          retry: false,
        }),
      )
      await until(() => requestsTo(path).length === 1)
      ctx.fake.emit(makeUser('uid-b'))
      const s = ctx.manager.getState()
      assert.equal(s.user.uid, 'uid-b')
      assert.notEqual(s.sessionId, idA)
      await inflight
      assert.equal(ctx.queryClient.getQueryCache().getAll().length, 0, 'キャッシュが残っている')
      await until(() => requestsTo(path)[0].aborted)
      ctx.fake.emit(null) // 他タブでログアウト
      assert.equal(ctx.manager.getState().status, 'signed-out')
    } finally {
      ctx.stop()
    }
  })

  await test('Firebase 未設定（adapter なし）: unavailable、signIn は AuthUnavailableError、認証付き通信は no-session', async () => {
    const manager = createAuthSessionManager(null, new QueryClient())
    manager.start()
    try {
      assert.equal(manager.getState().status, 'unavailable')
      const error = await rejection(manager.signIn('a@example.com', 'pw'))
      assert.ok(error instanceof app.authError.AuthUnavailableError)
      await manager.signOut()
      assert.equal((await rejection(apiClient.get(uniquePath(), { auth: true }))).reason, 'no-session')
    } finally {
      manager.stop()
    }
  })

  console.log('Mutation のセッション照合（FE02-05 / FE02-R2-03、実際の TanStack Query）')

  const authOf = (manager) => ({ captureSession: manager.captureSession, isCurrentSession: manager.isCurrentSession })
  /** 規約どおりの Mutation（send は認証付きの apiClient.post） */
  const guarded = (ctx, path, extra = {}) =>
    buildGuardedMutation({
      queryClient: ctx.queryClient,
      auth: authOf(ctx.manager),
      AbortError: ApiAbortError,
      send: (input) => apiClient.post(path, input, { auth: true }),
      ...extra,
    })
  /** mutate 相当（直前に開始セッションを捕捉して variables で渡す）。開始しなければ null */
  const startMutation = (ctx, options, input = { name: 'input-of-a' }) => {
    const p = startGuardedMutation({ queryClient: ctx.queryClient, auth: authOf(ctx.manager), options, input })
    return p && settle(p)
  }
  /** 誤ったユーザーへの送信がない・新しいセッションのキャッシュに副作用がないこと */
  const assertNoLeak = (ctx, path, uids) => {
    assert.equal(requestsTo(path).length, 0, `HTTP 送信が発生した: ${requestsTo(path).map((r) => r.authorization).join(', ')}`)
    for (const uid of uids) {
      assert.ok(!has(ctx.queryClient, pendingKey(uid)), `${uid} に onMutate の副作用`)
      assert.deepEqual(ctx.queryClient.getQueryData(profileKey(uid)), { fresh: true }, `${uid} のキャッシュが変更された`)
    }
  }

  await test('（対照）onMutate で捕捉する旧規約では、開始直後の切替で A の入力が B の認証情報で送信される（本検証が問題を検出できる前提）', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath()
      const auth = authOf(ctx.manager)
      const options = {
        retry: false,
        onMutate: () => ({ session: auth.captureSession() }),
        mutationFn: (input) => apiClient.post(path, input, { auth: true }),
      }
      const running = settle(ctx.queryClient.getMutationCache().build(ctx.queryClient, options).execute({ name: 'input-of-a' }))
      ctx.fake.emit(makeUser('uid-b')) // 開始直後に B へ切替
      await running
      assert.deepEqual(requestsTo(path).map((r) => r.authorization), ['Bearer token-uid-b'])
    } finally {
      ctx.stop()
    }
  })

  await test('［再現］A で開始した直後（onMutate より前）に B へ切替: 送信せず ApiAbortError、B に副作用なし', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath()
      const running = startMutation(ctx, guarded(ctx, path))
      ctx.fake.emit(makeUser('uid-b'))
      seed(ctx.queryClient, profileKey('uid-b'), { fresh: true })
      const r = await running
      assert.ok(r.error instanceof ApiAbortError, `got ${r.error?.name}`)
      assertNoLeak(ctx, path, ['uid-b'])
    } finally {
      ctx.stop()
    }
  })

  await test('［再現］グローバルな MutationCache.onMutate の非同期処理中に A → B: 送信しない', async () => {
    const gate = deferred()
    const queryClient = new QueryClient({ mutationCache: new MutationCache({ onMutate: () => gate.promise }) })
    const ctx = signedInManager('uid-a', undefined, queryClient)
    try {
      const path = uniquePath()
      const running = startMutation(ctx, guarded(ctx, path))
      await delay(10)
      ctx.fake.emit(makeUser('uid-b'))
      seed(ctx.queryClient, profileKey('uid-b'), { fresh: true })
      gate.resolve()
      const r = await running
      assert.ok(r.error instanceof ApiAbortError, `got ${r.error?.name}`)
      assertNoLeak(ctx, path, ['uid-b'])
    } finally {
      ctx.stop()
    }
  })

  await test('個別 onMutate 内の await 中に A → B: onMutate の副作用・送信を行わない', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath()
      const running = startMutation(
        ctx,
        guarded(ctx, path, {
          onMutateWork: async () => {
            ctx.fake.emit(makeUser('uid-b'))
            seed(ctx.queryClient, profileKey('uid-b'), { fresh: true })
          },
        }),
      )
      const r = await running
      assert.ok(r.error instanceof ApiAbortError, `got ${r.error?.name}`)
      assertNoLeak(ctx, path, ['uid-b'])
      assert.ok(!has(ctx.queryClient, pendingKey('uid-a')))
    } finally {
      ctx.stop()
    }
  })

  await test('mutationFn の開始前にセッションが失効（ログアウト）: 送信しない', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath()
      const running = startMutation(ctx, guarded(ctx, path))
      const signOut = settle(ctx.manager.signOut()) // 同期部分でセッションを終了する
      const r = await running
      await signOut
      assert.ok(r.error instanceof ApiAbortError, `got ${r.error?.name}`)
      assert.equal(requestsTo(path).length, 0)
    } finally {
      ctx.stop()
    }
  })

  await test('認証付き通信の前の await 中に A → B: 送信しない', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath()
      const running = startMutation(
        ctx,
        guarded(ctx, path, {
          beforeSend: async () => {
            await delay(5)
            ctx.fake.emit(makeUser('uid-b'))
            seed(ctx.queryClient, profileKey('uid-b'), { fresh: true })
          },
        }),
      )
      const r = await running
      assert.ok(r.error instanceof ApiAbortError, `got ${r.error?.name}`)
      assertNoLeak(ctx, path, ['uid-b'])
    } finally {
      ctx.stop()
    }
  })

  await test('通信前に同じ UID でログアウト・再ログイン: 旧 Mutation は送信しない（同じユーザーでも別セッション）', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath()
      const running = startMutation(
        ctx,
        guarded(ctx, path, {
          beforeSend: async () => {
            await ctx.manager.signOut()
            ctx.fake.nextUser = makeUser('uid-a')
            await ctx.manager.signIn('a@example.com', 'pw')
            seed(ctx.queryClient, profileKey('uid-a'), { fresh: true })
          },
        }),
      )
      const r = await running
      assert.ok(r.error instanceof ApiAbortError, `got ${r.error?.name}`)
      assertNoLeak(ctx, path, ['uid-a'])
    } finally {
      ctx.stop()
    }
  })

  await test('通信前に Provider が置き換わる（旧 manager の stop 前）: 送信せず、新しいキャッシュに副作用なし', async () => {
    const queryClient = new QueryClient()
    const m1 = signedInManager('uid-a', undefined, queryClient)
    let m2 = null
    try {
      const path = uniquePath()
      const running = startMutation(
        m1,
        guarded(m1, path, {
          beforeSend: async () => {
            m2 = signedInManager('uid-b', undefined, queryClient)
            seed(queryClient, profileKey('uid-b'), { fresh: true })
          },
        }),
      )
      const r = await running
      assert.ok(r.error instanceof ApiAbortError, `got ${r.error?.name}`)
      assertNoLeak(m1, path, ['uid-b'])
    } finally {
      m1.stop()
      m2?.stop()
    }
  })

  await test('通信中に同じ UID の再ログイン: 旧通信は中断され、onError・onSettled は新しいキャッシュを変更しない', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath('slow')
      const running = startMutation(ctx, guarded(ctx, path))
      await until(() => requestsTo(path).length === 1)
      await ctx.manager.signOut()
      ctx.fake.nextUser = makeUser('uid-a')
      await ctx.manager.signIn('a@example.com', 'pw')
      seed(ctx.queryClient, profileKey('uid-a'), { fresh: true })
      const r = await running
      assert.ok(r.error instanceof ApiAbortError, `got ${r.error?.name}`)
      assert.deepEqual(ctx.queryClient.getQueryData(profileKey('uid-a')), { fresh: true })
    } finally {
      ctx.stop()
    }
  })

  await test('同じ UID の再ログイン後に旧 Mutation が業務エラー・成功で完了: onError・onSuccess・onSettled は副作用なし', async () => {
    for (const outcome of ['reject', 'resolve']) {
      const ctx = signedInManager('uid-a')
      try {
        const gate = deferred()
        const running = startMutation(ctx, guarded(ctx, '', { send: () => gate.promise }))
        await delay(10)
        await ctx.manager.signOut()
        ctx.fake.nextUser = makeUser('uid-a')
        await ctx.manager.signIn('a@example.com', 'pw')
        seed(ctx.queryClient, profileKey('uid-a'), { fresh: true })
        if (outcome === 'reject') gate.reject(new Error('server error'))
        else gate.resolve({ name: 'old' })
        await running
        assert.deepEqual(ctx.queryClient.getQueryData(profileKey('uid-a')), { fresh: true }, outcome)
        assert.ok(!has(ctx.queryClient, pendingKey('uid-a')), outcome)
      } finally {
        ctx.stop()
      }
    }
  })

  await test('onSuccess 内の await 中にセッションが切り替わった: 副作用を行わない', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath()
      await startMutation(
        ctx,
        guarded(ctx, path, {
          beforeSideEffect: async () => {
            ctx.fake.emit(makeUser('uid-b'))
            seed(ctx.queryClient, profileKey('uid-b'), { fresh: true })
          },
        }),
      )
      assert.equal(requestsTo(path).length, 1)
      assert.ok(!has(ctx.queryClient, profileKey('uid-a')), '旧セッションの副作用が行われた')
      assert.deepEqual(ctx.queryClient.getQueryData(profileKey('uid-b')), { fresh: true })
    } finally {
      ctx.stop()
    }
  })

  await test('有効なセッションでは通常どおり送信し、副作用を行う。未ログインでは開始しない', async () => {
    const ctx = signedInManager('uid-a')
    try {
      const path = uniquePath()
      const r = await startMutation(ctx, guarded(ctx, path), { name: 'ok' })
      assert.equal(r.ok, true)
      assert.deepEqual(requestsTo(path).map((x) => x.authorization), ['Bearer token-uid-a'])
      const saved = ctx.queryClient.getQueryData(profileKey('uid-a'))
      assert.equal(saved.from, 'onSuccess')
      assert.equal(saved.settled, true)
      assert.ok(!has(ctx.queryClient, pendingKey('uid-a')))
      await ctx.manager.signOut()
      assert.equal(startMutation(ctx, guarded(ctx, path)), null)
    } finally {
      ctx.stop()
    }
  })

  await test('Provider の停止・再作成後は、旧セッションの参照を有効と判定しない（同じ UID でも）', async () => {
    const queryClient = new QueryClient()
    const m1 = signedInManager('uid-a', undefined, queryClient)
    const ref = m1.manager.captureSession()
    assert.equal(m1.manager.isCurrentSession(ref), true)
    m1.stop()
    assert.equal(m1.manager.isCurrentSession(ref), false)
    const m2 = signedInManager('uid-a', undefined, queryClient)
    try {
      assert.equal(m2.manager.isCurrentSession(ref), false)
      assert.equal(m1.manager.isCurrentSession(ref), false)
      const ref2 = m2.manager.captureSession()
      assert.notEqual(ref2, ref)
      assert.equal(m2.manager.isCurrentSession(ref2), true)
      // 照合は同一性で行う（同じ値を持つ別オブジェクトは一致しない）
      assert.equal(m2.manager.isCurrentSession({ ...ref2 }), false)
      assert.equal(m2.manager.isCurrentSession(null), false)
    } finally {
      m2.stop()
    }
    // 同じ manager を再開した場合も旧参照は無効
    m1.manager.start()
    m1.fake.emit(makeUser('uid-a'))
    assert.equal(m1.manager.isCurrentSession(ref), false)
    m1.stop()
  })

  await test('セッション参照に秘密情報を含まない（uid と sessionId のみ・変更不可）', async () => {
    const ctx = signedInManager('uid-a', 'secret-token-value')
    try {
      const ref = ctx.manager.captureSession()
      assert.deepEqual(Object.keys(ref).sort(), ['sessionId', 'uid'])
      assert.ok(Object.isFrozen(ref))
      assert.ok(!JSON.stringify(ref).includes('secret-token-value'))
    } finally {
      ctx.stop()
    }
  })

  console.log('Firebase 設定（環境変数）')

  await test('Firebase の環境変数: 4 つ揃った場合のみ設定あり。未設定・一部欠落なら null で、adapter も作らない', async () => {
    assert.equal(app.env.firebase, null)
    assert.equal(app.adapterModule.createAuthAdapter(), null)
    const full = {
      VITE_FIREBASE_API_KEY: 'verify-dummy-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'verify-dummy.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'verify-dummy',
      VITE_FIREBASE_APP_ID: '1:000:web:verify',
    }
    const p = await loadApp({ apiBaseUrl: mock.url, firebase: { ...full, VITE_FIREBASE_APP_ID: '   ' } })
    assert.equal(p.env.firebase, null)
    assert.equal(p.adapterModule.createAuthAdapter(), null)
    const f = await loadApp({ apiBaseUrl: mock.url, firebase: full })
    assert.deepEqual({ ...f.env.firebase }, {
      apiKey: full.VITE_FIREBASE_API_KEY,
      authDomain: full.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: full.VITE_FIREBASE_PROJECT_ID,
      appId: full.VITE_FIREBASE_APP_ID,
    })
  })

  await test('シェルの VITE_FIREBASE_* を検証環境に引き継がない（終了後は元に戻す）', async () => {
    const keys = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID']
    for (const k of keys) process.env[k] = 'leaked-from-shell'
    try {
      const isolated = await loadApp({ apiBaseUrl: mock.url })
      assert.equal(isolated.env.firebase, null)
      assert.equal(process.env.VITE_FIREBASE_API_KEY, 'leaked-from-shell', '元の環境変数に戻っていない')
    } finally {
      for (const k of keys) delete process.env[k]
    }
  })

  console.log('認証エラーの表示文言（FE02-07）')

  await test('ログイン失敗: 存在しない・パスワード違い・無効化されたアカウント等を同じ文言にし、コード・message・入力値を含めない', async () => {
    const { getAuthErrorMessage } = app.authError
    const codes = [
      'auth/invalid-credential',
      'auth/user-not-found',
      'auth/wrong-password',
      'auth/invalid-email',
      'auth/invalid-login-credentials',
      'auth/user-disabled',
    ]
    const messages = codes.map((code) =>
      getAuthErrorMessage(Object.assign(new Error(`Firebase: Error (${code}). victim@example.com ${DIAG_MARKER}`), { code }), 'sign-in'),
    )
    assert.equal(new Set(messages).size, 1, JSON.stringify(messages))
    assert.equal(messages[0], 'メールアドレスまたはパスワードが正しくありません')
  })

  await test('登録失敗（email-already-in-use）: アカウントの存在を断定しない文言で、次の操作（ログイン）を案内', async () => {
    const text = app.authError.getAuthErrorMessage(Object.assign(new Error('x'), { code: 'auth/email-already-in-use' }), 'sign-up')
    assert.equal(text, 'このメールアドレスでは登録できませんでした。既にアカウントをお持ちの場合はログインしてください')
  })

  await test('各エラー・未知のエラー・非オブジェクト: 固定文言のみ（Firebase の message・コードを出さない）', async () => {
    const { getAuthErrorMessage } = app.authError
    const cases = [
      ['auth/too-many-requests', 'sign-in', '試行回数が上限'],
      ['auth/network-request-failed', 'sign-up', 'サーバーに接続できませんでした'],
      ['auth/weak-password', 'sign-up', '要件を満たしていません'],
      ['auth/password-does-not-meet-requirements', 'sign-up', '要件を満たしていません'],
      ['auth/invalid-email', 'sign-up', '形式が正しくありません'],
      ['auth/operation-not-allowed', 'sign-up', '利用できません'],
      ['auth/internal-error', 'sign-in', 'ログインに失敗しました'],
      ['auth/internal-error', 'sign-up', 'ユーザー登録に失敗しました'],
      ['auth/internal-error', 'sign-out', 'ログアウトに失敗しました'],
    ]
    for (const [code, action, expected] of cases) {
      const text = getAuthErrorMessage(Object.assign(new Error(`Firebase: ${code} ${DIAG_MARKER}`), { code }), action)
      assert.ok(text.includes(expected), `${code}/${action}: ${text}`)
      assert.ok(!text.includes('auth/') && !text.includes(DIAG_MARKER) && !text.includes('Firebase'), text)
    }
    for (const raw of [new Error(DIAG_MARKER), DIAG_MARKER, null, undefined, { code: 42 }, { code: `x/${DIAG_MARKER}` }]) {
      assert.equal(getAuthErrorMessage(raw, 'sign-in'), 'ログインに失敗しました')
    }
  })

  console.log('ログイン後の戻り先の検証（FE02-04）')

  await test('安全なアプリ内パスのみ許可（正規化して返す。query・fragment を保持）', async () => {
    const { toSafeInternalPath, getPostLoginPath } = app.redirect
    assert.equal(toSafeInternalPath('/mypage'), '/mypage')
    assert.equal(toSafeInternalPath('/transactions/7?tab=chat#latest'), '/transactions/7?tab=chat#latest')
    assert.equal(toSafeInternalPath('/a/../mypage'), '/mypage')
    assert.equal(toSafeInternalPath('/products/new?draft=1'), '/products/new?draft=1')
    assert.equal(getPostLoginPath({ from: '/products/new' }), '/products/new')
  })

  await test('［再現］正規化後に二重スラッシュになる入力（/x/..//example.invalid 等）を拒否', async () => {
    const { toSafeInternalPath, getPostLoginPath } = app.redirect
    for (const value of [
      '/x/..//example.invalid',
      '/x/..//example.invalid/path?q=1#h',
      '/a/b/../..//evil.example',
      '/.//evil.example',
      '/x/%2e%2e//evil.example',
      '/x/%2E%2E//evil.example',
      '/x/.%2e//evil.example',
      '/x/../..//evil.example',
    ]) {
      assert.equal(toSafeInternalPath(value), null, `許可された: ${value} → ${toSafeInternalPath(value)}`)
      assert.equal(getPostLoginPath({ from: value }), '/')
    }
  })

  await test('ログイン・登録画面自身は表記違い（大文字小文字・末尾スラッシュ・エンコード・query）も拒否', async () => {
    const { toSafeInternalPath } = app.redirect
    for (const value of ['/login', '/LOGIN', '/Login/', '/login//', '/login?next=/x', '/login#x', '/%6Cogin', '/register', '/REGISTER/', '/x/../register']) {
      assert.equal(toSafeInternalPath(value), null, `許可された: ${value}`)
    }
    assert.equal(toSafeInternalPath('/login-help'), '/login-help', '別のパスまで拒否している')
  })

  await test('外部 URL・プロトコル相対・バックスラッシュ・制御文字・スキーム・不正な state を拒否', async () => {
    const { toSafeInternalPath, getPostLoginPath } = app.redirect
    const bad = [
      'https://evil.example/',
      '//evil.example/x',
      '///evil.example',
      '/\\evil.example',
      '\\\\evil.example',
      '/x\\..\\..\\evil',
      '/\t/evil.example',
      '/\n/evil.example',
      '/x\u0000',
      'javascript:alert(1)',
      'mypage',
      '',
      `/${'a'.repeat(3000)}`,
      42,
      null,
      { toString: () => '/mypage' },
    ]
    for (const value of bad) assert.equal(toSafeInternalPath(value), null, `許可された: ${JSON.stringify(value)}`)
    for (const state of [null, undefined, 'x', [], { from: '//evil.example' }, { from: ['/mypage'] }]) {
      assert.equal(getPostLoginPath(state), '/')
    }
  })

  await test('入力チェック: 空・形式不正・短いパスワード・確認不一致を検出', async () => {
    const { validateLoginInput, validateRegisterInput } = app.validation
    assert.ok(validateLoginInput('', 'pw'))
    assert.ok(validateLoginInput('not-an-email', 'pw'))
    assert.ok(validateLoginInput('a@example.com', ''))
    assert.equal(validateLoginInput(' a@example.com ', 'pw'), null)
    assert.ok(validateRegisterInput('a@example.com', '12345', '12345'))
    assert.ok(validateRegisterInput('a@example.com', '123456', '123457'))
    assert.equal(validateRegisterInput('a@example.com', '123456', '123456'), null)
  })
} catch (error) {
  results.push({ name: '初期化', ok: false })
  console.log(`  FAIL 初期化または実行に失敗: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  await cleanup.run()
}

// 検証終了時に遅れて発生した未処理 rejection も失敗として扱う
await delay(300)
await flushRejections()
if (unhandled.length > attributed) {
  results.push({ name: '終了時の未処理 rejection', ok: false })
  console.log(`  FAIL 終了時に想定外の未処理 rejection: ${unhandled.slice(attributed).join(', ')}`)
}
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed === 0 ? 0 : 1)
