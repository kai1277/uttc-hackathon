/// <reference types="vite/client" />

// Vite が公開する環境変数（VITE_*）の型定義。
// VITE_* はビルド成果物に埋め込まれ誰でも読めるため、秘密情報を定義しないこと。
// 新しい変数を追加したら .env.example にもプレースホルダーを追記する。
interface ImportMetaEnv {
  /** バックエンド API のベース URL（末尾スラッシュなし）。例: http://localhost:8080 */
  readonly VITE_API_BASE_URL?: string
  // Firebase の Web クライアント設定（公開してよい識別子）。サービスアカウントキー等は絶対に定義しない。
  readonly VITE_FIREBASE_API_KEY?: string
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string
  readonly VITE_FIREBASE_PROJECT_ID?: string
  readonly VITE_FIREBASE_APP_ID?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
