// 検証専用のフェイク（auth-ui.verify.mjs が Vite プラグインで src/features/auth/lib/firebase-adapter.ts と差し替える）。
// 本番ビルドには含まれない（auth-ui.verify.mjs が dist に目印文字列が無いことを確認する）。
// Firebase には一切接続しない。アカウント・パスワード・トークンはすべて検証用のダミー値。
//
// localStorage で挙動を調整する（ページ読み込み前に設定する）:
//   fake-auth:init-delay … 認証状態の復元にかかる時間（ms）
//   fake-auth:op-delay   … signIn / signUp にかかる時間（ms）
//   fake-auth:signout-delay … signOut にかかる時間（ms）
//   fake-auth:signout-fail  … 設定されている間、signOut は通信エラーで失敗する（ユーザーは残る）
// window.__fakeAuth で操作・観測する（calls: 呼び出し回数、external(uid|null): 他タブでの変更を模した通知）。
import type { AdapterUser, AuthAdapter } from '@/features/auth/types'

export const FAKE_ADAPTER_MARKER = 'FAKE-AUTH-ADAPTER-9c1e'
const DIAG_MARKER = 'DIAG-MARKER-7f3a'
const STORAGE_USER = 'fake-auth:user'

type Account = { uid: string; password: string }

const accounts = new Map<string, Account>([
  ['alice@example.com', { uid: 'uid-alice', password: 'alice-password' }],
  ['bob@example.com', { uid: 'uid-bob', password: 'bob-password' }],
])

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const readNumber = (key: string) => Number(localStorage.getItem(key) ?? '0') || 0

/** Firebase の AuthError と同じ形（code と、内部情報を含む message）の例外 */
const authError = (code: string) =>
  Object.assign(new Error(`Firebase: Error (${code}). internal ${DIAG_MARKER} ${FAKE_ADAPTER_MARKER}`), { code })

let tokenCounter = 0
const toUser = (uid: string, email: string): AdapterUser => ({
  uid,
  email,
  getIdToken: async () => `fake.${uid}.${++tokenCounter}`,
})

const calls = { signIn: 0, signUp: 0, signOut: 0 }
const listeners = new Set<(user: AdapterUser | null) => void>()
let current: AdapterUser | null = null
let restored = false

const persist = () => {
  if (current) localStorage.setItem(STORAGE_USER, JSON.stringify({ uid: current.uid, email: current.email }))
  else localStorage.removeItem(STORAGE_USER)
}
const notify = () => {
  for (const listener of [...listeners]) listener(current)
}

function restore() {
  const raw = localStorage.getItem(STORAGE_USER)
  if (raw) {
    const saved = JSON.parse(raw) as { uid: string; email: string }
    current = toUser(saved.uid, saved.email)
  }
  restored = true
  notify()
}
setTimeout(restore, readNumber('fake-auth:init-delay'))

async function signIn(email: string, password: string): Promise<AdapterUser> {
  calls.signIn++
  await delay(readNumber('fake-auth:op-delay'))
  if (email === 'network@example.com') throw authError('auth/network-request-failed')
  if (email === 'raw@example.com') throw authError('auth/internal-error')
  if (email === 'locked@example.com') throw authError('auth/too-many-requests')
  const account = accounts.get(email)
  // 列挙保護が有効な Firebase と同様、存在しない場合もパスワード違いも同じコード
  if (!account || account.password !== password) throw authError('auth/invalid-credential')
  current = toUser(account.uid, email)
  persist()
  notify()
  return current
}

async function signUp(email: string, password: string): Promise<AdapterUser> {
  calls.signUp++
  await delay(readNumber('fake-auth:op-delay'))
  if (accounts.has(email)) throw authError('auth/email-already-in-use')
  if (password.length < 6) throw authError('auth/weak-password')
  const account = { uid: `uid-new-${accounts.size + 1}`, password }
  accounts.set(email, account)
  current = toUser(account.uid, email)
  persist()
  notify()
  return current
}

export function createAuthAdapter(): AuthAdapter | null {
  return {
    onUserChanged(listener) {
      listeners.add(listener)
      if (restored) queueMicrotask(() => listeners.has(listener) && listener(current))
      return () => {
        listeners.delete(listener)
      }
    },
    currentUser: () => current,
    signIn,
    signUp,
    async signOut() {
      calls.signOut++
      await delay(readNumber('fake-auth:signout-delay'))
      if (localStorage.getItem('fake-auth:signout-fail')) throw authError('auth/network-request-failed')
      current = null
      persist()
      notify()
    },
  }
}

Object.assign(window, {
  __fakeAuth: {
    marker: FAKE_ADAPTER_MARKER,
    calls,
    /** 他タブでのログイン・ログアウト（Firebase の認証状態の同期）を模した通知 */
    external(uid: string | null) {
      const entry = [...accounts.entries()].find(([, a]) => a.uid === uid)
      current = uid && entry ? toUser(uid, entry[0]) : null
      persist()
      notify()
    },
  },
})
