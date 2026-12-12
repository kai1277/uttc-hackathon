// Firebase SDK を利用する唯一のファイル。ほかのファイルは AuthAdapter（types/）を通して認証基盤を使う。
// - 使用する製品は Firebase Authentication のみ（firebase/app と firebase/auth 以外を import しない）
// - Firebase の設定がない場合は initializeApp を呼ばず null を返す（アプリの公開画面は動作させる）
// - 検証スクリプトはこのモジュールをフェイクに差し替えて実行する（本番コードにテスト用の分岐は置かない）
import { getApp, getApps, initializeApp, setLogLevel } from 'firebase/app'
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth'
import { env } from '@/config/env'
import type { AdapterUser, AuthAdapter } from '../types'

const toAdapterUser = (user: User): AdapterUser => ({
  uid: user.uid,
  email: user.email,
  // forceRefresh はしない（有効期限前の自動更新は SDK に任せる）
  getIdToken: force => user.getIdToken(force),
})

function getFirebaseAuth(): Auth | null {
  const config = env.firebase
  if (!config) return null
  // 本番では SDK のログ（エラー内容を含みうる）をコンソールに出さない
  if (!env.isDevelopment) setLogLevel('silent')
  const app = getApps().length > 0 ? getApp() : initializeApp(config)
  // 永続化は SDK 既定（ブラウザの IndexedDB。タブを閉じてもログインを維持し、他タブと同期する）
  return getAuth(app)
}

/** Firebase の設定がない・初期化に失敗した場合は null（認証機能は unavailable になる）。 */
export function createAuthAdapter(): AuthAdapter | null {
  let auth: Auth | null
  try {
    auth = getFirebaseAuth()
  } catch {
    // 設定値の不備など。例外の内容（設定値を含みうる）は出力しない
    return null
  }
  if (!auth) return null
  const firebaseAuth = auth

  return {
    onUserChanged: (listener) =>
      onAuthStateChanged(firebaseAuth, (user) => listener(user ? toAdapterUser(user) : null)),
    currentUser: () => (firebaseAuth.currentUser ? toAdapterUser(firebaseAuth.currentUser) : null),
    signIn: async (email, password) =>
      toAdapterUser((await signInWithEmailAndPassword(firebaseAuth, email, password)).user),
    signUp: async (email, password) =>
      toAdapterUser((await createUserWithEmailAndPassword(firebaseAuth, email, password)).user),
    signOut: () => signOut(firebaseAuth),
  }
}
