// FE-05（マイページ・購入確認・購入状況の確認・取引詳細）の画面の主要動作確認。
// 実行: node scripts/verify/transactions-ui.verify.mjs
//   Chrome の場所は CHROME_PATH で指定できる（既定は macOS の Google Chrome）。
//
// 購入確認画面は router.tsx に未登録（統合作業で登録）のため、検証用ルーター（fixtures/transactions-router.tsx）を
// Vite dev server で配信し、headless Chrome を DevTools Protocol で操作する。
// 認証基盤は fixtures/fake-firebase-adapter.ts（Firebase に接続しない）、API は契約準拠のモック（正式 API に接続しない）。
// 通信はループバック（127.0.0.1）のみであることも確認する。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createCleanup } from './cleanup.mjs'
import { withIsolatedEnv } from './env.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const realAdapterPath = join(root, 'src/features/auth/lib/firebase-adapter.ts')
const fakeAdapterPath = join(root, 'scripts/verify/fixtures/fake-firebase-adapter.ts')
const chromePath = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(chromePath)) {
  console.error(`Chrome が見つかりません: ${chromePath}（CHROME_PATH で指定してください）`)
  process.exit(2)
}

const PYTHON_BOOK = '0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01' // FE-03 と同じサンプル商品 ID（1800 円）
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
const cleanup = createCleanup()

const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })

const tempDir = async (prefix) => {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  cleanup.defer(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  return dir
}

const fakeAdapterPlugin = () => ({
  name: 'verify-fake-firebase-adapter',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!source.includes('firebase-adapter')) return null
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
    return resolved && resolved.id.split('?')[0] === realAdapterPath ? fakeAdapterPath : null
  },
})

async function startDevServer() {
  const envDir = await tempDir('verify-env-')
  const cacheDir = await tempDir('verify-vite-cache-')
  const port = await freePort()
  const server = await withIsolatedEnv({VITE_API_BASE_URL:"https://fixture.invalid"}, () =>
    createServer({
      root,
      envDir,
      cacheDir,
      logLevel: 'error',
      plugins: [fakeAdapterPlugin()],
      server: { port, strictPort: true, host: '127.0.0.1', hmr: false },
    }),
  )
  cleanup.defer(() => server.close())
  await server.listen()
  return `http://127.0.0.1:${port}/scripts/verify/fixtures/transactions-router.html`
}

async function launchChrome() {
  const port = await freePort()
  const userDataDir = await tempDir('verify-chrome-')
  const proc = spawn(
    chromePath,
    ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, 'about:blank'],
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
  let nextId = 0
  const pending = new Map()
  const handlers = new Map()
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    } else if (msg.method) handlers.get(msg.method)?.(msg.params)
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  return { send, evaluate, on: (m, h) => handlers.set(m, h) }
}

const READ_STATE = `({
  hash: location.hash,
  main: document.querySelector('main')?.innerText ?? '',
  buttons: [...document.querySelectorAll('main button')].map((b) => ({ text: b.innerText, disabled: b.disabled })),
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
  const base = await startDevServer()
  const page = await launchChrome()
  await page.send('Page.enable')
  await page.send('Network.enable')
  const external = []
  page.on('Network.requestWillBeSent', ({ request }) => {
    const url = new URL(request.url)
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) && !['data:','blob:'].includes(url.protocol)) external.push(url.origin)
  })

  const read = () => page.evaluate(READ_STATE)
  async function waitFor(predicate, message, timeout = 8000) {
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
    throw new Error(`タイムアウト（${message}）。最後の状態: ${JSON.stringify(last)?.slice(0, 600)}`)
  }
  /** ログイン済み（フェイク）・モック初期化の状態でページを読み込み直す */
  async function start(uid = 'uid-alice', hash = '#/mypage') {
    await page.send('Page.navigate', { url: `${base}#/` })
    await waitFor((s) => s.main.includes('home'), '初期ページ')
    const email = uid === 'uid-bob' ? 'bob@example.com' : 'alice@example.com'
    await page.evaluate(`(() => { localStorage.clear(); localStorage.setItem('fake-auth:user', ${JSON.stringify(JSON.stringify({ uid, email }))}) })()`)
    await page.send('Page.navigate', { url: `${base}${hash}` })
    await delay(100)
    await page.evaluate('location.reload()')
    await delay(200)
    await page.evaluate('window.__mock.setLatency(60)')
  }
  const go = (hash) => page.evaluate(`location.hash = ${JSON.stringify(hash)}`)
  const mock = (expr) => page.evaluate(`window.__mock.${expr}`)
  const calls = () => mock('calls()')
  const clickButton = (text, times = 1) =>
    page.evaluate(`(() => {
      const b = [...document.querySelectorAll('main button')].find((x) => x.innerText.includes(${JSON.stringify(text)}))
      if (!b) throw new Error('ボタンがありません: ' + ${JSON.stringify(text)})
      for (let i = 0; i < ${times}; i++) b.click()
    })()`)
  const clickLink = (text) =>
    page.evaluate(`(() => {
      const a = [...document.querySelectorAll('main a[href*="/transactions/"]')].find((x) => x.innerText.includes(${JSON.stringify(text)}))
      if (!a) throw new Error('リンクがありません: ' + ${JSON.stringify(text)})
      a.click()
    })()`)
  const openPurchase = async (itemId = PYTHON_BOOK) => {
    await go(`#/products/${itemId}/purchase`)
    return waitFor((s) => s.main.includes('購入内容の確認') && s.buttons.some((b) => b.text.includes('で購入する')), '購入確認画面')
  }
  const isTxPath = (s) => /^#\/transactions\/[0-9a-f-]{36}$/.test(s.hash)

  console.log('マイページ')

  await test('プロフィール・出品一覧（取り下げ済みを除く）・販売履歴・購入履歴とモックの注記を表示する', async () => {
    await start()
    const s = await waitFor((x) => x.main.includes('モックユーザー') && x.main.includes('販売履歴') && x.main.includes('卓上ライト') && !x.main.includes('読み込み中'), 'マイページ')
    assert.ok(s.main.includes('モックデータ'))
    assert.ok(s.main.includes('電卓'))
    assert.ok(!s.main.includes('マグカップ'), '取り下げ済みが既定の一覧に出ている')
    assert.ok(s.main.includes('発送待ち'), '販売履歴の取引状態')
    assert.ok(s.main.includes('まだ購入した商品はありません'))
    await clickButton('取り下げ済み')
    await waitFor((x) => x.main.includes('マグカップ') && x.main.includes('出品取り消し'), '取り下げ済みの一覧')
  })

  await test('表示名の編集: 空白のみはエラー、前後の空白を除いて保存し表示を更新する', async () => {
    await clickButton('表示名を編集')
    await waitFor((x) => x.buttons.some((b) => b.text === '保存'), '編集フォーム')
    const setInput = (v) =>
      page.evaluate(`(() => {
        const el = document.querySelector('#mypage-display-name')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)})
        el.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
    await setInput('　 ')
    await clickButton('保存')
    await waitFor((x) => x.main.includes('表示名を入力してください'), '検証エラー')
    assert.equal((await calls()).U3, 0)
    await setInput('  はなこ ')
    await clickButton('保存')
    await waitFor((x) => x.main.includes('表示名を変更しました') && x.main.includes('はなこ'), '保存後の表示')
    assert.equal((await calls()).U3, 1)
  })

  console.log('購入')

  await test('正常な購入: 価格・出品者・擬似決済の説明を表示し、購入後は取引詳細へ（購入者・発送待ち）、購入履歴に反映', async () => {
    await start()
    const s = await openPurchase()
    assert.ok(s.main.includes('Python入門 教科書') && s.main.includes('￥1,800') && s.main.includes('サンプル出品者'))
    assert.ok(s.main.includes('擬似決済') && s.main.includes('請求'))
    assert.ok(s.main.includes('購入をやめて戻る'))
    await clickButton('で購入する')
    const t = await waitFor((x) => isTxPath(x) && x.main.includes('取引詳細'), '取引詳細')
    assert.ok(t.main.includes('発送待ち') && t.main.includes('購入者') && t.main.includes('￥1,800'))
    assert.ok(t.buttons.some((b) => b.text.includes('キャンセル')) && !t.buttons.some((b) => b.text.includes('発送')))
    assert.equal((await calls()).T1, 1)
    assert.equal((await mock(`itemStatus('${PYTHON_BOOK}')`)).status, 'reserved')
    await go('#/mypage')
    await waitFor((x) => x.main.includes('購入履歴') && x.main.includes('Python入門 教科書'), '購入履歴')
  })

  await test('自分の商品は購入不可（購入ボタンを表示しない）', async () => {
    await start()
    const [own] = await mock(`itemIdsOfSeller('uid-alice', 'listed')`)
    await go(`#/products/${own}/purchase`)
    const s = await waitFor((x) => x.main.includes('自分が出品した商品は購入できません'), '購入不可の表示')
    assert.ok(!s.buttons.some((b) => b.text.includes('で購入する')))
  })

  await test('二重操作の防止: 購入ボタンの連打でも購入 POST は 1 回、送信中はボタンが無効', async () => {
    await start()
    await openPurchase()
    await mock('setLatency(600)')
    await clickButton('で購入する', 3)
    const s = await waitFor((x) => x.buttons.some((b) => b.text.includes('購入処理中') && b.disabled), '送信中の表示')
    assert.ok(s)
    await waitFor(isTxPath, '取引詳細')
    assert.equal((await calls()).T1, 1)
  })

  await test('価格変更（409 price_changed）: 最新価格を表示して再確認を求め、自動で再送しない。再確認後は最新価格で購入', async () => {
    await start()
    await openPurchase()
    await mock(`setItemPrice('${PYTHON_BOOK}', 2000)`)
    await clickButton('で購入する')
    const s = await waitFor((x) => x.main.includes('価格が変更されました') && x.main.includes('￥2,000'), '価格変更の表示')
    assert.ok(!s.main.includes('￥1,800'))
    await delay(800)
    assert.equal((await calls()).T1, 1, '購入 POST が再送された')
    await clickButton('で購入する')
    const t = await waitFor((x) => isTxPath(x) && x.main.includes('取引詳細'), '取引詳細')
    assert.ok(t.main.includes('￥2,000'))
    assert.equal((await calls()).T1, 2)
  })

  console.log('購入結果が不明な場合の確認（§6.1）')

  await test('購入成立後の通信障害: 「購入状況を確認中」→ 自分の取引が見つかり取引詳細へ（POST は 1 回）', async () => {
    await start()
    await openPurchase()
    await mock('setLatency(500)')
    await mock(`injectFault('T1', 'network-after')`)
    await clickButton('で購入する')
    await waitFor((x) => x.main.includes('購入状況を確認中'), '確認中の表示')
    await waitFor((x) => isTxPath(x) && x.main.includes('取引詳細'), '既存の取引詳細へ遷移')
    assert.equal((await calls()).T1, 1)
  })

  await test('購入前の通信障害: 商品が販売中なら「購入は未確定」と最新価格・再確認・「この価格で購入する」を表示、自動再送しない', async () => {
    await start()
    await openPurchase()
    await mock(`injectFault('T1', 'network-before')`)
    await clickButton('で購入する')
    const s = await waitFor((x) => x.main.includes('購入はまだ確定していません'), '未確定の表示')
    assert.ok(s.buttons.some((b) => b.text.includes('この価格で購入する（￥1,800）')))
    assert.ok(s.buttons.some((b) => b.text.includes('購入状況を再確認')))
    assert.ok(!s.main.includes('購入できませんでした'), '購入失敗と断定している')
    await delay(800)
    const before = await calls()
    assert.equal(before.T1, 1)
    await clickButton('購入状況を再確認')
    await waitFor((x) => x.main.includes('購入はまだ確定していません'), '再確認後も未確定')
    const after = await calls()
    assert.equal(after.T1, 1, '再確認で購入 POST をした')
    assert.ok(after.T2 > before.T2, '再確認で取引一覧を取得していない')
    await clickButton('この価格で購入する')
    await waitFor(isTxPath, '明示的な再購入で取引詳細へ')
    assert.equal((await calls()).T1, 2)
  })

  await test('確認のための取得に失敗: 「確認中」のまま再確認ボタンを表示し、再確認で結果を表示する', async () => {
    await start()
    await openPurchase()
    await mock(`injectFault('T1', 'server-error')`)
    await mock(`injectFault('T2', 'network-before')`)
    await clickButton('で購入する')
    const s = await waitFor((x) => x.main.includes('購入状況を取得できませんでした'), '取得失敗')
    assert.ok(s.main.includes('購入状況を確認中'))
    await clickButton('購入状況を再確認')
    await waitFor((x) => x.main.includes('購入はまだ確定していません'), '再確認後の結果')
    assert.equal((await calls()).T1, 1)
  })

  await test('他の利用者が購入済み（409 item_not_purchasable）: 確認の結果「他の利用者が購入しました」', async () => {
    await start()
    await openPurchase()
    await mock(`purchaseByOther('${PYTHON_BOOK}')`)
    await clickButton('で購入する')
    await waitFor((x) => x.main.includes('他の利用者が購入しました'), '他の利用者の購入')
  })

  await test('キャンセル済みの自分の取引は購入成功とみなさない（再販売後に他の人が購入）', async () => {
    await start()
    await openPurchase()
    await clickButton('で購入する')
    await waitFor((x) => isTxPath(x) && x.buttons.some((b) => b.text.includes('キャンセル')), '取引詳細')
    await clickButton('キャンセル')
    await waitFor((x) => x.main.includes('取引をキャンセルしました'), 'キャンセル')
    await openPurchase()
    await mock(`purchaseByOther('${PYTHON_BOOK}')`)
    await clickButton('で購入する')
    const s = await waitFor((x) => x.main.includes('他の利用者が購入しました') || isTxPath(x), '確認結果')
    assert.ok(!isTxPath(s), 'キャンセル済みの取引に遷移した')
  })

  await test('出品取り下げ（404）: 購入できない旨を表示', async () => {
    await start()
    await openPurchase()
    await mock(`withdrawItem('${PYTHON_BOOK}')`)
    await clickButton('で購入する')
    await waitFor((x) => x.main.includes('この商品は購入できません') && x.main.includes('出品が取り消された'), '取り下げの表示')
  })

  console.log('取引詳細・状態遷移・権限')

  await test('出品者: 販売履歴から取引詳細へ → 発送（受取待ち）→ キャンセル・発送ボタンは消える', async () => {
    await start()
    await waitFor((x) => x.main.includes('電卓') && x.main.includes('発送待ち'), 'マイページの販売履歴')
    await clickLink('電卓')
    const s = await waitFor((x) => isTxPath(x) && x.main.includes('取引詳細'), '取引詳細')
    assert.ok(s.main.includes('出品者') && s.main.includes('サンプル購入者'))
    assert.ok(s.buttons.some((b) => b.text.includes('発送')))
    await clickButton('発送したことを通知する')
    const t = await waitFor((x) => x.main.includes('発送を通知しました') && x.main.includes('受取待ち'), '発送後')
    assert.ok(!t.buttons.some((b) => b.text.includes('キャンセル') || b.text.includes('発送')))
    assert.equal((await calls()).T4, 1)
  })

  await test('購入者: 発送ボタンはなく、出品者の発送後に受取確認（取引完了・商品は売り切れ）', async () => {
    await start('uid-bob', '#/mypage')
    await waitFor((x) => x.main.includes('マイページ') && x.main.includes('販売履歴') && !x.main.includes('プロフィールを読み込み中'), 'bob のマイページ')
    const [own] = await mock(`itemIdsOfSeller('uid-alice', 'listed')`)
    await go(`#/products/${own}/purchase`)
    await waitFor((x) => x.buttons.some((b) => b.text.includes('で購入する')), '購入確認')
    await clickButton('で購入する')
    const s = await waitFor((x) => isTxPath(x) && x.main.includes('取引詳細'), '取引詳細')
    assert.ok(!s.buttons.some((b) => b.text.includes('発送')), '購入者に発送ボタンがある')
    assert.ok(!s.buttons.some((b) => b.text.includes('受け取り')), '発送前に受取確認ボタンがある')
    const txId = s.hash.split('/').pop()
    // 出品者（alice）による発送を再現する
    await page.evaluate(`window.__mockRequest('/api/transactions/${txId}/ship', { method: 'POST', actorUid: 'uid-alice' })`)
    await go('#/mypage')
    await waitFor((x) => x.main.includes('購入履歴'), 'マイページ')
    await go(s.hash)
    await waitFor((x) => x.main.includes('受取待ち') && x.buttons.some((b) => b.text.includes('受け取りを確認')), '発送後の取引詳細（再取得）')
    await clickButton('受け取りを確認')
    const t = await waitFor((x) => x.main.includes('取引が完了しました') && x.main.includes('取引完了'), '完了')
    assert.ok(!t.buttons.some((b) => b.text.includes('キャンセル')))
    assert.equal((await mock(`itemStatus('${own}')`)).status, 'sold')
  })

  await test('当事者以外は取引を表示しない（取引が見つかりません）', async () => {
    await start()
    await openPurchase()
    await clickButton('で購入する')
    const s = await waitFor((x) => isTxPath(x) && x.main.includes('取引詳細'), '取引詳細')
    await page.evaluate(`window.__fakeAuth.external('uid-bob')`)
    const t = await waitFor((x) => x.hash === s.hash && x.main.includes('取引が見つかりません'), 'bob からは見えない')
    assert.ok(!t.main.includes('Python入門'))
  })

  console.log('認証セッションの変更')

  await test('購入 POST の通信中にユーザーが切り替わると、旧セッションの結果で画面遷移・表示をせず、商品の状態も変えない', async () => {
    await start()
    await openPurchase()
    await mock('setLatency(1500)')
    await clickButton('で購入する')
    await waitFor((x) => x.buttons.some((b) => b.text.includes('購入処理中')), '送信中')
    await page.evaluate(`window.__fakeAuth.external('uid-bob')`)
    await delay(2500)
    const s = await read()
    assert.equal(s.hash, `#/products/${PYTHON_BOOK}/purchase`, '旧セッションの結果で遷移した')
    assert.ok(!s.main.includes('購入状況を確認中') && !s.main.includes('購入できませんでした'))
    // 往路の遅延中（750ms 以内）に切り替えたため、通常のモック処理は状態を変更しない
    assert.equal((await calls()).T1, 1)
    assert.equal((await mock(`itemStatus('${PYTHON_BOOK}')`)).status, 'listed', '旧セッションの購入で商品が reserved になった')
  })

  await test('購入状況の確認中にユーザーが切り替わると確認処理を終了し、旧セッションの結果を表示しない', async () => {
    await start()
    await openPurchase()
    await mock(`injectFault('T1', 'network-after')`)
    await mock('setLatency(1500)')
    await clickButton('で購入する')
    await waitFor((x) => x.main.includes('購入状況を確認中'), '確認中')
    await page.evaluate(`window.__fakeAuth.external('uid-bob')`)
    await delay(3000)
    const s = await read()
    assert.equal(s.hash, `#/products/${PYTHON_BOOK}/purchase`, '旧セッションの確認結果で取引画面へ遷移した')
    assert.ok(!s.main.includes('購入状況を確認中'), '確認中の表示が残っている')
    // bob から見ると商品は取引中（alice の購入はサーバー側で成立している）
    await waitFor((x) => x.main.includes('この商品は現在購入できません'), 'bob の画面')
  })

  const field = (selector, value) =>
    page.evaluate(`(()=>{
 const el=document.querySelector(${JSON.stringify(selector)})
 Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,${JSON.stringify(value)})
 el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))
 })()`)
  const nameField = 'input[id$="-name"]'
  const description = () => page.evaluate("document.querySelector('textarea').value")
  await test('403 の区別・登録失敗後の再開・409 後の本人確認', async () => {
    await start('uid-alice', '#/')
    await page.evaluate("window.fixture.registrationMode='forbidden';window.__fakeAuth.external('uid-bob')")
    await go('#/products/new')
    await waitFor((s) => s.main.includes('登録状況を確認できません'), '権限エラー')
    await page.evaluate("window.fixture.registrationMode='user_not_registered'")
    await clickButton('再試行')
    await waitFor((s) => s.main.includes('登録を完了'), '内部登録')
    await field('main input', '  再開  ')
    await clickButton('登録を完了', 2)
    await waitFor((s) => s.main.includes('登録を確認できません'), '登録失敗')
    await clickButton('登録を完了')
    await waitFor((s) => s.main.includes('AIで説明文'), '保護画面')
    assert.deepEqual(await page.evaluate('window.fixture.registration'), [
      { display_name: '再開' },
      { display_name: '再開' },
    ])
  })
  await test('AI 生成・編集中の保護・採用・429 待機・通信失敗', async () => {
    await start('uid-alice', '#/products/new')
    await waitFor((s) => s.main.includes('AIで説明文'), '出品画面')
    await field(nameField, ' 資料 ')
    await field('textarea', '原文')
    await field('.listing-ai input', ' 補足 ')
    await field('input[id$="-price"]', '2500')
    await clickButton('AIで説明文', 2)
    await field('textarea', '手入力')
    await waitFor((s) => s.main.includes('上書きして採用'), '生成結果')
    assert.equal(await description(), '手入力')
    assert.deepEqual(await page.evaluate('fixture.ai'), [{ auth: true, data: { name: '資料', notes: '補足' } }])
    await clickButton('上書きして採用')
    assert.equal(await description(), '候補 <b>文字</b>')
    await field('textarea', '編集後')
    await page.evaluate("fixture.mode='limit'")
    await clickButton('AIで説明文')
    await waitFor((s) => s.main.includes('再試行まで'), '429')
    assert.equal(await page.evaluate("document.querySelector('.listing-ai button').disabled"), true)
    await waitFor((s) => s.main.includes('再試行できます'), '待機終了')
    assert.equal(await page.evaluate('fixture.ai.length'), 2)
    await page.evaluate("fixture.mode='offline'")
    await clickButton('AIで説明文')
    await delay(550)
    assert.equal(await description(), '編集後')
    assert.equal(await page.evaluate('fixture.ai.length'), 3)
    assert.ok(!(await read()).main.includes('private diagnostic'))
  })
  await test('AI 生成中の画面離脱とアカウント切替', async () => {
    for (const action of ["location.hash='#/'", "window.__fakeAuth.external('uid-bob')"]) {
      await start('uid-alice', '#/products/new')
      await waitFor((s) => s.main.includes('AIで説明文'), 'フォーム')
      await field(nameField, '試験')
      await clickButton('AIで説明文')
      await waitFor((s) => s.main.includes('生成中'), '生成中')
      await page.evaluate(action)
      await delay(550)
      assert.ok(!(await read()).main.includes('候補'))
    }
  })
  const prepareListing = async () => {
    await start('uid-alice', '#/products/new')
    await waitFor((s) => s.main.includes('AIで説明文'), '出品画面')
    await field(nameField, '新品テスト')
    await field('textarea', '説明')
    await field('input[id$="-price"]', '2500')
    await field('select', await page.evaluate("document.querySelector('select').options[1].value"))
    await field('select[id$="-condition"]', 'good')
    await page.evaluate(`(async()=>{
 const c=document.createElement('canvas')
 const blob=await new Promise(r=>c.toBlob(r))
 const dt=new DataTransfer()
 for(const name of ['a.png','b.png','c.png'])dt.items.add(new File([blob],name,{type:'image/png'}))
 const input=document.querySelector('input[type=file]')
 input.files=dt.files
 input.dispatchEvent(new Event('change',{bubbles:true}))
 })()`)
    await waitFor((s) => s.main.includes('c.png') && !s.main.includes('確認中'), '画像')
    await page.evaluate(`document.querySelector('[aria-label="3枚目を削除"]').click()`)
    await page.evaluate(`document.querySelector('[aria-label="2枚目を前へ移動"]').click()`)
  }
  await test('期限切れと invalid_image から明示操作で再アップロード', async () => {
    await prepareListing()
    await page.evaluate("fixture.mode='expired';fixture.failImage=0")
    await clickButton('出品する')
    await waitFor((s) => s.main.includes('有効期限が切れました'), '期限切れ')
    assert.equal(await page.evaluate('fixture.items.length'), 0)
    await page.evaluate("fixture.mode='invalid'")
    await clickButton('出品する')
    await waitFor((s) => s.main.includes('画像が無効'), '無効な画像')
    assert.equal(await page.evaluate('fixture.items.length'), 1)
    await page.evaluate("fixture.mode='normal'")
    await clickButton('出品する')
    await waitFor((s) => s.main.includes('商品を編集する'), '再選択不要で復旧')
    const { uploads, items } = await page.evaluate('fixture')
    assert.equal(uploads.length, 6)
    assert.deepEqual(
      items[1].image_ids,
      uploads.slice(4).map((u) => u.id),
    )
  })
  await test('アップロード中・出品中のユーザー切替で旧IDと画面遷移を破棄', async () => {
    for (const mode of ['uploadSlow', 'createSlow']) {
      await prepareListing()
      await page.evaluate("fixture.mode='" + mode + "';fixture.failImage=0")
      await clickButton('出品する')
      await waitFor((s) => s.main.includes(mode === 'uploadSlow' ? 'アップロード中' : '出品中…'), '処理開始')
      await page.evaluate("window.__fakeAuth.external('uid-bob')")
      await delay(850)
      const state = await read()
      assert.equal(state.hash, '#/products/new')
      assert.ok(!state.main.includes('a.png'))
      assert.equal(await page.evaluate('fixture.items.length'), mode === 'uploadSlow' ? 0 : 1)
    }
  })
  await test('画像並べ替え・削除・部分失敗復旧、出品・署名URL再取得、編集、取り下げ', async () => {
    await prepareListing()
    await clickButton('出品する', 2)
    await waitFor((s) => s.main.includes('アップロードできなかった'), '部分失敗')
    await clickButton('出品する')
    await waitFor((s) => s.main.includes('商品を編集する'), '詳細')
    await delay(350)
    const result = await page.evaluate('window.fixture')
    assert.deepEqual(
      result.uploads.map((u) => u.name),
      ['b.png', 'a.png', 'a.png'],
    )
    assert.ok(result.uploads.every((u) => u.auth && u.multipart))
    assert.deepEqual(result.items[0].image_ids, [result.uploads[0].id, result.uploads[2].id])
    assert.ok(result.reads.length && result.reads.every((value) => !value))
    await page.evaluate(
      "fixture.broken=true;document.querySelectorAll('main img').forEach(img=>img.dispatchEvent(new Event('error')))",
    )
    await waitFor((s) => s.main.includes('画像なし'), '画像の代替表示')
    await delay(300)
    assert.equal(await page.evaluate('fixture.reads.length'), result.reads.length + 1)
    await page.evaluate('fixture.broken=false')
    await page.evaluate("document.querySelector('main a[href$=edit]').click()")
    await waitFor((s) => s.main.includes('変更を保存する'), '編集')
    await field(nameField, '変更済み')
    await clickButton('変更を保存する')
    await waitFor((s) => s.main.includes('保存しました'), '保存')
    assert.deepEqual(await page.evaluate('fixture.items[1]'), { name: '変更済み' })
    await clickButton('出品を取り下げる')
    await clickButton('取り下げる')
    await waitFor((s) => s.main.includes('取り下げ済み'), '取り下げ')
    const hash = (await read()).hash.replace('/edit', '')
    await go(hash)
    await waitFor((s) => s.main.includes('出品取り消し'), '本人の詳細')
    assert.equal(await page.evaluate('fixture.reads.at(-1)'), true)
  })

  await test('通信はループバックのみ（外部への通信なし）', () => {
    assert.deepEqual([...new Set(external)], [])
  })
} catch (error) {
  console.error(`検証の準備に失敗しました: ${error instanceof Error ? error.message : String(error)}`)
  results.push({ name: 'setup', ok: false })
} finally {
  await cleanup.run()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length} / ${results.length} passed`)
process.exit(failed.length === 0 ? 0 : 1)
