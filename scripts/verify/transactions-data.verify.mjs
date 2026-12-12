// FE-05（購入・取引・マイページ）のデータ層の回帰検証。
// 実行: node scripts/verify/transactions-data.verify.mjs
//
// Vite の ssrLoadModule で実際のソース（契約準拠モック API・api/・購入結果の確認処理・Mutation 設定）を読み込んで実行する。
// 正式 API・Firebase には接続しない。Mutation は実際の TanStack Query（MutationCache.build → execute）で実行し、
// 認証セッションは captureSession / isCurrentSession と同じ形のフェイク（参照の同一性で照合）を使う。
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { QueryClient } from '@tanstack/react-query'
import { createServer } from 'vite'
import { createCleanup } from './cleanup.mjs'
import { withIsolatedEnv } from './env.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const cleanup = createCleanup()

const unhandled = []
process.on('unhandledRejection', (reason) => unhandled.push(reason instanceof Error ? reason.name : typeof reason))

const results = []
async function test(name, fn) {
  try {
    await fn()
    await new Promise((r) => setImmediate(r))
    if (unhandled.length > 0) throw new Error(`想定外の未処理 rejection: ${unhandled.splice(0).join(', ')}`)
    results.push({ name, ok: true })
    console.log(`  ok   ${name}`)
  } catch (error) {
    unhandled.splice(0)
    results.push({ name, ok: false })
    console.log(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function rejection(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('reject されるはずが resolve された')
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms))

/** useAuth() の captureSession / isCurrentSession と同じ契約のフェイク（照合は参照の同一性） */
function createFakeAuth(uid) {
  let generation = 0
  let current = { uid, sessionId: ++generation }
  return {
    captureSession: () => current,
    isCurrentSession: (ref) => ref !== null && ref === current,
    /** 同じ UID の再ログイン・別ユーザーへの切り替え */
    switchTo(nextUid = uid) {
      current = { uid: nextUid, sessionId: ++generation }
    },
    signOut() {
      current = null
    },
  }
}

const ALICE = 'uid-alice'
const BOB = 'uid-bob'
const PYTHON_BOOK = '0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01' // FE-03 と同じサンプル商品 ID（1800 円）
const EARPHONES = '2d3e5f70-9c63-4f8d-b1e3-4bac7f5d8e03' // 6500 円

try {
  const envDir = await mkdtemp(join(tmpdir(), 'verify-env-'))
  cleanup.defer(() => rm(envDir, { recursive: true, force: true }))
  const cacheDir = await mkdtemp(join(tmpdir(), 'verify-vite-cache-'))
  cleanup.defer(() => rm(cacheDir, { recursive: true, force: true }))
  const vite = await withIsolatedEnv({VITE_API_BASE_URL:"https://fixture.invalid"}, () =>
    createServer({ root, envDir, cacheDir, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' }),
  )
  cleanup.defer(() => vite.close())
  const load = (p) => vite.ssrLoadModule(p)

  const T = '/src/features/transactions'
  const { mockControl, mockRequest } = await load(`${T}/mocks/marketplace-mock.ts`)
  const { SHARED_SAMPLE_ITEMS } = await load(`${T}/mocks/seed.ts`)
  const { purchaseItem, PurchaseTimeoutError } = await load(`${T}/api/purchase-item.ts`)
  const { getTransactions } = await load(`${T}/api/get-transactions.ts`)
  const { getTransaction } = await load(`${T}/api/get-transaction.ts`)
  const { getPurchaseItem } = await load(`${T}/api/get-item.ts`)
  const { transitionTransaction } = await load(`${T}/api/transition-transaction.ts`)
  const { getApiErrorCode } = await load(`${T}/api/parse.ts`)
  const { classifyPurchaseError } = await load(`${T}/utils/classify-purchase-error.ts`)
  const { checkPurchaseOutcome } = await load(`${T}/utils/purchase-outcome.ts`)
  const { availableActions } = await load(`${T}/utils/transaction-rules.ts`)
  const { buildPurchaseMutationOptions } = await load(`${T}/hooks/purchase-mutation.ts`)
  const { buildTransactionActionOptions } = await load(`${T}/hooks/use-transaction-action.ts`)
  const { transactionKeys } = await load(`${T}/hooks/query-keys.ts`)
  const { buildUpdateProfileOptions } = await load('/src/features/mypage/hooks/use-update-profile.ts')
  const { mypageKeys } = await load('/src/features/mypage/hooks/query-keys.ts')
  const { validateDisplayName } = await load('/src/features/mypage/utils/display-name.ts')
  const {getMe:readMe}=await load('/src/features/auth/api/me.ts')
 const getMe=()=>readMe()
 let actor=ALICE
 let controller=new AbortController()
 const session={get signal(){return controller.signal},getIdToken:async()=>'fixture'}
 const {registerAuthSessionProvider}=await load('/src/lib/api-client.ts')
 registerAuthSessionProvider({current:()=>session})
 const {marketplaceFetch}=await import('./fixtures/marketplace-fetch.mjs')
 globalThis.fetch=marketplaceFetch(mockRequest,()=>actor)

  const { updateMe } = await load('/src/features/mypage/api/update-me.ts')
  const { getMyItems } = await load('/src/features/mypage/api/get-my-items.ts')
  const { ApiAbortError, ApiError, ApiNetworkError, ApiResponseFormatError } = await load('/src/lib/api-client.ts')

  /** 各テストの前に初期状態へ戻す */
  const fresh = () => {
    mockControl.reset()
    mockControl.setLatency(0)
  }
  const buy = (uid, itemId, expectedPrice, extra = {}) => purchaseItem({ itemId, expectedPrice, actorUid: uid, ...extra })
  const errorOf = (p) => rejection(p)
  /** §6.1 の確認処理を実際の api/ 関数で実行する */
  const check = (uid, itemId, { isActive = () => true, wrap = {} } = {}) =>
    checkPurchaseOutcome(itemId, {
      isActive,
      listMyPurchases: wrap.list ?? ((id) => getTransactions({ item_id: id, role: 'buyer', limit: 100 }, { actorUid: uid })),
      getItem: wrap.item ?? ((id) => getPurchaseItem(id, { actorUid: uid })),
    })

  console.log('モック API の契約（購入・取引・プロフィール・出品一覧）')

  await test('FE-03 のサンプル商品 ID が販売中の商品として取得できる', async () => {
    fresh()
    assert.equal(SHARED_SAMPLE_ITEMS.length, 12)
    for (const s of SHARED_SAMPLE_ITEMS) {
      const item = await getPurchaseItem(s.id, { actorUid: ALICE })
      assert.equal(item?.status, 'listed')
      assert.equal(item?.price, s.price)
    }
  })

  await test('正常な購入: 商品 listed → reserved、取引 purchased（価格はサーバーの価格、my_role=buyer）、購入 POST は 1 回', async () => {
    fresh()
    const tx = await buy(ALICE, PYTHON_BOOK, 1800)
    assert.equal(tx.status, 'purchased')
    assert.equal(tx.my_role, 'buyer')
    assert.equal(tx.price, 1800)
    assert.equal(tx.item.id, PYTHON_BOOK)
    assert.deepEqual(mockControl.itemStatus(PYTHON_BOOK), { status: 'reserved', price: 1800 })
    assert.equal(mockControl.calls().T1, 1)
    // 購入履歴・販売履歴・取引詳細で同じ状態になる
    const mine = await getTransactions({ role: 'buyer' }, { actorUid: ALICE })
    assert.deepEqual(mine.items.map((t) => t.id), [tx.id])
    assert.equal((await getTransaction(tx.id, { actorUid: ALICE }))?.status, 'purchased')
  })

  await test('expected_price は必ず送信され、不一致は 409 price_changed（購入されない）', async () => {
    fresh()
    // expected_price が送られていなければ購入が成立してしまう（409 になることで送信を確認する）
    mockControl.setItemPrice(PYTHON_BOOK, 2000)
    const error = await errorOf(buy(ALICE, PYTHON_BOOK, 1800))
    assert.ok(error instanceof ApiError && error.status === 409)
    assert.equal(getApiErrorCode(error), 'price_changed')
    assert.equal(classifyPurchaseError(error), 'price-changed')
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'listed')
    assert.equal((await getTransactions({ item_id: PYTHON_BOOK }, { actorUid: ALICE })).total, 0)
    // 最新価格で再確認すれば購入できる（取引価格はサーバーの現在価格）
    const tx = await buy(ALICE, PYTHON_BOOK, 2000)
    assert.equal(tx.price, 2000)
  })

  await test('expected_price を省略したボディ・未知のフィールド・範囲外は 422（契約）', async () => {
    fresh()
    const path = `/api/items/${PYTHON_BOOK}/purchase`
    const e1 = await errorOf(mockRequest(path, { method: 'POST', body: { expected_price: 1800, x: 1 }, actorUid: ALICE }))
    assert.equal(e1.status, 422)
    const e2 = await errorOf(mockRequest(path, { method: 'POST', body: { expected_price: 0 }, actorUid: ALICE }))
    assert.equal(e2.status, 422)
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'listed')
  })

  await test('自分の商品の購入は 403 cannot_purchase_own_item（取引は作られない）', async () => {
    fresh()
    const [ownId] = mockControl.itemIdsOfSeller(ALICE, 'listed')
    const error = await errorOf(buy(ALICE, ownId, 2000))
    assert.ok(error instanceof ApiError && error.status === 403)
    assert.equal(classifyPurchaseError(error), 'own-item')
    assert.equal(mockControl.itemStatus(ownId).status, 'listed')
  })

  await test('二重購入の防止: 同時の 2 回の購入は 1 回だけ成立し、もう一方は 409 item_not_purchasable', async () => {
    fresh()
    mockControl.setLatency(20)
    const settled = await Promise.allSettled([buy(ALICE, PYTHON_BOOK, 1800), buy(ALICE, PYTHON_BOOK, 1800), buy(BOB, PYTHON_BOOK, 1800)])
    const ok = settled.filter((r) => r.status === 'fulfilled')
    const ng = settled.filter((r) => r.status === 'rejected')
    assert.equal(ok.length, 1)
    assert.equal(ng.length, 2)
    for (const r of ng) assert.equal(getApiErrorCode(r.reason), 'item_not_purchasable')
    const q = { item_id: PYTHON_BOOK }
    const all = [...(await getTransactions(q, { actorUid: ALICE })).items, ...(await getTransactions(q, { actorUid: BOB })).items]
    assert.equal(all.filter((t) => t.status !== 'cancelled').length, 1)
  })

  await test('取り下げ済み・存在しない商品の購入は 404（classify: withdrawn）', async () => {
    fresh()
    mockControl.withdrawItem(PYTHON_BOOK)
    const error = await errorOf(buy(ALICE, PYTHON_BOOK, 1800))
    assert.equal(error.status, 404)
    assert.equal(classifyPurchaseError(error), 'withdrawn')
    assert.equal(await getPurchaseItem(PYTHON_BOOK, { actorUid: ALICE }), null)
  })

  await test('取引の状態遷移: 発送（出品者）→ 受取確認（購入者）、商品 reserved → sold', async () => {
    fresh()
    const tx = await buy(ALICE, EARPHONES, 6500)
    const bySeller = await getTransactions({ role: 'seller' }, { actorUid: ALICE })
    assert.equal(bySeller.total, 1, '初期データの販売中取引が 1 件ある') // 自分の出品（サンプル）への購入
    // 出品者は SAMPLE_SELLER のため、ここでは状態遷移を出品者の立場で行えない。自分の出品の取引で確認する
    const sale = bySeller.items[0]
    assert.equal(sale.my_role, 'seller')
    assert.deepEqual(availableActions(sale), ['ship', 'cancel'])
    const shipped = await transitionTransaction(sale.id, 'ship', { actorUid: ALICE })
    assert.equal(shipped.status, 'shipped')
    assert.ok(shipped.shipped_at)
    assert.deepEqual(availableActions(shipped), [])
    // 購入者の立場（ALICE が購入した取引）では受取確認は shipped 後のみ
    assert.deepEqual(availableActions(tx), ['cancel'])
    const e = await errorOf(transitionTransaction(tx.id, 'complete', { actorUid: ALICE }))
    assert.equal(getApiErrorCode(e), 'invalid_transaction_status')
  })

  await test('役割に反する操作の拒否: 購入者の発送・出品者の受取確認は 403、発送後のキャンセルは 409', async () => {
    fresh()
    // BOB が ALICE の出品（サンプル）を購入する
    const [ownId] = mockControl.itemIdsOfSeller(ALICE, 'listed')
    const tx = await buy(BOB, ownId, 2000)
    const e1 = await errorOf(transitionTransaction(tx.id, 'ship', { actorUid: BOB }))
    assert.equal(e1.status, 403)
    assert.equal((await getTransaction(tx.id, { actorUid: BOB })).status, 'purchased')
    await transitionTransaction(tx.id, 'ship', { actorUid: ALICE })
    const e2 = await errorOf(transitionTransaction(tx.id, 'complete', { actorUid: ALICE }))
    assert.equal(e2.status, 403)
    const e3 = await errorOf(transitionTransaction(tx.id, 'cancel', { actorUid: BOB }))
    assert.equal(getApiErrorCode(e3), 'invalid_transaction_status')
    const done = await transitionTransaction(tx.id, 'complete', { actorUid: BOB })
    assert.equal(done.status, 'completed')
    assert.equal(mockControl.itemStatus(ownId).status, 'sold')
    const e4 = await errorOf(transitionTransaction(tx.id, 'ship', { actorUid: ALICE }))
    assert.equal(getApiErrorCode(e4), 'invalid_transaction_status')
  })

  await test('発送前のキャンセル（購入者・出品者どちらでも）: 取引 cancelled、商品 listed に戻る', async () => {
    fresh()
    const tx1 = await buy(ALICE, PYTHON_BOOK, 1800)
    const c1 = await transitionTransaction(tx1.id, 'cancel', { actorUid: ALICE })
    assert.equal(c1.status, 'cancelled')
    assert.ok(c1.cancelled_at)
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'listed')
    const [ownId] = mockControl.itemIdsOfSeller(ALICE, 'listed')
    const tx2 = await buy(BOB, ownId, 2000)
    assert.equal((await transitionTransaction(tx2.id, 'cancel', { actorUid: ALICE })).status, 'cancelled')
    const again = await errorOf(transitionTransaction(tx2.id, 'cancel', { actorUid: BOB }))
    assert.equal(getApiErrorCode(again), 'invalid_transaction_status')
  })

  await test('当事者以外には取引を見せない: T3・T4〜T6 は 404、T2 に含まれない', async () => {
    fresh()
    const tx = await buy(ALICE, PYTHON_BOOK, 1800)
    assert.equal(await getTransaction(tx.id, { actorUid: BOB }), null)
    for (const action of ['ship', 'complete', 'cancel']) {
      const e = await errorOf(transitionTransaction(tx.id, action, { actorUid: BOB }))
      assert.equal(e.status, 404, action)
    }
    const list = await getTransactions({ item_id: PYTHON_BOOK }, { actorUid: BOB })
    assert.equal(list.total, 0)
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'reserved')
  })

  await test('プロフィール: 取得・表示名の更新（前後の空白除去）、空・51 文字・未知のフィールドは 422', async () => {
    fresh()
    const me = await getMe({ actorUid: ALICE })
    assert.match(me.id, /^[0-9a-f-]{36}$/)
    assert.notEqual(me.id, ALICE, '内部ユーザー ID は Firebase UID とは別物')
    const updated = await updateMe({ display_name: '　 たろう\t' }, { actorUid: ALICE })
    assert.equal(updated.display_name, 'たろう')
    for (const body of [{ display_name: '　 ' }, { display_name: 'あ'.repeat(51) }, { display_name: null }, { nickname: 'x' }]) {
      const e = await errorOf(mockRequest('/api/me', { method: 'PATCH', body, actorUid: ALICE }))
      assert.equal(e.status, 422, JSON.stringify(body))
    }
    assert.equal((await getMe({ actorUid: ALICE })).display_name, 'たろう')
    // 取引の表示名にも反映される
    const [ownId] = mockControl.itemIdsOfSeller(ALICE, 'listed')
    const tx = await buy(BOB, ownId, 2000)
    assert.equal((await getTransaction(tx.id, { actorUid: BOB })).seller.display_name, 'たろう')
  })

  await test('表示名の検証（画面側）: 前後の空白（全角含む）除去後 1〜50 文字、サロゲートペアは 1 文字', () => {
    assert.deepEqual(validateDisplayName('  はなこ　'), { ok: true, value: 'はなこ' })
    assert.equal(validateDisplayName('　\t ').ok, false)
    assert.equal(validateDisplayName('a'.repeat(50)).ok, true)
    assert.equal(validateDisplayName('a'.repeat(51)).ok, false)
    assert.equal(validateDisplayName('𠮷'.repeat(50)).ok, true)
    assert.equal(validateDisplayName('𠮷'.repeat(51)).ok, false)
  })

  await test('出品一覧（U5）: 既定は withdrawn を除外、status=withdrawn は本人のみ（他人は 403）', async () => {
    fresh()
    const me = await getMe({ actorUid: ALICE })
    const active = await getMyItems(me.id, { filter: 'active', limit: 20, offset: 0 }, { actorUid: ALICE })
    assert.deepEqual(active.items.map((i) => i.status).sort(), ['listed', 'reserved'])
    const withdrawn = await getMyItems(me.id, { filter: 'withdrawn', limit: 20, offset: 0 }, { actorUid: ALICE })
    assert.deepEqual(withdrawn.items.map((i) => i.status), ['withdrawn'])
    actor=BOB
 const e = await errorOf(getMyItems(me.id, { filter: 'withdrawn', limit: 20, offset: 0 }, { actorUid: BOB }))
    assert.equal(e.status, 403)
    actor=ALICE
    // 購入で状態が変わると一覧にも反映される
    const listedId = active.items.find((i) => i.status === 'listed').id
    await buy(BOB, listedId, 2000)
    const after = await getMyItems(me.id, { filter: 'active', limit: 20, offset: 0 }, { actorUid: ALICE })
    assert.equal(after.items.find((i) => i.id === listedId).status, 'reserved')
  })

  console.log('購入結果が不明な場合の分類と確認（api-contract.md §6.1）')

  await test('分類: 通信障害・タイムアウト・5xx・応答形式不正・409 item_not_purchasable は結果不明、中断は aborted', () => {
    const httpError = (status, code) => new ApiError({ status, url: '/x', body: { error: { code, message: 'm', details: null } } })
    assert.equal(classifyPurchaseError(new ApiNetworkError('/x')), 'unknown-outcome')
    assert.equal(classifyPurchaseError(new PurchaseTimeoutError()), 'unknown-outcome')
    assert.equal(classifyPurchaseError(httpError(500, 'internal_error')), 'unknown-outcome')
    assert.equal(classifyPurchaseError(httpError(503, 'database_unavailable')), 'unknown-outcome')
    assert.equal(classifyPurchaseError(new ApiResponseFormatError({ status: 201, url: '/x', problem: 'invalid-json' })), 'unknown-outcome')
    assert.equal(classifyPurchaseError(httpError(409, 'item_not_purchasable')), 'unknown-outcome')
    assert.equal(classifyPurchaseError(httpError(409, 'price_changed')), 'price-changed')
    assert.equal(classifyPurchaseError(httpError(422, 'validation_error')), 'failed')
    assert.equal(classifyPurchaseError(httpError(401, 'unauthorized')), 'failed')
    assert.equal(classifyPurchaseError(new ApiAbortError()), 'aborted')
  })

  await test('購入成立後の通信障害: 結果不明 → 自分の取引が見つかり purchased（購入 POST は再送しない）', async () => {
    fresh()
    mockControl.injectFault('T1', 'network-after')
    const error = await errorOf(buy(ALICE, PYTHON_BOOK, 1800))
    assert.equal(classifyPurchaseError(error), 'unknown-outcome')
    const outcome = await check(ALICE, PYTHON_BOOK)
    assert.equal(outcome.kind, 'purchased')
    assert.equal(outcome.transaction.item.id, PYTHON_BOOK)
    assert.equal(mockControl.calls().T1, 1)
  })

  await test('購入前の通信障害・5xx: 商品は listed のまま → unconfirmed（購入未確定、最新価格を返す）', async () => {
    for (const mode of ['network-before', 'server-error']) {
      fresh()
      mockControl.injectFault('T1', mode)
      const error = await errorOf(buy(ALICE, PYTHON_BOOK, 1800))
      assert.equal(classifyPurchaseError(error), 'unknown-outcome', mode)
      mockControl.setItemPrice(PYTHON_BOOK, 1900)
      const outcome = await check(ALICE, PYTHON_BOOK)
      assert.equal(outcome.kind, 'unconfirmed', mode)
      assert.equal(outcome.item.price, 1900, '最新価格')
      assert.equal(mockControl.calls().T1, 1, mode)
    }
  })

  await test('タイムアウト: 応答がない購入は PurchaseTimeoutError（結果不明）', async () => {
    fresh()
    mockControl.injectFault('T1', 'hang')
    const error = await errorOf(buy(ALICE, PYTHON_BOOK, 1800, { timeoutMs: 50 }))
    assert.ok(error instanceof PurchaseTimeoutError)
    assert.equal(classifyPurchaseError(error), 'unknown-outcome')
  })

  await test('処理の遅延: 最初の確認では unconfirmed、後の再確認で purchased', async () => {
    fresh()
    mockControl.injectFault('T1', 'commit-later', 80)
    await errorOf(buy(ALICE, PYTHON_BOOK, 1800))
    assert.equal((await check(ALICE, PYTHON_BOOK)).kind, 'unconfirmed')
    await delay(150)
    assert.equal((await check(ALICE, PYTHON_BOOK)).kind, 'purchased')
    assert.equal(mockControl.calls().T1, 1)
  })

  await test('キャンセル済みの自分の取引は購入成功とみなさない（再販売後は他の人の購入として扱う）', async () => {
    fresh()
    const old = await buy(ALICE, PYTHON_BOOK, 1800)
    await transitionTransaction(old.id, 'cancel', { actorUid: ALICE })
    assert.equal((await check(ALICE, PYTHON_BOOK)).kind, 'unconfirmed')
    await buy(BOB, PYTHON_BOOK, 1800)
    const before = mockControl.calls().T2
    const outcome = await check(ALICE, PYTHON_BOOK)
    assert.equal(outcome.kind, 'sold-to-other')
    assert.equal(mockControl.calls().T2 - before, 2, 'reserved のとき自分の取引を再確認している')
  })

  await test('reserved の場合は自分の取引を再確認する（最初の確認の直後に自分の購入が成立したケース）', async () => {
    fresh()
    let first = true
    const outcome = await check(ALICE, PYTHON_BOOK, {
      wrap: {
        list: async (id) => {
          const page = await getTransactions({ item_id: id, role: 'buyer', limit: 100 }, { actorUid: ALICE })
          if (first) {
            first = false
            await buy(ALICE, PYTHON_BOOK, 1800) // 最初の購入処理がこの時点で完了した
          }
          return page
        },
      },
    })
    assert.equal(outcome.kind, 'purchased')
  })

  await test('出品が取り下げられていれば withdrawn、取得に失敗すれば check-failed（確認中のまま）', async () => {
    fresh()
    mockControl.withdrawItem(PYTHON_BOOK)
    assert.equal((await check(ALICE, PYTHON_BOOK)).kind, 'withdrawn')
    fresh()
    mockControl.injectFault('T2', 'network-before')
    assert.equal((await check(ALICE, PYTHON_BOOK)).kind, 'check-failed')
    mockControl.injectFault('I2', 'server-error')
    assert.equal((await check(ALICE, PYTHON_BOOK)).kind, 'check-failed')
    assert.equal(mockControl.calls().T1, 0, '確認処理は購入しない')
    assert.equal((await check(ALICE, PYTHON_BOOK)).kind, 'unconfirmed', '再確認で結果が出る')
  })

  await test('確認処理の途中でセッションが変わると aborted になり、以降の取得をしない', async () => {
    fresh()
    const auth = createFakeAuth(ALICE)
    const session = auth.captureSession()
    const outcome = await check(ALICE, PYTHON_BOOK, {
      isActive: () => auth.isCurrentSession(session),
      wrap: {
        list: async (id) => {
          const page = await getTransactions({ item_id: id, role: 'buyer' }, { actorUid: ALICE })
          auth.switchTo(BOB)
          return page
        },
      },
    })
    assert.equal(outcome.kind, 'aborted')
    assert.equal(mockControl.calls().I2, 0, '商品の再取得をしていない')
  })

  console.log('Mutation のセッション境界（実際の TanStack Query で実行）')

  const run = (queryClient, options, variables) => queryClient.getMutationCache().build(queryClient, options).execute(variables)

  await test('購入: 開始時のセッションのまま成功すると、UID を含むキーで取引詳細をキャッシュする', async () => {
    fresh()
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    const session = auth.captureSession()
    const options = buildPurchaseMutationOptions({ queryClient: qc, auth })
    assert.equal(options.retry, false)
    const tx = await run(qc, options, { session, itemId: PYTHON_BOOK, expectedPrice: 1800 })
    assert.deepEqual(qc.getQueryData(transactionKeys.detail(ALICE, tx.id)), tx)
  })

  await test('購入: mutate 前にセッションが変わっていれば通信せず ApiAbortError', async () => {
    fresh()
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    const session = auth.captureSession()
    auth.switchTo(ALICE) // 同じ UID の再ログインも別セッション
    const error = await errorOf(run(qc, buildPurchaseMutationOptions({ queryClient: qc, auth }), { session, itemId: PYTHON_BOOK, expectedPrice: 1800 }))
    assert.ok(error instanceof ApiAbortError)
    assert.equal(mockControl.calls().T1, 0)
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'listed')
  })

  /** ALICE が購入者の取引（キャンセル済みを含む）の件数 */
  const alicePurchases = async () => (await getTransactions({ role: 'buyer', limit: 100 }, { actorUid: ALICE })).total

  await test('購入（Codex の再現手順）: 遅延 40ms・開始 10ms 後にログアウト → ApiAbortError、商品 listed・取引なし・キャッシュなし', async () => {
    fresh()
    mockControl.setLatency(40)
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    const session = auth.captureSession()
    const pending = run(qc, buildPurchaseMutationOptions({ queryClient: qc, auth }), { session, itemId: PYTHON_BOOK, expectedPrice: 1800 })
    await delay(10)
    auth.signOut()
    const error = await errorOf(pending)
    assert.ok(error instanceof ApiAbortError, `ApiAbortError ではない: ${error?.name}`)
    await delay(60) // モックの処理が完全に終わった後の状態を確認する
    mockControl.setLatency(0)
    assert.equal(mockControl.calls().T1, 1, '購入 POST はモックに届いている（往路の遅延中に失効）')
    assert.deepEqual(mockControl.itemStatus(PYTHON_BOOK), { status: 'listed', price: 1800 }, '失効後に商品が reserved になった')
    assert.equal(await alicePurchases(), 0, '失効後に取引が作られた')
    assert.equal(qc.getQueryCache().getAll().length, 0)
  })

  await test('購入: 往路の遅延中に同じ UID で再ログインしても旧セッションの購入は状態を変更しない', async () => {
    fresh()
    mockControl.setLatency(40)
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    const session = auth.captureSession()
    const pending = run(qc, buildPurchaseMutationOptions({ queryClient: qc, auth }), { session, itemId: PYTHON_BOOK, expectedPrice: 1800 })
    await delay(10)
    auth.switchTo(ALICE)
    assert.ok((await errorOf(pending)) instanceof ApiAbortError)
    mockControl.setLatency(0)
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'listed')
    assert.equal(await alicePurchases(), 0)
  })

  await test('購入: 状態の確定後（復路）にセッションが変わると、購入は成立したままキャッシュを更新しない', async () => {
    fresh()
    mockControl.setLatency(80) // 40ms で状態が確定し、80ms で応答が返る
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    const session = auth.captureSession()
    const pending = run(qc, buildPurchaseMutationOptions({ queryClient: qc, auth }), { session, itemId: PYTHON_BOOK, expectedPrice: 1800 })
    await delay(60)
    auth.signOut()
    const tx = await pending
    assert.equal(tx.status, 'purchased')
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'reserved', 'サーバー側で成立した処理は取り消されない')
    assert.equal(qc.getQueryData(transactionKeys.detail(ALICE, tx.id)), undefined)
    assert.equal(qc.getQueryCache().getAll().length, 0)
  })

  await test('購入: 意図的な遅延成立（commit-later）はセッション失効後も成立する（結果不明の再現を維持）', async () => {
    fresh()
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    mockControl.injectFault('T1', 'commit-later', 40)
    const error = await errorOf(run(qc, buildPurchaseMutationOptions({ queryClient: qc, auth }), { session: auth.captureSession(), itemId: PYTHON_BOOK, expectedPrice: 1800 }))
    assert.ok(error instanceof ApiNetworkError)
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'listed', 'この時点ではまだ成立していない')
    auth.signOut()
    await delay(80)
    assert.equal(mockControl.itemStatus(PYTHON_BOOK).status, 'reserved', '遅延成立が起きなかった')
    assert.equal(await alicePurchases(), 1)
    assert.equal(qc.getQueryCache().getAll().length, 0)
  })

  await test('購入: 通信障害でも自動で再送しない（retry: false、T1 は 1 回）', async () => {
    fresh()
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    mockControl.injectFault('T1', 'network-before')
    const error = await errorOf(run(qc, buildPurchaseMutationOptions({ queryClient: qc, auth }), { session: auth.captureSession(), itemId: PYTHON_BOOK, expectedPrice: 1800 }))
    assert.ok(error instanceof ApiNetworkError)
    await delay(50)
    assert.equal(mockControl.calls().T1, 1)
  })

  await test('取引操作: 失効したセッションでは通信しない／通信中に失効したらキャッシュ更新・再取得をしない', async () => {
    fresh()
    const tx = await buy(ALICE, PYTHON_BOOK, 1800)
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    const options = buildTransactionActionOptions({ queryClient: qc, auth })
    const stale = auth.captureSession()
    auth.switchTo(ALICE)
    const e = await errorOf(run(qc, options, { session: stale, transactionId: tx.id, action: 'cancel' }))
    assert.ok(e instanceof ApiAbortError)
    assert.equal(mockControl.calls().T6, 0)

    mockControl.setLatency(80) // 40ms で状態が確定し、80ms で応答が返る
    const session = auth.captureSession()
    const pending = run(qc, options, { session, transactionId: tx.id, action: 'cancel' })
    await delay(60)
    auth.switchTo(BOB)
    const done = await pending
    assert.equal(done.status, 'cancelled', '確定後の失効では取り消されない')
    assert.equal(qc.getQueryCache().getAll().length, 0, 'キャッシュに書き込んでいない')
  })

  await test('取引操作（発送・受取確認・キャンセル）: 往路の遅延中にセッションが失効すると ApiAbortError、取引・商品の状態は変わらない', async () => {
    fresh()
    // ALICE の出品を BOB が購入した取引（ALICE が出品者・BOB が購入者）
    const itemId = mockControl.itemIdsOfSeller(ALICE, 'listed')[0]
    const price = mockControl.itemStatus(itemId).price
    const tx = await buy(BOB, itemId, price)
    const snapshot = async () => {
      mockControl.setLatency(0)
      const t = await getTransaction(tx.id, { actorUid: ALICE })
      return { status: t?.status, updated_at: t?.updated_at, item: mockControl.itemStatus(itemId).status }
    }
    const attempt = async (actor, action, expected, invalidate) => {
      const qc = new QueryClient()
      const auth = createFakeAuth(actor)
      const endpoint = { ship: 'T4', complete: 'T5', cancel: 'T6' }[action]
      const calls = mockControl.calls()[endpoint]
      const before = await snapshot()
      assert.deepEqual([before.status, before.item], expected)
      mockControl.setLatency(40)
      const pending = run(qc, buildTransactionActionOptions({ queryClient: qc, auth }), { session: auth.captureSession(), transactionId: tx.id, action })
      await delay(10)
      invalidate(auth)
      const error = await errorOf(pending)
      assert.ok(error instanceof ApiAbortError, `${action}: ApiAbortError ではない: ${error?.name}`)
      await delay(60)
      assert.equal(mockControl.calls()[endpoint], calls + 1, `${action}: モックに1回到達したことを確認`)
      assert.deepEqual(await snapshot(), before, `${action}: 失効後に状態が変わった`)
      assert.equal(qc.getQueryCache().getAll().length, 0, `${action}: キャッシュに書き込んだ`)
    }
    await attempt(ALICE, 'cancel', ['purchased', 'reserved'], (a) => a.signOut())
    await attempt(ALICE, 'ship', ['purchased', 'reserved'], (a) => a.signOut())
    await attempt(BOB, 'cancel', ['purchased', 'reserved'], (a) => a.switchTo(BOB))
    // 発送後の受取確認
    await transitionTransaction(tx.id, 'ship', { actorUid: ALICE })
    await attempt(BOB, 'complete', ['shipped', 'reserved'], (a) => a.signOut())
    await attempt(BOB, 'complete', ['shipped', 'reserved'], (a) => a.switchTo(ALICE))
    // 有効なセッションのままなら通常どおり成立する
    mockControl.setLatency(40)
    const qc = new QueryClient()
    const auth = createFakeAuth(BOB)
    const done = await run(qc, buildTransactionActionOptions({ queryClient: qc, auth }), { session: auth.captureSession(), transactionId: tx.id, action: 'complete' })
    assert.equal(done.status, 'completed')
    assert.equal(mockControl.itemStatus(itemId).status, 'sold')
  })

  await test('取引操作: 正常時は UID を含むキーで取引詳細を更新、409 では最新の取引を取得し直す（invalidate）', async () => {
    fresh()
    const tx = await buy(ALICE, PYTHON_BOOK, 1800)
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    const options = buildTransactionActionOptions({ queryClient: qc, auth })
    const done = await run(qc, options, { session: auth.captureSession(), transactionId: tx.id, action: 'cancel' })
    assert.equal(qc.getQueryData(transactionKeys.detail(ALICE, tx.id)).status, 'cancelled')
    assert.equal(done.status, 'cancelled')
    const e = await errorOf(run(qc, options, { session: auth.captureSession(), transactionId: tx.id, action: 'cancel' }))
    assert.equal(getApiErrorCode(e), 'invalid_transaction_status')
    assert.equal(qc.getQueryState(transactionKeys.detail(ALICE, tx.id)).isInvalidated, true)
  })

  await test('プロフィール更新: 失効したセッションでは通信しない／通信中に失効したらキャッシュを更新しない', async () => {
    fresh()
    const qc = new QueryClient()
    const auth = createFakeAuth(ALICE)
    const options = buildUpdateProfileOptions({ queryClient: qc, auth })
    const stale = auth.captureSession()
    auth.signOut()
    assert.ok((await errorOf(run(qc, options, { session: stale, displayName: 'x' }))) instanceof ApiAbortError)
    assert.equal(mockControl.calls().U3, 0)

    auth.switchTo(ALICE)
    mockControl.setLatency(80) // 40ms で状態が確定し、80ms で応答が返る
    const session = auth.captureSession()
    const pending = run(qc, options, { session, displayName: 'はなこ' })
    await delay(60)
    auth.switchTo(BOB)
    await assert.rejects(pending,ApiAbortError)
    assert.equal(qc.getQueryData(mypageKeys.me(ALICE)), undefined)

    auth.switchTo(ALICE)
    mockControl.setLatency(0)
    const me = await run(qc, options, { session: auth.captureSession(), displayName: 'じろう' })
    assert.deepEqual(qc.getQueryData(mypageKeys.me(ALICE)), me)
  })

  await test('プロフィール更新: 往路の遅延中にセッションが失効すると ApiAbortError、表示名は変わらない', async () => {
    fresh()
    const before = await getMe({ actorUid: ALICE })
    for (const invalidate of [(a) => a.signOut(), (a) => a.switchTo(ALICE), (a) => a.switchTo(BOB)]) {
      const qc = new QueryClient()
      const auth = createFakeAuth(ALICE)
      mockControl.setLatency(40)
      const calls = mockControl.calls().U3
      const pending = run(qc, buildUpdateProfileOptions({ queryClient: qc, auth }), { session: auth.captureSession(), displayName: 'はなこ' })
      await delay(10)
      invalidate(auth)
      controller.abort()
      const error = await errorOf(pending)
      controller=new AbortController()
      assert.ok(error instanceof ApiAbortError)
      await delay(60)
      mockControl.setLatency(0)
      assert.equal(mockControl.calls().U3, calls, '送信中断後にモック処理を開始しない')
      assert.deepEqual(await getMe({ actorUid: ALICE }), before, '失効後に表示名が変わった')
      assert.equal(qc.getQueryCache().getAll().length, 0)
    }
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
