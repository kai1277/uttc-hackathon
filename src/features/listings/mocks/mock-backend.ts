// 【暫定モック】BE-02 / BE-03 の API（I2〜I7・U2）を、契約（docs/openapi.yaml・api-contract.md）に沿って
// ブラウザ内のメモリ上で再現する。正式 API への通信は一切行わない。
// - api/ の関数だけがこのファイルを import する（コンポーネント・hooks から直接使わない）
// - 状態はメモリ上のみ（再読み込みで初期状態に戻る）。本番ビルドにも含まれるため、正式 API 接続時に削除する
// - 戻り値は JSON 相当の unknown として扱い、api/ 側で型ガードにより検証する
// - 失敗は正式 API と同じく ApiError（status と {"error": {"code", "message", "details"}}）で返す
//
// ユーザーの扱い（BE-02 が未完成のための暫定マッピング）:
// - 正式 API はトークンの Firebase UID からサーバー側で内部ユーザー（UUID）を解決する。モックでは呼び出し側から
//   Firebase UID を受け取り、ここで内部ユーザー UUID に対応付ける（Firebase UID はレスポンスに含めない）
// - モック起動後に最初に解決された Firebase UID を「デモ出品者」（DEMO_SELLER_ID）に対応付け、
//   デモ商品（販売中・取引中・売り切れ・取り下げ済み）の出品者とする。2 人目以降には新しい UUID を割り当てる
// - 「他の出品者」（OTHER_SELLER_ID）はどの Firebase UID にも対応付けない（編集権限なしの確認用）
//
// 画像の扱い:
// - アップロードされた File はモック内に保持し（GCS の代わり）、商品のレスポンスを作るときに
//   モック専用の object URL を発行して ItemImage.url とする（署名付き URL の代わり。モックが存続する間は解放しない）
// - サーバー側の検証のうち、モックで再現するのはサイズ（1〜5 MiB）と先頭バイトによる形式判定だけ。
//   総画素数・アニメーション・デコード・再エンコード・メタデータ除去は再現しない（正式にはバックエンドの責務）
import { getMockListingSeed } from '@/features/transactions'
import { ApiAbortError, ApiError } from '@/lib/api-client'

export const DEMO_SELLER_ID = '6f1d2c3b-4a59-4e8f-9a7b-1c2d3e4f5a60'
export const OTHER_SELLER_ID = '7a2e3d4c-5b6a-4f90-8b1c-2d3e4f5a6b70'

/** デモ商品の ID（画面確認用。/products/<ID>/edit で開く）。 */
export const DEMO_ITEM_IDS = {
  listed: 'd0000001-0000-4000-8000-000000000001',
  reserved: 'd0000001-0000-4000-8000-000000000002',
  sold: 'd0000001-0000-4000-8000-000000000003',
  withdrawn: 'd0000001-0000-4000-8000-000000000004',
  otherSeller: 'd0000001-0000-4000-8000-000000000005',
} as const

const RESPONSE_DELAY_MS = 400
const MAX_FILE_BYTES = 5_242_880
const UPLOAD_LIMIT = 20
const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000

type MockUser = { id: string; display_name: string; created_at: string; updated_at: string }
type MockCategory = { id: string; name: string; sort_order: number }
type MockUpload = {
  id: string
  ownerId: string
  file: Blob
  content_type: string
  size_bytes: number
  created_at: string
  expiresAtMs: number
}
type MockImage = { id: string; url: string }
type MockItem = {
  id: string
  name: string
  description: string
  brand: string | null
  condition: string
  price: number
  status: 'listed' | 'reserved' | 'sold' | 'withdrawn'
  category_id: string
  seller_id: string
  images: MockImage[]
  created_at: string
  updated_at: string
}

// ---- 初期データ ------------------------------------------------------------

const now = () => new Date().toISOString()
const SEED_TIME = '2026-12-01T00:00:00Z'

const categories: MockCategory[] = [
  { id: 'c0000001-0000-4000-8000-000000000001', name: 'レディース', sort_order: 10 },
  { id: 'c0000001-0000-4000-8000-000000000002', name: 'メンズ', sort_order: 20 },
  { id: 'c0000001-0000-4000-8000-000000000003', name: '本・教科書', sort_order: 30 },
  { id: 'c0000001-0000-4000-8000-000000000004', name: '家電・スマホ', sort_order: 40 },
  { id: 'c0000001-0000-4000-8000-000000000005', name: 'ホビー', sort_order: 50 },
  { id: 'c0000001-0000-4000-8000-000000000006', name: 'その他', sort_order: 60 },
]

const usersById = new Map<string, MockUser>([
  [DEMO_SELLER_ID, { id: DEMO_SELLER_ID, display_name: 'デモ出品者', created_at: SEED_TIME, updated_at: SEED_TIME }],
  [OTHER_SELLER_ID, { id: OTHER_SELLER_ID, display_name: '他の出品者', created_at: SEED_TIME, updated_at: SEED_TIME }],
])
/** Firebase UID → 内部ユーザー UUID（暫定マッピング）。 */
const userIdByFirebaseUid = new Map<string, string>()

const placeholderSvg = (label: string, color: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">` +
      `<rect width="480" height="360" fill="${color}"/>` +
      `<text x="240" y="190" font-size="32" text-anchor="middle" fill="#fff" font-family="sans-serif">${label}</text></svg>`,
  )}`

const seedImage = (n: number, label: string, color: string): MockImage => ({
  id: `e0000001-0000-4000-8000-${String(n).padStart(12, '0')}`,
  url: placeholderSvg(label, color),
})

const seedItem = (
  id: string,
  status: MockItem['status'],
  sellerId: string,
  name: string,
  images: MockImage[],
): MockItem => ({
  id,
  name,
  description: `画面確認用のデモ商品です（${status}）。実際には出品されていません。`,
  brand: null,
  condition: 'good',
  price: 3200,
  status,
  category_id: categories[0].id,
  seller_id: sellerId,
  images,
  created_at: SEED_TIME,
  updated_at: SEED_TIME,
})

const items = new Map<string, MockItem>(
  [
    seedItem(DEMO_ITEM_IDS.listed, 'listed', DEMO_SELLER_ID, 'デモ商品（販売中）', [
      seedImage(1, 'DEMO 1', '#2f5bd3'),
      seedImage(2, 'DEMO 2', '#2da44e'),
    ]),
    seedItem(DEMO_ITEM_IDS.reserved, 'reserved', DEMO_SELLER_ID, 'デモ商品（取引中）', [seedImage(3, 'RESERVED', '#d4a72c')]),
    seedItem(DEMO_ITEM_IDS.sold, 'sold', DEMO_SELLER_ID, 'デモ商品（売り切れ）', [seedImage(4, 'SOLD', '#59636e')]),
    seedItem(DEMO_ITEM_IDS.withdrawn, 'withdrawn', DEMO_SELLER_ID, 'デモ商品（取り下げ済み）', [seedImage(5, 'WITHDRAWN', '#8c959f')]),
    seedItem(DEMO_ITEM_IDS.otherSeller, 'listed', OTHER_SELLER_ID, 'デモ商品（他の出品者）', [seedImage(6, 'OTHER', '#e5534b')]),
  ].map((item) => [item.id, item]),
)

const uploads = new Map<string, MockUpload>()

// ---- 共通処理 --------------------------------------------------------------

/** 応答の遅延を再現する。signal が中断されたら ApiAbortError（正式 API の api-client と同じ）。 */
const respond = <T>(value: T, signal?: AbortSignal): Promise<T> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ApiAbortError())
    const timer = setTimeout(() => resolve(value), RESPONSE_DELAY_MS)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(new ApiAbortError())
      },
      { once: true },
    )
  })

const MESSAGES: Record<string, string> = {
  not_found: '対象が見つかりません',
  forbidden: 'この操作を行う権限がありません',
  item_not_editable: '販売中の商品だけを編集・取り消しできます',
  invalid_image: '画像が無効です',
  invalid_category: 'カテゴリが存在しません',
  validation_error: '入力内容が不正です',
  payload_too_large: 'ファイルが大きすぎます',
  unsupported_media_type: '対応していない画像形式です',
  upload_limit_exceeded: 'アップロードできる画像の上限に達しました',
}

/** 正式 API と同じ形式のエラーを、応答の遅延の後に返す。 */
const fail = (status: number, code: string, url: string, signal?: AbortSignal): Promise<never> =>
  respond(null, signal).then(() => {
    throw new ApiError({ status, url, body: { error: { code, message: MESSAGES[code] ?? 'エラー', details: null } } })
  })

class MockValidationError extends Error {}
class MockCodedError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

const requireUser = (firebaseUid: string): MockUser => {
  let userId = userIdByFirebaseUid.get(firebaseUid)
  if (!userId) {
    // 最初に解決されたユーザーをデモ出品者にする（暫定マッピング。上部のコメント参照）
    const demoTaken = [...userIdByFirebaseUid.values()].includes(DEMO_SELLER_ID)
    userId = demoTaken ? crypto.randomUUID() : DEMO_SELLER_ID
    userIdByFirebaseUid.set(firebaseUid, userId)
    if (!usersById.has(userId)) {
      const t = now()
      usersById.set(userId, { id: userId, display_name: 'モックユーザー', created_at: t, updated_at: t })
    }
  }
  const user = usersById.get(userId)
  if (!user) throw new Error('mock user missing')
  return user
}

const codePointLength = (s: string) => [...s].length
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CONDITIONS = ['new', 'like_new', 'good', 'fair', 'poor', 'very_poor']
const ALLOWED_FIELDS = ['name', 'description', 'brand', 'condition', 'price', 'category_id', 'image_ids']

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 文字列の検証（前後の空白を除去してから長さを確認する。契約 §1.1）。 */
const text = (v: unknown, min: number, max: number): string => {
  if (typeof v !== 'string') throw new MockValidationError()
  const t = v.trim()
  if (codePointLength(t) < min || codePointLength(t) > max) throw new MockValidationError()
  return t
}

type ValidatedFields = Partial<Omit<MockItem, 'images'>> & { image_ids?: string[] }

const validateFields = (body: unknown, requireAll: boolean): ValidatedFields => {
  if (!isObj(body)) throw new MockValidationError()
  if (Object.keys(body).some((k) => !ALLOWED_FIELDS.includes(k))) throw new MockCodedError(422, 'validation_error')
  const has = (k: string) => k in body
  const required = ['name', 'description', 'condition', 'price', 'category_id', 'image_ids']
  if (requireAll && required.some((k) => !has(k))) throw new MockValidationError()
  const out: ValidatedFields = {}
  if (has('name')) out.name = text(body.name, 1, 100)
  if (has('description')) out.description = text(body.description, 1, 2000)
  if (has('brand')) {
    if (body.brand === null) out.brand = null
    else {
      const b = text(body.brand, 0, 100)
      out.brand = b === '' ? null : b
    }
  }
  if (has('condition')) {
    if (typeof body.condition !== 'string' || !CONDITIONS.includes(body.condition)) throw new MockValidationError()
    out.condition = body.condition
  }
  if (has('price')) {
    const p = body.price
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > 9_999_999) throw new MockValidationError()
    out.price = p
  }
  if (has('category_id')) {
    if (typeof body.category_id !== 'string' || !UUID.test(body.category_id)) throw new MockValidationError()
    if (!categories.some((c) => c.id === String(body.category_id).toLowerCase())) throw new MockCodedError(400, 'invalid_category')
    out.category_id = body.category_id.toLowerCase()
  }
  if (has('image_ids')) {
    const ids = body.image_ids
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 5) throw new MockValidationError()
    if (!ids.every((id): id is string => typeof id === 'string' && UUID.test(id))) throw new MockValidationError()
    const lower = ids.map((id) => id.toLowerCase())
    if (new Set(lower).size !== lower.length) throw new MockValidationError()
    out.image_ids = lower
  }
  return out
}

/** 本人の有効な未紐付け画像かどうか（理由は区別しない。契約: 400 invalid_image）。 */
const usableUpload = (id: string, ownerId: string): MockUpload | null => {
  const upload = uploads.get(id)
  if (!upload || upload.ownerId !== ownerId || upload.expiresAtMs <= Date.now()) return null
  return upload
}

const consumeUpload = (upload: MockUpload): MockImage => {
  uploads.delete(upload.id)
  return { id: upload.id, url: URL.createObjectURL(upload.file) }
}

const toItemDetail = (item: MockItem) => {
  const category = categories.find((c) => c.id === item.category_id)
  const seller = usersById.get(item.seller_id)
  if (!category || !seller) throw new Error('mock data inconsistent')
  return structuredClone({
    id: item.id,
    name: item.name,
    description: item.description,
    brand: item.brand,
    condition: item.condition,
    price: item.price,
    status: item.status,
    category,
    seller: { id: seller.id, display_name: seller.display_name, created_at: seller.created_at },
    images: item.images.map((img, i) => ({ id: img.id, url: img.url, sort_order: i })),
    created_at: item.created_at,
    updated_at: item.updated_at,
  })
}

const handleError = (error: unknown, url: string): Promise<never> => {
  if (error instanceof MockValidationError) return fail(422, 'validation_error', url)
  if (error instanceof MockCodedError) return fail(error.status, error.code, url)
  throw error
}

// ---- エンドポイント ----------------------------------------------------------
// 状態の変更は呼び出し時点（サーバーがリクエストを受け付けた時点に相当）で同期的に行い、応答だけを遅延させる。

/** I6. GET /api/categories */
export function mockGetCategories(signal?: AbortSignal): Promise<unknown> {
  const sorted = [...categories].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  return respond(structuredClone({ items: sorted }), signal)
}

/** U2. GET /api/me（BE-02 の暫定モック） */
export function mockGetMe(firebaseUid: string, signal?: AbortSignal): Promise<unknown> {
  return respond(structuredClone(requireUser(firebaseUid)), signal)
}

/** I2. GET /api/items/{item_id}（withdrawn は出品者本人以外には 404） */
export function mockGetItem(firebaseUid: string, itemId: string, signal?: AbortSignal): Promise<unknown> {
  const url = `/api/items/${itemId}`
  const user = requireUser(firebaseUid)
  let item = items.get(itemId)
  // マイページからの初回編集用。保存・取り下げ後はこのモック内の状態を優先する。
  if (!item) {
    const seed = getMockListingSeed(firebaseUid, itemId)
    if (seed) {
      item = seedItem(itemId, 'listed', user.id, seed.name, [{ id: seed.imageId, url: seed.imageUrl }])
      item.price = seed.price
      items.set(itemId, item)
    }
  }
  if (!item || (item.status === 'withdrawn' && item.seller_id !== user.id)) return fail(404, 'not_found', url, signal)
  return respond(toItemDetail(item), signal)
}

/** I3. POST /api/items */
export function mockCreateItem(firebaseUid: string, body: unknown): Promise<unknown> {
  const url = '/api/items'
  try {
    const user = requireUser(firebaseUid)
    const fields = validateFields(body, true)
    const ids = fields.image_ids ?? []
    const selected = ids.map((id) => usableUpload(id, user.id))
    if (selected.some((u) => u === null)) throw new MockCodedError(400, 'invalid_image')
    const t = now()
    const item: MockItem = {
      id: crypto.randomUUID(),
      name: fields.name ?? '',
      description: fields.description ?? '',
      brand: fields.brand ?? null,
      condition: fields.condition ?? 'good',
      price: fields.price ?? 1,
      status: 'listed',
      category_id: fields.category_id ?? '',
      seller_id: user.id,
      images: selected.flatMap((u) => (u ? [consumeUpload(u)] : [])),
      created_at: t,
      updated_at: t,
    }
    items.set(item.id, item)
    return respond(toItemDetail(item))
  } catch (error) {
    return handleError(error, url)
  }
}

/** I4. PATCH /api/items/{item_id} */
export function mockUpdateItem(firebaseUid: string, itemId: string, body: unknown): Promise<unknown> {
  const url = `/api/items/${itemId}`
  try {
    const user = requireUser(firebaseUid)
    const item = items.get(itemId)
    if (!item || (item.status === 'withdrawn' && item.seller_id !== user.id)) throw new MockCodedError(404, 'not_found')
    if (item.seller_id !== user.id) throw new MockCodedError(403, 'forbidden')
    if (item.status !== 'listed') throw new MockCodedError(409, 'item_not_editable')
    const { image_ids, ...fields } = validateFields(body, false)
    let nextImages = item.images
    if (image_ids) {
      // 要素は「この商品の既存の ItemImage.id」または「本人の有効な未紐付けの ImageUpload.id」
      const resolved = image_ids.map((id) => item.images.find((img) => img.id === id) ?? usableUpload(id, user.id))
      if (resolved.some((r) => r === null || r === undefined)) throw new MockCodedError(400, 'invalid_image')
      nextImages = resolved.flatMap((r) => (!r ? [] : 'ownerId' in r ? [consumeUpload(r)] : [r]))
      // 外れた既存画像は削除する（モックでは参照を外すだけ）
    }
    Object.assign(item, fields, { images: nextImages, updated_at: now() })
    return respond(toItemDetail(item))
  } catch (error) {
    return handleError(error, url)
  }
}

/** I5. DELETE /api/items/{item_id}（listed → withdrawn。既に withdrawn なら 204 で冪等） */
export function mockDeleteItem(firebaseUid: string, itemId: string): Promise<unknown> {
  const url = `/api/items/${itemId}`
  const user = requireUser(firebaseUid)
  const item = items.get(itemId)
  if (!item || (item.status === 'withdrawn' && item.seller_id !== user.id)) return fail(404, 'not_found', url)
  if (item.seller_id !== user.id) return fail(403, 'forbidden', url)
  if (item.status === 'reserved' || item.status === 'sold') return fail(409, 'item_not_editable', url)
  if (item.status === 'listed') {
    item.status = 'withdrawn'
    item.updated_at = now()
  }
  return respond(undefined) // 204 No Content
}

const sniffContentType = async (file: Blob): Promise<string | null> => {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return 'image/png'
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to))
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** I7. POST /api/images（multipart/form-data の file 1 枚） */
export async function mockUploadImage(firebaseUid: string, form: FormData): Promise<unknown> {
  const url = '/api/images'
  const user = requireUser(firebaseUid)
  const file = form.get('file')
  if (!(file instanceof Blob)) return fail(422, 'validation_error', url)
  if (file.size < 1 || file.size > MAX_FILE_BYTES) return fail(413, 'payload_too_large', url)
  const contentType = await sniffContentType(file)
  if (!contentType) return fail(415, 'unsupported_media_type', url)
  const active = [...uploads.values()].filter((u) => u.ownerId === user.id && u.expiresAtMs > Date.now())
  if (active.length >= UPLOAD_LIMIT) return fail(409, 'upload_limit_exceeded', url)
  const createdMs = Date.now()
  const upload: MockUpload = {
    id: crypto.randomUUID(),
    ownerId: user.id,
    file,
    content_type: contentType,
    size_bytes: file.size,
    created_at: new Date(createdMs).toISOString(),
    expiresAtMs: createdMs + UPLOAD_TTL_MS,
  }
  uploads.set(upload.id, upload)
  return respond({
    id: upload.id,
    content_type: upload.content_type,
    size_bytes: upload.size_bytes,
    created_at: upload.created_at,
    expires_at: new Date(upload.expiresAtMs).toISOString(),
  })
}
