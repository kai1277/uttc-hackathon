// Fetch API ベースの共通 API クライアント。
// - ベース URL は config/env.ts から取得する（ハードコードしない）
// - JSON のシリアライズ／パースを一元化する
// - 戻り値は常に unknown。具体的な型への絞り込みは features/<feature>/api/ で型ガードを使って行う
// - 失敗は次のエラークラスで区別する
//     ApiError               … HTTP ステータスが 2xx 以外
//     ApiNetworkError        … 接続できない等、レスポンスを受け取れなかった
//     ApiResponseFormatError … レスポンスが期待した形式（JSON / 空）ではない（契約違反）
//     ApiAbortError          … AbortSignal によるキャンセル（通信エラーとして表示しない）
//     ApiConfigError         … VITE_API_BASE_URL が未設定、または不正（構文・スキーム・認証情報・クエリ等）
//     ApiAuthError           … 認証付きリクエストを送れない（未ログイン・トークン取得不可・送信先が不正 等）
// - 認証付きリクエストは呼び出し側が `auth: true` で明示する。それ以外のリクエストには Authorization を付けない
//   （下の「認証付きリクエスト」を参照）。このファイルは Firebase SDK や features/auth に依存しない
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
  /** FormData はそのまま、それ以外は JSON として送る。 */
  body?: unknown
  headers?: HeadersInit
  signal?: AbortSignal
  responseBody?: ResponseBodyType
  /**
   * true のときだけ、現在の認証セッションの ID トークンを `Authorization: Bearer` で送る。
   * 送信先の検証・リダイレクト禁止・セッション切替時の中断が適用される。既定は false（公開 API）。
   */
  auth?: boolean
}

// ---- エラー --------------------------------------------------------------

/** 2xx 以外のレスポンス。url はクエリ文字列・フラグメントを除いたもの。 */
export class ApiError extends Error {
  readonly status: number
  readonly url: string
  /** JSON としてパースできたエラーレスポンスのボディ（それ以外は undefined）。表示・ログ出力に使わない。 */
  readonly body: unknown

  readonly retryAfter: string | null
  constructor(params: { status: number; url: string; body: unknown; retryAfter?: string | null }) {
    super(`HTTP ${params.status}`)
    this.name = 'ApiError'
    this.status = params.status
    this.url = params.url
    this.body = params.body
    this.retryAfter = params.retryAfter ?? null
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

/**
 * VITE_API_BASE_URL が使えない。
 * - missing … 未設定
 * - invalid … URL として解釈できない、http/https 以外、ユーザー名・パスワード・クエリ・フラグメントを含む
 * message は固定文言で、設定値や URL 解析の例外内容は含めない。
 */
export class ApiConfigError extends Error {
  readonly reason: 'missing' | 'invalid'

  constructor(reason: 'missing' | 'invalid' = 'missing') {
    super(reason === 'missing' ? 'VITE_API_BASE_URL is not configured' : 'VITE_API_BASE_URL is invalid')
    this.name = 'ApiConfigError'
    this.reason = reason
  }
}

/**
 * 認証付きリクエストを送れなかった（リクエストは送信していない）。
 * - no-session        … ログインしていない（認証セッションがない）
 * - token-unavailable … ID トークンを取得できなかった
 * - untrusted-target  … 送信先が信頼できない（オリジン不一致・本番での http・URL 内の認証情報 等）
 * - forbidden-header  … 呼び出し側が Authorization ヘッダーを直接指定した（実装ミス）
 */
export type ApiAuthErrorReason = 'no-session' | 'token-unavailable' | 'untrusted-target' | 'forbidden-header'

export class ApiAuthError extends Error {
  readonly reason: ApiAuthErrorReason

  constructor(reason: ApiAuthErrorReason) {
    super(`Authenticated request rejected: ${reason}`)
    this.name = 'ApiAuthError'
    this.reason = reason
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError

// ---- 認証付きリクエスト ----------------------------------------------------
// 認証の実装（Firebase 等）は features/auth が持ち、ここには AuthSessionProvider として注入する。
// - Authorization を付けるのは `auth: true` のリクエストだけ。呼び出し側が headers で Authorization を
//   指定することは（auth の有無に関わらず）禁止し、送信せずに ApiAuthError('forbidden-header') にする
// - 送信先は env.apiBaseUrl と同じオリジン・同じベースパス配下に限る。本番は https 必須で、
//   http は開発時のループバック（localhost / 127.0.0.1 / [::1]）のみ許可する。URL 内のユーザー名・パスワードは拒否
// - リダイレクトは追従しない（redirect: 'error'。ApiNetworkError になる）。Cookie は送らない
// - セッションが切り替わったら（ログアウト・別ユーザー・再ログイン）、旧セッションの通信は中断し、
//   トークン取得後・レスポンス受信後・完了時のいずれかでセッションが変わっていれば ApiAbortError にする

/** 1 回のログインに対応する認証セッション。ログアウト・ユーザー切替で signal が abort され、以後は使われない。 */
export type AuthSession = {
  /** セッションが終了したら abort される。 */
  readonly signal: AbortSignal
  /** 認証拒否が続いたセッションだけを終了する。 */
  reauthenticate?(): void
  /** force が true の場合は Firebase に再発行を要求する。 */
  getIdToken(force?: boolean): Promise<string>
}

export type AuthSessionProvider = {
  /** 現在の認証セッション。未ログイン・初期化中は null。セッションごとに別のオブジェクトを返すこと。 */
  current(): AuthSession | null
}

/** registerAuthSessionProvider の戻り値。登録の所有者だけが自分の登録を解除できる。 */
export type AuthSessionProviderRegistration = {
  /** 登録時に、別の登録（まだ解除されていないもの）を置き換えたか */
  readonly replacedOther: boolean
  /** この登録が現在も有効か（後から別の登録に置き換えられていないか） */
  isActive(): boolean
  /** この登録が現在も有効な場合だけ解除する（新しい登録は解除しない） */
  unregister(): void
}

/** AuthSession.getIdToken の失敗。network は通信失敗（ApiNetworkError に変換する）。 */
export class AuthTokenError extends Error {
  readonly reason: 'network' | 'unavailable'

  constructor(reason: 'network' | 'unavailable') {
    super(`ID token unavailable: ${reason}`)
    this.name = 'AuthTokenError'
    this.reason = reason
  }
}

type RegistrationEntry = { readonly provider: AuthSessionProvider; readonly onRevoked?: () => void }

/** 現在の登録。登録ごとに別のオブジェクトにし、同じ provider の再登録とも区別する。 */
let currentRegistration: RegistrationEntry | null = null

/**
 * 認証セッションの提供元を登録する。後から登録したものが有効になり、以前の登録は無効になる。
 * 認証付きリクエストは、開始時の登録が完了時まで有効な場合だけ結果を返す。
 * onRevoked は、この登録が別の登録に置き換えられた時点で同期的に呼ばれる（所有者自身の unregister では呼ばれない）。
 * 置き換えられた側はここで自分のセッション・通信・処理を無効化する。呼ばれる時点で isActive() は既に false。
 */
export function registerAuthSessionProvider(
  provider: AuthSessionProvider,
  onRevoked?: () => void,
): AuthSessionProviderRegistration {
  const entry: RegistrationEntry = { provider, onRevoked }
  const previous = currentRegistration
  currentRegistration = entry
  // 新しい登録を有効にしてから、置き換えられた登録の所有者に通知する（この関数が戻る前に無効化が完了する）
  previous?.onRevoked?.()
  const replacedOther = previous !== null
  return {
    replacedOther,
    isActive: () => currentRegistration === entry,
    unregister: () => {
      if (currentRegistration === entry) currentRegistration = null
    },
  }
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** ID トークン（JWT）として送ってよい文字だけで構成されているか。改行等によるヘッダー注入を防ぐ。 */
const ID_TOKEN_PATTERN = /^[A-Za-z0-9_.-]+$/

const parseUrl = (value: string): URL | null => {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

/**
 * 認証付きリクエストの送信先として信頼できるか。url は new URL で正規化済み。
 * ベース URL 自体も検証する（設定ミスで http の外部ホストや認証情報入りの URL にトークンを送らない）。
 */
function isTrustedAuthTarget(url: URL): boolean {
  const base = parseUrl(env.apiBaseUrl)
  if (!base) return false
  for (const u of [base, url]) {
    if (u.username !== '' || u.password !== '') return false
    const secure = u.protocol === 'https:'
    const devLoopback = env.isDevelopment && u.protocol === 'http:' && LOOPBACK_HOSTS.has(u.hostname)
    if (!secure && !devLoopback) return false
  }
  if (url.origin !== base.origin) return false
  // ドットセグメント等でベースパスの外に出ていないこと
  const basePath = base.pathname.replace(/\/+$/, '')
  return basePath === '' || url.pathname === basePath || url.pathname.startsWith(`${basePath}/`)
}

/**
 * 開始時点の登録と認証セッションを確定し、それらが今も有効かを判定する関数と組にして返す。
 * 登録が置き換わった・解除された、セッションが変わった・終了した場合は有効でない。
 */
function beginAuthSession() {
  const registration = currentRegistration
  const session = registration?.provider.current() ?? null
  if (!registration || !session || session.signal.aborted) throw new ApiAuthError('no-session')
  const isCurrent = () =>
    currentRegistration === registration && registration.provider.current() === session && !session.signal.aborted
  return { session, isCurrent }
}

/**
 * ID トークンを取得する。signal（呼び出し側のキャンセルとセッション終了を合成したもの）が abort されたら、
 * SDK の処理の完了を待たずに ApiAbortError で終える（遅れて届いた結果・例外は捨てる）。
 */
async function fetchIdToken(
  session: AuthSession,
  signal: AbortSignal,
  safeUrl: string,
  force: boolean,
): Promise<string> {
  if (signal.aborted) throw new ApiAbortError()
  const tokenPromise = Promise.resolve().then(() => session.getIdToken(force))
  // 待つのをやめた後に SDK 側が reject しても、未処理の rejection にしない
  tokenPromise.catch(() => undefined)
  let onAbort = () => {}
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new ApiAbortError())
    signal.addEventListener('abort', onAbort, { once: true })
  })
  let token: unknown
  try {
    token = await Promise.race([tokenPromise, aborted])
  } catch (error) {
    // キャンセル・セッション終了は、トークン取得の失敗（認証エラー・通信エラー）より優先する
    if (signal.aborted || error instanceof ApiAbortError) throw new ApiAbortError()
    if (error instanceof AuthTokenError && error.reason === 'network') throw new ApiNetworkError(safeUrl)
    throw new ApiAuthError('token-unavailable')
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
  if (typeof token !== 'string' || !ID_TOKEN_PATTERN.test(token)) throw new ApiAuthError('token-unavailable')
  return token
}

// ---- 実装 ----------------------------------------------------------------

/** VITE_API_BASE_URL を検証する。http/https で、ユーザー名・パスワード・クエリ・フラグメントを含まないこと。 */
function assertValidBaseUrl(): void {
  if (!env.apiBaseUrl) throw new ApiConfigError('missing')
  // '?' や '#' だけの空のクエリ・フラグメントも URL オブジェクトでは検出できないため文字列で確認する
  if (/[?#]/.test(env.apiBaseUrl)) throw new ApiConfigError('invalid')
  const base = parseUrl(env.apiBaseUrl)
  if (!base || (base.protocol !== 'https:' && base.protocol !== 'http:')) throw new ApiConfigError('invalid')
  if (base.username !== '' || base.password !== '') throw new ApiConfigError('invalid')
}

function buildUrl(path: string, query?: QueryParams): URL {
  assertValidBaseUrl()
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const url = parseUrl(`${env.apiBaseUrl}${normalizedPath}`)
  // 生の URL 解析例外（入力値を含みうる）は外に出さない
  if (!url) throw new ApiConfigError('invalid')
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
  const { method = 'GET', query, body, headers, signal, responseBody = 'json', auth = false } = options
  const url = buildUrl(path, query)
  const safeUrl = toSafeUrl(url)

  if (signal?.aborted) throw new ApiAbortError()

  const callerHeaders = new Headers(headers)
  // 呼び出し側の Authorization 指定は、auth 未指定の公開 API への付与・認証付き通信の検証の迂回のどちらも許さない
  if (callerHeaders.has('Authorization')) throw new ApiAuthError('forbidden-header')

  const finalHeaders = new Headers()
  if (responseBody !== 'none') finalHeaders.set('Accept', 'application/json')
  if (body !== undefined && !(body instanceof FormData)) finalHeaders.set('Content-Type', 'application/json')
  callerHeaders.forEach((value, key) => finalHeaders.set(key, value))

  if (body instanceof FormData) finalHeaders.delete('Content-Type')
  if (!auth) return send(url, safeUrl, { method, headers: finalHeaders, body, signal, responseBody })

  if (!isTrustedAuthTarget(url)) throw new ApiAuthError('untrusted-target')
  const { session, isCurrent } = beginAuthSession()
  /** 旧セッションの結果を新しいセッションに渡さない（セッションが変わっていれば中断扱いにする） */
  const assertCurrent = () => {
    if (!isCurrent()) throw new ApiAbortError()
  }

  const combinedSignal = signal ? AbortSignal.any([signal, session.signal]) : session.signal

  // 認証依存関数で処理前に拒否される操作だけを許可する。購入は対象外。
  const replayable =
    method === 'GET' ||
    (method === 'POST' && ['/api/users', '/api/items', '/api/images', '/api/ai/description'].includes(path)) ||
    (method === 'PATCH' && path === '/api/me') ||
    ((method === 'PATCH' || method === 'DELETE') && /^\/api\/items\/[a-f0-9-]{36}$/i.test(path))
  for (let attempt = 0; ; attempt++) {
    assertCurrent()
    try {
      const token = await fetchIdToken(session, combinedSignal, safeUrl, attempt === 1)
      assertCurrent()
      if (combinedSignal.aborted) throw new ApiAbortError()
      finalHeaders.set('Authorization', 'Bearer ' + token)
      const result = await send(url, safeUrl, {
        method,
        headers: finalHeaders,
        body,
        signal: combinedSignal,
        responseBody,
        authenticated: true,
        onResponse: assertCurrent,
      })
      assertCurrent()
      return result
    } catch (error) {
      assertCurrent()
      if (combinedSignal.aborted) throw new ApiAbortError()
      if (error instanceof ApiError && error.status === 401) {
        if (attempt === 0 && replayable && (method === 'GET' || errorCode(error) === 'unauthorized')) continue
        session.reauthenticate?.()
        assertCurrent()
      }
      throw error
    }
  }
}

export function errorCode(error: unknown) {
  if (!(error instanceof ApiError)) return
  const b = error.body
  if (
    b &&
    typeof b === 'object' &&
    'error' in b &&
    b.error &&
    typeof b.error === 'object' &&
    'code' in b.error &&
    typeof b.error.code === 'string'
  )
    return b.error.code
}

type SendOptions = {
  method: HttpMethod
  headers: Headers
  body: unknown
  signal: AbortSignal | undefined
  responseBody: ResponseBodyType
  /** 認証付きリクエスト: リダイレクトを追従せず、Cookie・HTTP キャッシュを使わない */
  authenticated?: boolean
  /** レスポンス（ヘッダー）受信直後、ボディを読む前に呼ぶ */
  onResponse?: () => void
}

async function send(url: URL, safeUrl: string, options: SendOptions): Promise<unknown> {
  const { method, headers, body, signal, responseBody, authenticated = false, onResponse } = options
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body instanceof FormData ? body : JSON.stringify(body),
      signal,
      ...(authenticated ? { redirect: 'error', credentials: 'omit', cache: 'no-store' } : {}),
    })
  } catch {
    throw toTransportError(signal, safeUrl)
  }

  if (onResponse) {
    try {
      onResponse()
    } catch (error) {
      void response.body?.cancel().catch(() => undefined)
      throw error
    }
  }

  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      url: safeUrl,
      retryAfter: response.status === 429 ? response.headers.get('Retry-After') : null,
      body: await readErrorBody(response, signal),
    })
  }
  return readSuccessBody(response, responseBody, signal, safeUrl)
}

type Options = Omit<RequestOptions, 'method' | 'body'>

export const apiClient = {
  get: (path: string, options?: Options) => request(path, { ...options, method: 'GET' }),
  post: (path: string, body?: unknown, options?: Options) => request(path, { ...options, method: 'POST', body }),
  put: (path: string, body?: unknown, options?: Options) => request(path, { ...options, method: 'PUT', body }),
  patch: (path: string, body?: unknown, options?: Options) => request(path, { ...options, method: 'PATCH', body }),
  delete: (path: string, options?: Options) => request(path, { ...options, method: 'DELETE' }),
}
