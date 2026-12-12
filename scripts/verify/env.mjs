// 検証スクリプト共通の環境変数の隔離。
// Vite はシェルの環境変数（process.env の VITE_*）も読み込むため、開発者の環境（VITE_FIREBASE_* 等）が
// 検証用のビルド・サーバーに混ざらないよう、VITE_* を一旦すべて外し、指定した値だけを設定して実行する。
// .env.local 等のファイルは、各スクリプトが空の envDir を使うことで読み込まない。

/**
 * VITE_* を vars の値だけにした状態で fn を実行し、終了後に元の環境変数へ戻す。
 * vars に NODE_ENV を含めた場合はそれも一時的に設定する（import.meta.env.DEV はサーバー作成時の NODE_ENV で決まる）。
 */
export async function withIsolatedEnv(vars, fn) {
  const touched = (key) => key.startsWith('VITE_') || key in vars
  const saved = Object.fromEntries(Object.entries(process.env).filter(([key]) => touched(key)))
  for (const key of Object.keys(process.env)) if (touched(key)) delete process.env[key]
  for (const [key, value] of Object.entries(vars)) if (value !== undefined) process.env[key] = value
  try {
    return await fn()
  } finally {
    for (const key of Object.keys(process.env)) if (touched(key)) delete process.env[key]
    Object.assign(process.env, saved)
  }
}
