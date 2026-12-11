// Fetch API ベースの共通 API クライアント。
// - ベース URL は config/env.ts から取得する（ハードコードしない）
// - JSON のシリアライズ／パースを一元化する
// - 戻り値は常に unknown。具体的な型への絞り込みは features/<feature>/api/ で型ガードを使って行う
// - 失敗は次のエラークラスで区別する
//     ApiError               … HTTP ステータスが 2xx 以外
//     ApiNetworkError        … 接続できない等、レスポンスを受け取れなかった
//     ApiResponseFormatError … レスポンスが期待した形式（JSON / 空）ではない（契約違反）
//     ApiAbortError          … AbortSignal によるキャンセル（通信エラーとして表示しない）
//     ApiConfigError         … VITE_API_BASE_URL が未設定
// - 認証ヘッダーは setRequestHeadersResolver で後から差し込めるようにしている（認証方式は未決定）
//
// エラーの message はすべて固定文言で、バックエンドの診断文字列は含めない。
// ApiError.body はバックエンドの応答（診断情報を含みうる）なので、画面表示・ログ出力に使わないこと。
// 画面に出す文言は lib/error-message.ts の getPublicErrorMessage を使う。

import { env } from '@/config/env'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

type QueryPrimitive = string | number | boolean
export type QueryParams = Record<string, QueryPrimitive | QueryPrimitive[] | null | undefined>

/**
 * 期待するレスポンスボディの形式。
 * - 'json'          … JSON 必須（既定）。空ボディ・非 JSON・壊れた JSON は ApiResponseFormatError
 * - 'json-optional' … 空ボディ（204 等）なら undefined、ボディがあれば JSON 必須
 * - 'none'          … ボディを読まず undefined を返す
 */
export type ResponseBodyType = 'json' | 'json-optional' | 'none'

export type RequestOptions = {
  method?: HttpMethod
  /** URL のクエリパラメータ。null / undefined の値は送らない。 */
  query?: QueryParams
  /** JSON としてシリアライズして送るリクエストボディ。 */
  body?: unknown
  headers?: HeadersInit
  signal?: AbortSignal
  responseBody?: ResponseBodyType
}

// ---- エラー --------------------------------------------------------------

/** 2xx 以外のレスポンス。url はクエリ文字列・フラグメントを除いたもの。 */
export class ApiError extends Error {
  readonly status: number
  readonly url: string
  /** JSON としてパースできたエラーレスポンスのボディ（それ以外は undefined）。表示・ログ出力に使わない。 */
  readonly body: unknown

  constructor(params: { status: number; url: string; body: unknown }) {
    super(`HTTP ${params.status}`)
    this.name = 'ApiError'
    this.status = params.status
    this.url = params.url
    this.body = params.body
  }
}

/** レスポンスを受け取れなかった（接続失敗・CORS 拒否・通信断など）。 */
export class ApiNetworkError extends Error {
  readonly url: string

  constructor(url: string) {
    super('Network error')
    this.name = 'ApiNetworkError'
    this.url = url
  }
}

export type ResponseFormatProblem = 'empty-body' | 'non-json' | 'invalid-json'

/** 2xx だがボディが期待した形式ではない（API 契約違反）。 */
export class ApiResponseFormatError extends Error {
  readonly status: number
  readonly url: string
  readonly problem: ResponseFormatProblem

  constructor(params: { status: number; url: string; problem: ResponseFormatProblem }) {
    super(`Unexpected response format: ${params.problem}`)
    this.name = 'ApiResponseFormatError'
    this.status = params.status
    this.url = params.url
    this.problem = params.problem
  }
}

/** AbortSignal によりキャンセルされた。 */
export class ApiAbortError extends Error {
  constructor() {
    super('Request aborted')
    this.name = 'ApiAbortError'
  }
}

/** VITE_API_BASE_URL が未設定のまま API を呼んだ。 */
export class ApiConfigError extends Error {
  constructor() {
    super('VITE_API_BASE_URL is not configured')
    this.name = 'ApiConfigError'
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError

// ---- 認証ヘッダー差し込み口 ----------------------------------------------
// 認証方式（Bearer トークン / Cookie 等）は未決定。送信先オリジンの検証やユーザー単位の
// キャッシュ分離などと合わせて、認証機能のタスクで設計する（CLAUDE.md「後続タスクで対応必須の事項」参照）。

type HeadersResolver = () => HeadersInit | Promise<HeadersInit>

let resolveExtraHeaders: HeadersResolver | null = null

export function setRequestHeadersResolver(resolver: HeadersResolver | null): void {
  resolveExtraHeaders = resolver
}

// ---- 実装 ----------------------------------------------------------------

function buildUrl(path: string, query?: QueryParams): URL {
  if (!env.apiBaseUrl) throw new ApiConfigError()
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const url = new URL(`${env.apiBaseUrl}${normalizedPath}`)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === null || value === undefined) continue
      const values = Array.isArray(value) ? value : [value]
      for (const v of values) url.searchParams.append(key, String(v))
    }
  }
  return url
}

/** エラーに保持させる URL。クエリ文字列・フラグメントを除外する。 */
const toSafeUrl = (url: URL) => `${url.origin}${url.pathname}`

// RFC 9110 の token（type / subtype に使える文字）
const MEDIA_TYPE_TOKEN = /^[!#$%&'*+\-.^_`|~0-9a-z]+$/

/**
 * Content-Type が JSON のメディアタイプか。パラメータ（; 以降）は判定に使わない。
 * application/json との完全一致、または subtype が "<名前>+json" の妥当なメディアタイプのみ true。
 */
const isJsonContentType = (response: Response) => {
  const header = response.headers.get('Content-Type')
  if (header === null) return false
  const mediaType = header.split(';', 1)[0].trim().toLowerCase()
  const parts = mediaType.split('/')
  if (parts.length !== 2) return false
  const [type, subtype] = parts
  if (!MEDIA_TYPE_TOKEN.test(type) || !MEDIA_TYPE_TOKEN.test(subtype)) return false
  if (mediaType === 'application/json') return true
  return subtype.endsWith('+json') && subtype.length > '+json'.length
}

type JsonParseResult = { ok: true; value: unknown } | { ok: false }

const parseJson = (text: string): JsonParseResult => {
  try {
    const value: unknown = JSON.parse(text)
    return { ok: true, value }
  } catch {
    return { ok: false }
  }
}

/** fetch やボディ読み込み中の例外を、キャンセルとネットワークエラーに分類する。 */
const toTransportError = (signal: AbortSignal | undefined, safeUrl: string): Error =>
  signal?.aborted ? new ApiAbortError() : new ApiNetworkError(safeUrl)

/** 2xx レスポンスのボディを読む。読み取り失敗はキャンセルまたはネットワークエラー（データ未取得）として扱う。 */
async function readText(response: Response, signal: AbortSignal | undefined, safeUrl: string) {
  try {
    return await response.text()
  } catch {
    throw toTransportError(signal, safeUrl)
  }
}

/**
 * 非 2xx レスポンスのボディを取得できる範囲で読む。
 * 受信済みの HTTP ステータスを失わないよう、読み取り失敗はネットワークエラーにせず undefined を返す
 * （明示的なキャンセルのみ ApiAbortError として伝播する）。
 */
async function readErrorBody(response: Response, signal: AbortSignal | undefined) {
  // JSON 以外（HTML のエラーページやスタックトレース等）は保持しない
  if (!isJsonContentType(response)) return undefined
  let text: string
  try {
    text = await response.text()
  } catch {
    if (signal?.aborted) throw new ApiAbortError()
    return undefined
  }
  const parsed = parseJson(text)
  return parsed.ok ? parsed.value : undefined
}

async function readSuccessBody(
  response: Response,
  bodyType: ResponseBodyType,
  signal: AbortSignal | undefined,
  safeUrl: string,
): Promise<unknown> {
  if (bodyType === 'none') return undefined

  const text = response.status === 204 ? '' : await readText(response, signal, safeUrl)
  const formatError = (problem: ResponseFormatProblem) =>
    new ApiResponseFormatError({ status: response.status, url: safeUrl, problem })

  if (text === '') {
    if (bodyType === 'json-optional') return undefined
    throw formatError('empty-body')
  }
  if (!isJsonContentType(response)) throw formatError('non-json')
  const parsed = parseJson(text)
  if (!parsed.ok) throw formatError('invalid-json')
  return parsed.value
}

/**
 * API リクエストを送り、レスポンスボディを unknown として返す。
 * 呼び出し側（features/<feature>/api/）で型ガードにより検証してから使うこと。
 */
export async function request(path: string, options: RequestOptions = {}): Promise<unknown> {
  const { method = 'GET', query, body, headers, signal, responseBody = 'json' } = options
  const url = buildUrl(path, query)
  const safeUrl = toSafeUrl(url)

  if (signal?.aborted) throw new ApiAbortError()

  const finalHeaders = new Headers()
  if (responseBody !== 'none') finalHeaders.set('Accept', 'application/json')
  if (body !== undefined) finalHeaders.set('Content-Type', 'application/json')
  if (resolveExtraHeaders) {
    new Headers(await resolveExtraHeaders()).forEach((value, key) => finalHeaders.set(key, value))
  }
  if (headers) {
    new Headers(headers).forEach((value, key) => finalHeaders.set(key, value))
  }

  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: finalHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch {
    throw toTransportError(signal, safeUrl)
  }

  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      url: safeUrl,
      body: await readErrorBody(response, signal),
    })
  }
  return readSuccessBody(response, responseBody, signal, safeUrl)
}

type Options = Omit<RequestOptions, 'method' | 'body'>

export const apiClient = {
  get: (path: string, options?: Options) => request(path, { ...options, method: 'GET' }),
  post: (path: string, body?: unknown, options?: Options) =>
    request(path, { ...options, method: 'POST', body }),
  put: (path: string, body?: unknown, options?: Options) =>
    request(path, { ...options, method: 'PUT', body }),
  patch: (path: string, body?: unknown, options?: Options) =>
    request(path, { ...options, method: 'PATCH', body }),
  delete: (path: string, options?: Options) => request(path, { ...options, method: 'DELETE' }),
}
