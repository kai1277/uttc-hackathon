import { paths } from '@/config/paths'
import { isRecord } from '@/utils/type-guards'

const INTERNAL_ORIGIN = 'http://internal.invalid'
const MAX_PATH_LENGTH = 2048
// 制御文字（タブ・改行は URL の解析時に除去され、"/\t/evil" が "//evil" になる）とバックスラッシュ
// oxlint-disable-next-line no-control-regex -- 制御文字の拒否が目的
const UNSAFE_CHARS = /[\u0000-\u001f\u007f\\]/

/** 単一のスラッシュで始まり、二重スラッシュ・バックスラッシュ・制御文字を含まない形か */
const hasSafeShape = (value: string) =>
  value.length > 0 && value.length <= MAX_PATH_LENGTH && value.startsWith('/') && !value.startsWith('//') && !UNSAFE_CHARS.test(value)

/** 内部 origin で解釈する。解釈できない・origin が変わる場合は null */
function parseInternal(value: string): URL | null {
  try {
    const url = new URL(value, INTERNAL_ORIGIN)
    return url.origin === INTERNAL_ORIGIN ? url : null
  } catch {
    return null
  }
}

/** ルート照合と同じく、大文字小文字・末尾スラッシュ・パーセントエンコードの違いを無視して比較するための形 */
function toRouteKey(pathname: string): string {
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    // デコードできない場合は元の値で比較する
  }
  return decoded.toLowerCase().replace(/\/+$/, '') || '/'
}

const AUTH_PAGES = new Set([toRouteKey(paths.login.path), toRouteKey(paths.register.path)])

/**
 * ログイン後の戻り先として安全なアプリ内パスなら、正規化したパスを返す。それ以外は null。
 * - 入力と正規化後の両方で、単一のスラッシュで始まること・二重スラッシュ／バックスラッシュ／制御文字がないことを確認する
 *   （例: "/x/..//example.invalid" は正規化すると "//example.invalid" になるため拒否）
 * - 最終的な戻り値を再解釈しても内部 origin のまま同じパスになることを確認する
 * - ログイン・登録画面自身（表記違いを含む）は、循環を防ぐため拒否する
 */
export function toSafeInternalPath(value: unknown): string | null {
  if (typeof value !== 'string' || !hasSafeShape(value)) return null
  const url = parseInternal(value)
  if (!url) return null
  const result = `${url.pathname}${url.search}${url.hash}`
  if (!hasSafeShape(result)) return null
  const reparsed = parseInternal(result)
  if (!reparsed || `${reparsed.pathname}${reparsed.search}${reparsed.hash}` !== result) return null
  if (AUTH_PAGES.has(toRouteKey(url.pathname))) return null
  return result
}

/** location.state から戻り先を取り出す（state は信頼しない）。安全でなければ null。 */
export function getRedirectFromState(state: unknown): string | null {
  return isRecord(state) ? toSafeInternalPath(state.from) : null
}

/** ログイン後の遷移先。安全な戻り先がなければホーム。 */
export function getPostLoginPath(state: unknown): string {
  return getRedirectFromState(state) ?? paths.home.getHref()
}
