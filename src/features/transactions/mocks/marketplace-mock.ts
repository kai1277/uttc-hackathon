// 【暫定モック】FE-05 用の擬似バックエンド。正式 API（BE-04）への接続前の画面確認用。
// 本番ビルドの JS に含まれるため、正式 API への接続時に削除する（features/transactions/README.md 参照）。
//
// - 契約（uttc-hackathon-backend の docs/openapi.yaml・api-contract.md）の U2・U3・U5・I2・T1〜T6 を、
//   HTTP の応答（ステータス・JSON ボディ・エラー形式）として再現する。api/ はこのモックの戻り値（unknown）を
//   正式 API と同じ型ガードで検証する。正式 API 接続時は api/ の呼び出し先を共通 apiClient に置き換える。
// - 呼び出し元の識別: 正式 API は ID トークンから利用者を特定するが、モックは Firebase UID（actorUid）を受け取る。
//   Firebase UID とアプリ内部のユーザー ID（UUID）は別物。初めての Firebase UID には内部ユーザーを自動作成する
//   （正式 API では未登録は 403 user_not_registered → POST /api/users。BE-02 接続前の暫定動作）。
// - 状態はメモリ上だけに持つ（再読み込みで初期化される）。
// - 権限（当事者・役割）と状態遷移はモックでも検証する。ただし本番の認可・排他制御はバックエンドの責務。
// - 障害の再現: injectFault で次の 1 回の呼び出しに通信障害・5xx・応答遅延等を発生させられる（mockControl）。
import { ApiAbortError, ApiAuthError, ApiError, ApiNetworkError } from '@/lib/api-client'
import {
  PLACEHOLDER_IMAGE_URL,
  SAMPLE_BUYER,
  SAMPLE_CATEGORY,
  SAMPLE_SELLER,
  SHARED_SAMPLE_ITEMS,
  VIEWER_SAMPLE_ITEMS,
} from './seed'

// ---- 内部状態 -------------------------------------------------------------

type MockUser = {
  id: string
  firebaseUid: string | null
  display_name: string
  created_at: string
  updated_at: string
}

type MockItem = {
  id: string
  name: string
  description: string
  price: number
  condition: 'good'
  status: 'listed' | 'reserved' | 'sold' | 'withdrawn'
  seller_id: string
  image_id: string
  created_at: string
  updated_at: string
}

type MockTransaction = {
  id: string
  item_id: string
  buyer_id: string
  seller_id: string
  price: number
  status: 'purchased' | 'shipped' | 'completed' | 'cancelled'
  created_at: string
  updated_at: string
  shipped_at: string | null
  completed_at: string | null
  cancelled_at: string | null
}

/** 契約のエンドポイント ID。障害の注入・呼び出し回数の集計に使う。 */
export type MockEndpointId = 'U2' | 'U3' | 'U5' | 'I2' | 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6'

/**
 * 注入できる障害（次の 1 回の呼び出しだけに適用）。
 * - network-before … サーバーに届かず通信障害（状態は変わらない）
 * - network-after  … サーバーで処理が完了した後、応答が届かず通信障害
 * - server-error   … 500 internal_error（状態は変わらない）
 * - commit-later   … すぐに通信障害になり、commitDelayMs 後にサーバー側の処理が完了する（処理の遅延を再現）
 * - hang           … 応答が返らない（呼び出し側のタイムアウト・中断でのみ終わる）
 */
export type MockFaultMode = 'network-before' | 'network-after' | 'server-error' | 'commit-later' | 'hang'

type Fault = { endpoint: MockEndpointId; mode: MockFaultMode; commitDelayMs: number }

type State = {
  users: Map<string, MockUser>
  items: Map<string, MockItem>
  transactions: Map<string, MockTransaction>
  faults: Fault[]
  calls: Record<MockEndpointId, number>
  latencyMs: number
  clock: number
}

const ZERO_CALLS: Record<MockEndpointId, number> = {
  U2: 0, U3: 0, U5: 0, I2: 0, T1: 0, T2: 0, T3: 0, T4: 0, T5: 0, T6: 0,
}

/** UUID v4 形式の ID（crypto.randomUUID が使えない非セキュアコンテキストでも動くよう getRandomValues で作る）。 */
function mockUuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const SEED_TIME = Date.parse('2026-12-10T00:00:00Z')

function createInitialState(): State {
  const users = new Map<string, MockUser>()
  for (const u of [SAMPLE_SELLER, SAMPLE_BUYER]) {
    users.set(u.id, { ...u, firebaseUid: null, updated_at: u.created_at })
  }
  const items = new Map<string, MockItem>()
  if(import.meta.env.DEV)SHARED_SAMPLE_ITEMS.forEach((s, i) => {
    const at = new Date(SEED_TIME + i * 60_000).toISOString()
    items.set(s.id, {
      id: s.id,
      name: s.name,
      description: '画面確認用のサンプル商品です。実際には出品されていません。',
      price: s.price,
      condition: 'good',
      status: 'listed',
      seller_id: SAMPLE_SELLER.id,
      image_id: mockUuid(),
      created_at: at,
      updated_at: at,
    })
  })
  return {
    users,
    items,
    transactions: new Map(),
    faults: [],
    calls: { ...ZERO_CALLS },
    latencyMs: 150,
    clock: Date.now(),
  }
}

let state = createInitialState()

// FE-INT-03 までの購入シミュレーション。実ユーザーの UUID や署名付き URL は保持しない。
export function prepareMockPurchase(id:string,name:string,price:number){
 if(state.items.has(id))return
 const at=now()
 state.items.set(id,{id,name,price,status:'listed',seller_id:SAMPLE_SELLER.id,condition:'good',description:'購入シミュレーション',image_id:mockUuid(),created_at:at,updated_at:at})
}

/** 単調増加する現在時刻（同じミリ秒の作成でも並び順が安定するように）。 */
function now(): string {
  state.clock = Math.max(state.clock + 1, Date.now())
  return new Date(state.clock).toISOString()
}

/** Firebase UID に対応する内部ユーザー。初回は作成し、自分の出品等のサンプルを用意する（BE-02 接続前の暫定）。 */
function ensureActor(firebaseUid: string): MockUser {
  for (const u of state.users.values()) if (u.firebaseUid === firebaseUid) return u
  const at = now()
  const user: MockUser = { id: mockUuid(), firebaseUid, display_name: 'モックユーザー', created_at: at, updated_at: at }
  state.users.set(user.id, user)
  for (const sample of VIEWER_SAMPLE_ITEMS) {
    const created = now()
    const item: MockItem = {
      id: mockUuid(),
      name: sample.name,
      description: '画面確認用のサンプル商品です。',
      price: sample.price,
      condition: 'good',
      status: sample.key === 'own-reserved' ? 'reserved' : sample.key === 'own-withdrawn' ? 'withdrawn' : 'listed',
      seller_id: user.id,
      image_id: mockUuid(),
      created_at: created,
      updated_at: created,
    }
    state.items.set(item.id, item)
    if (sample.key === 'own-reserved') {
      const tx: MockTransaction = {
        id: mockUuid(),
        item_id: item.id,
        buyer_id: SAMPLE_BUYER.id,
        seller_id: user.id,
        price: item.price,
        status: 'purchased',
        created_at: created,
        updated_at: created,
        shipped_at: null,
        completed_at: null,
        cancelled_at: null,
      }
      state.transactions.set(tx.id, tx)
    }
  }
  return user
}

// ---- 応答の組み立て ---------------------------------------------------------

type MockResponse = { status: number; body: unknown }

const ok = (body: unknown, status = 200): MockResponse => ({ status, body })
const fail = (status: number, code: string, message: string, details: unknown = null): MockResponse => ({
  status,
  body: { error: { code, message, details } },
})
const notFound = () => fail(404, 'not_found', '対象が見つかりません')
const validationError = (type: string) =>
  fail(422, 'validation_error', '入力内容が正しくありません', [{ loc: ['body'], type, msg: '入力内容が正しくありません' }])

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v: string) => UUID_PATTERN.test(v)
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** 前後の空白（全角スペース・タブを含む）を除去する（契約 §1.1）。 */
const trimAll = (s: string) => s.replace(/^[\s　]+|[\s　]+$/g, '')

const userPublic = (u: MockUser) => ({ id: u.id, display_name: u.display_name, created_at: u.created_at })
const userMe = (u: MockUser) => ({ ...userPublic(u), updated_at: u.updated_at })
const imageUrlFor = (item: MockItem, viewer: MockUser | null) =>
  item.status !== 'withdrawn' || viewer?.id === item.seller_id ? PLACEHOLDER_IMAGE_URL : null

function itemSummary(item: MockItem, viewer: MockUser | null) {
  return {
    id: item.id,
    name: item.name,
    price: item.price,
    condition: item.condition,
    status: item.status,
    category_id: SAMPLE_CATEGORY.id,
    seller_id: item.seller_id,
    thumbnail_url: imageUrlFor(item, viewer),
    created_at: item.created_at,
  }
}

function itemDetail(item: MockItem, viewer: MockUser | null) {
  const seller = state.users.get(item.seller_id)
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    brand: null,
    condition: item.condition,
    price: item.price,
    status: item.status,
    category: { ...SAMPLE_CATEGORY },
    seller: seller ? userPublic(seller) : null,
    images: [{ id: item.image_id, url: PLACEHOLDER_IMAGE_URL, sort_order: 0 }].filter(() => imageUrlFor(item, viewer)),
    created_at: item.created_at,
    updated_at: item.updated_at,
  }
}

function transactionView(tx: MockTransaction, viewer: MockUser) {
  const item = state.items.get(tx.item_id)
  const buyer = state.users.get(tx.buyer_id)
  const seller = state.users.get(tx.seller_id)
  if (!item || !buyer || !seller) throw new Error('mock state is inconsistent')
  return {
    id: tx.id,
    item: { id: item.id, name: item.name, thumbnail_url: imageUrlFor(item, viewer) },
    buyer: userPublic(buyer),
    seller: userPublic(seller),
    my_role: viewer.id === tx.buyer_id ? 'buyer' : 'seller',
    price: tx.price,
    status: tx.status,
    created_at: tx.created_at,
    updated_at: tx.updated_at,
    shipped_at: tx.shipped_at,
    completed_at: tx.completed_at,
    cancelled_at: tx.cancelled_at,
  }
}

const byCreatedDesc = (a: { created_at: string; id: string }, b: { created_at: string; id: string }) =>
  a.created_at === b.created_at ? (a.id < b.id ? 1 : -1) : a.created_at < b.created_at ? 1 : -1

/** limit / offset の検証（契約 §1.6）。不正なら 422 の応答を返す。 */
function readPage(query: URLSearchParams): { limit: number; offset: number } | MockResponse {
  const limit = query.has('limit') ? Number(query.get('limit')) : 20
  const offset = query.has('offset') ? Number(query.get('offset')) : 0
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return validationError('less_than_equal')
  if (!Number.isInteger(offset) || offset < 0 || offset > 10000) return validationError('less_than_equal')
  return { limit, offset }
}
const isResponse = (v: unknown): v is MockResponse => isRecord(v) && 'status' in v && 'body' in v

const page = <T,>(all: T[], p: { limit: number; offset: number }) => ({
  items: all.slice(p.offset, p.offset + p.limit),
  total: all.length,
  limit: p.limit,
  offset: p.offset,
})

// ---- エンドポイント ---------------------------------------------------------

/** T1 の購入処理（他の利用者による購入の再現でも使う）。 */
function purchase(actor: MockUser, itemId: string, body: unknown): MockResponse {
  let expectedPrice: number | undefined
  if (body !== undefined) {
    if (!isRecord(body)) return validationError('model_attributes_type')
    if (Object.keys(body).some((k) => k !== 'expected_price')) return fail(422, 'validation_error', '入力内容が正しくありません', [{ loc: ['body'], type: 'extra_forbidden', msg: '入力内容が正しくありません' }])
    if (body.expected_price !== undefined) {
      const v = body.expected_price
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 9_999_999) return validationError('int_type')
      expectedPrice = v
    }
  }
  // 判定順は契約どおり: 404 → 403 → 409 item_not_purchasable → 409 price_changed
  const item = state.items.get(itemId)
  if (!item || item.status === 'withdrawn') return notFound()
  if (item.seller_id === actor.id) return fail(403, 'cannot_purchase_own_item', '自分の商品は購入できません')
  const hasActive = [...state.transactions.values()].some((t) => t.item_id === item.id && t.status !== 'cancelled')
  if (item.status !== 'listed' || hasActive) return fail(409, 'item_not_purchasable', 'この商品は購入できません')
  if (expectedPrice !== undefined && expectedPrice !== item.price) {
    return fail(409, 'price_changed', '商品の価格が変更されました。最新の価格を確認してください')
  }
  const at = now()
  item.status = 'reserved'
  item.updated_at = at
  const tx: MockTransaction = {
    id: mockUuid(),
    item_id: item.id,
    buyer_id: actor.id,
    seller_id: item.seller_id,
    price: item.price, // 取引の価格はサーバーが商品の現在価格から確定する（expected_price は照合のみ）
    status: 'purchased',
    created_at: at,
    updated_at: at,
    shipped_at: null,
    completed_at: null,
    cancelled_at: null,
  }
  state.transactions.set(tx.id, tx)
  return ok(transactionView(tx, actor), 201)
}

function transition(actor: MockUser, txId: string, action: 'ship' | 'complete' | 'cancel', body: unknown): MockResponse {
  if (body !== undefined) return validationError('extra_forbidden')
  const tx = state.transactions.get(txId)
  // 当事者以外には存在を隠す（404）
  if (!tx || (tx.buyer_id !== actor.id && tx.seller_id !== actor.id)) return notFound()
  const role = tx.buyer_id === actor.id ? 'buyer' : 'seller'
  const item = state.items.get(tx.item_id)
  if (!item) return notFound()
  const invalidStatus = () => fail(409, 'invalid_transaction_status', '現在の取引状態ではこの操作はできません')
  const at = now()
  if (action === 'ship') {
    if (role !== 'seller') return fail(403, 'forbidden', 'この操作を行う権限がありません')
    if (tx.status !== 'purchased') return invalidStatus()
    Object.assign(tx, { status: 'shipped', shipped_at: at, updated_at: at })
  } else if (action === 'complete') {
    if (role !== 'buyer') return fail(403, 'forbidden', 'この操作を行う権限がありません')
    if (tx.status !== 'shipped') return invalidStatus()
    Object.assign(tx, { status: 'completed', completed_at: at, updated_at: at })
    Object.assign(item, { status: 'sold', updated_at: at })
  } else {
    if (tx.status !== 'purchased') return invalidStatus()
    Object.assign(tx, { status: 'cancelled', cancelled_at: at, updated_at: at })
    Object.assign(item, { status: 'listed', updated_at: at })
  }
  return ok(transactionView(tx, actor))
}

type Route = { endpoint: MockEndpointId; handle: (actor: MockUser, query: URLSearchParams, body: unknown) => MockResponse }

/** メソッドとパスから処理を選ぶ。パスパラメータが UUID でなければ 422（契約 §3）。 */
function route(method: string, path: string): Route | MockResponse {
  const seg = path.split('/').filter(Boolean)
  if (seg[0] !== 'api') return notFound()
  const uuidOr422 = (v: string, next: () => Route): Route | MockResponse =>
    isUuid(v) ? next() : fail(422, 'validation_error', '入力内容が正しくありません', [{ loc: ['path'], type: 'uuid_parsing', msg: '入力内容が正しくありません' }])
  const id = (v: string) => v.toLowerCase()

  // U2/U3/U5/I2 は scripts/verify の通信フィクスチャ専用。
  if (import.meta.env.DEV && seg.length === 2 && seg[1] === 'me') {
    if (method === 'GET') return { endpoint: 'U2', handle: (actor) => ok(userMe(actor)) }
    if (method === 'PATCH') {
      return {
        endpoint: 'U3',
        handle: (actor, _q, body) => {
          if (!isRecord(body)) return validationError('model_attributes_type')
          if (Object.keys(body).some((k) => k !== 'display_name')) return validationError('extra_forbidden')
          if ('display_name' in body) {
            if (typeof body.display_name !== 'string') return validationError('string_type')
            const name = trimAll(body.display_name)
            if (name.length < 1 || name.length > 50) return validationError('string_too_long')
            actor.display_name = name
            actor.updated_at = now()
          }
          return ok(userMe(actor))
        },
      }
    }
  }
  if (import.meta.env.DEV && method === 'GET' && seg.length === 4 && seg[1] === 'users' && seg[3] === 'items') {
    return uuidOr422(seg[2], () => ({
      endpoint: 'U5',
      handle: (actor, query) => {
        const owner = state.users.get(id(seg[2]))
        if (!owner) return notFound()
        const status = query.get('status')
        if (status !== null && !['listed', 'reserved', 'sold', 'withdrawn'].includes(status)) return validationError('enum')
        if (status === 'withdrawn' && owner.id !== actor.id) return fail(403, 'forbidden', 'この操作を行う権限がありません')
        const p = readPage(query)
        if (isResponse(p)) return p
        const list = [...state.items.values()]
          .filter((i) => i.seller_id === owner.id && (status === null ? i.status !== 'withdrawn' : i.status === status))
          .sort(byCreatedDesc)
          .map((i) => itemSummary(i, actor))
        return ok(page(list, p))
      },
    }))
  }
  if (seg[1] === 'items' && seg.length >= 3) {
    if (import.meta.env.DEV && method === 'GET' && seg.length === 3) {
      return uuidOr422(seg[2], () => ({
        endpoint: 'I2',
        handle: (actor) => {
          const item = state.items.get(id(seg[2]))
          if (!item || (item.status === 'withdrawn' && item.seller_id !== actor.id)) return notFound()
          return ok(itemDetail(item, actor))
        },
      }))
    }
    if (method === 'POST' && seg.length === 4 && seg[3] === 'purchase') {
      return uuidOr422(seg[2], () => ({ endpoint: 'T1', handle: (actor, _q, body) => purchase(actor, id(seg[2]), body) }))
    }
  }
  if (seg[1] === 'transactions') {
    if (method === 'GET' && seg.length === 2) {
      return {
        endpoint: 'T2',
        handle: (actor, query) => {
          const role = query.get('role') ?? 'all'
          if (!['buyer', 'seller', 'all'].includes(role)) return validationError('enum')
          const status = query.get('status')
          if (status !== null && !['purchased', 'shipped', 'completed', 'cancelled'].includes(status)) return validationError('enum')
          const itemId = query.get('item_id')
          if (itemId !== null && !isUuid(itemId)) return validationError('uuid_parsing')
          const p = readPage(query)
          if (isResponse(p)) return p
          // 常に自分が当事者の取引だけ。role・status・item_id はさらに絞り込む（AND）
          const list = [...state.transactions.values()]
            .filter((t) => t.buyer_id === actor.id || t.seller_id === actor.id)
            .filter((t) => role === 'all' || (role === 'buyer' ? t.buyer_id === actor.id : t.seller_id === actor.id))
            .filter((t) => status === null || t.status === status)
            .filter((t) => itemId === null || t.item_id === itemId.toLowerCase())
            .sort(byCreatedDesc)
            .map((t) => transactionView(t, actor))
          return ok(page(list, p))
        },
      }
    }
    if (seg.length >= 3) {
      return uuidOr422(seg[2], () => {
        const txId = id(seg[2])
        if (method === 'GET' && seg.length === 3) {
          return {
            endpoint: 'T3',
            handle: (actor) => {
              const tx = state.transactions.get(txId)
              if (!tx || (tx.buyer_id !== actor.id && tx.seller_id !== actor.id)) return notFound()
              return ok(transactionView(tx, actor))
            },
          }
        }
        const action = seg[3]
        if (method === 'POST' && seg.length === 4 && (action === 'ship' || action === 'complete' || action === 'cancel')) {
          const endpoint = action === 'ship' ? 'T4' : action === 'complete' ? 'T5' : 'T6'
          return { endpoint, handle: (actor, _q, body) => transition(actor, txId, action, body) }
        }
        return { endpoint: 'T3', handle: () => fail(405, 'method_not_allowed', '許可されていない操作です') }
      })
    }
  }
  return notFound()
}

// ---- クライアント（共通 apiClient の代わり） ----------------------------------

export type MockRequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH'
  query?: Record<string, string | number | undefined>
  body?: unknown
  signal?: AbortSignal
  /** 【暫定・モック専用】呼び出し元の Firebase UID。正式 API では ID トークンから特定するため不要になる。 */
  actorUid: string | null
  /**
   * 【暫定・モック専用】状態を変更する直前に呼び、false なら状態を変更せず ApiAbortError を投げる。
   * 認証付き Mutation は開始時のセッションの照合（() => isCurrentSession(session)）を渡す。モックは React の
   * 認証コンテキストに依存せず、この関数だけを呼ぶ。往路の遅延中にログアウト等でセッションが失効した場合に、
   * 通常のモック処理で商品・取引・プロフィールを変更しないためのもの。
   * - 状態の変更後（復路）の失効では取り消さない（実サーバーでも送信済みの処理は成立しうる）。
   * - 障害 commit-later（意図的な遅延成立）には適用しない。
   * 正式 API 接続時は削除する（クライアント側の中断はサーバー側の処理の取り消しを保証しない）。
   */
  isSessionActive?: () => boolean
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new ApiAbortError())
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new ApiAbortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/**
 * 認証付き API の呼び出しを模す。成功時はレスポンスボディ（JSON を複製した unknown）を返し、
 * 失敗は共通 apiClient と同じエラークラス（ApiError / ApiNetworkError / ApiAbortError / ApiAuthError）で投げる。
 * ApiError.body は契約のエラー形式（{"error": {...}}）。
 */
export async function mockRequest(path: string, options: MockRequestOptions): Promise<unknown> {
  const { method = 'GET', signal } = options
  if (!options.actorUid) throw new ApiAuthError('no-session')
  const query = new URLSearchParams()
  for (const [k, v] of Object.entries(options.query ?? {})) if (v !== undefined) query.set(k, String(v))

  // リクエストの往路
  await wait(state.latencyMs / 2, signal)
  const resolved = route(method, path)
  if (isResponse(resolved)) {
    await wait(state.latencyMs / 2, signal)
    throw new ApiError({ status: resolved.status, url: path, body: resolved.body })
  }
  state.calls[resolved.endpoint]++
  const faultIndex = state.faults.findIndex((f) => f.endpoint === resolved.endpoint)
  const fault = faultIndex >= 0 ? state.faults.splice(faultIndex, 1)[0] : undefined
  const execute = () => {
    const actor = ensureActor(options.actorUid as string)
    return resolved.handle(actor, query, options.body === undefined ? undefined : JSON.parse(JSON.stringify(options.body)))
  }

  if (fault?.mode === 'network-before') throw new ApiNetworkError(path)
  if (fault?.mode === 'server-error') {
    await wait(state.latencyMs / 2, signal)
    throw new ApiError({ status: 500, url: path, body: { error: { code: 'internal_error', message: 'サーバーでエラーが発生しました', details: null } } })
  }
  if (fault?.mode === 'hang') {
    await new Promise<never>((_, reject) => {
      if (signal?.aborted) reject(new ApiAbortError())
      signal?.addEventListener('abort', () => reject(new ApiAbortError()), { once: true })
    })
  }
  if (fault?.mode === 'commit-later') {
    setTimeout(execute, fault.commitDelayMs)
    throw new ApiNetworkError(path)
  }

  // 通常の処理: 往路の遅延中に開始時のセッションが失効していれば、状態を変更せずに中断する
  if (options.isSessionActive && !options.isSessionActive()) throw new ApiAbortError()
  const response = execute() // ここでサーバー側の状態が確定する
  if (fault?.mode === 'network-after') throw new ApiNetworkError(path)
  // 復路（この間に中断されても、サーバー側の処理は取り消されない）
  await wait(state.latencyMs / 2, signal)
  if (response.status >= 400) throw new ApiError({ status: response.status, url: path, body: response.body })
  return JSON.parse(JSON.stringify(response.body)) as unknown
}

// ---- 動作確認用の操作（開発時のモック操作パネル・検証スクリプトから使う） --------------

export const mockControl = {
  /** 状態をすべて初期化する。 */
  reset() {
    state = createInitialState()
  },
  /** 応答までの時間（往復、ms）。 */
  setLatency(ms: number) {
    state.latencyMs = Math.max(0, ms)
  },
  /** 指定したエンドポイントの次の 1 回の呼び出しに障害を発生させる。 */
  injectFault(endpoint: MockEndpointId, mode: MockFaultMode, commitDelayMs = 1500) {
    state.faults.push({ endpoint, mode, commitDelayMs })
  },
  clearFaults() {
    state.faults = []
  },
  pendingFaults(): { endpoint: MockEndpointId; mode: MockFaultMode }[] {
    return state.faults.map(({ endpoint, mode }) => ({ endpoint, mode }))
  },
  /** エンドポイントごとの呼び出し回数（購入 POST が自動で再送されていないことの確認用）。 */
  calls(): Record<MockEndpointId, number> {
    return { ...state.calls }
  },
  /** 出品者による価格変更を再現する。 */
  setItemPrice(itemId: string, price: number) {
    const item = state.items.get(itemId)
    if (item) Object.assign(item, { price, updated_at: now() })
  },
  /** 出品の取り下げを再現する（listed のときのみ）。 */
  withdrawItem(itemId: string) {
    const item = state.items.get(itemId)
    if (item?.status === 'listed') Object.assign(item, { status: 'withdrawn', updated_at: now() })
  },
  /** 他の利用者（サンプル購入者）による購入を再現する。 */
  purchaseByOther(itemId: string) {
    const other = state.users.get(SAMPLE_BUYER.id)
    if (other) purchase(other, itemId, undefined)
  },
  /** 指定した Firebase UID の利用者の内部ユーザー ID（検証用）。 */
  userIdOf(firebaseUid: string): string {
    return ensureActor(firebaseUid).id
  },
  /** 商品の状態（検証用）。 */
  itemStatus(itemId: string) {
    const item = state.items.get(itemId)
    return item ? { status: item.status, price: item.price } : null
  },
  /** 指定した利用者が出品した商品の ID（検証用）。 */
  itemIdsOfSeller(firebaseUid: string, status?: MockItem['status']): string[] {
    const seller = ensureActor(firebaseUid)
    return [...state.items.values()].filter((i) => i.seller_id === seller.id && (!status || i.status === status)).map((i) => i.id)
  },
}
