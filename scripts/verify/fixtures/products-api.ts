// 検証専用のフィクスチャ（products-ui.verify.mjs が Vite dev server のプラグインで差し替える。本番ビルドには含まれない）。
// products feature の api/get-products.ts・api/get-product.ts の代わりに読み込まれ、
// sessionStorage の 'verify:products-api' に応じてローディング・エラーの状態を再現する。
//   loading    … 応答しない（キャンセルされるまで待つ）
//   error      … 常に失敗する（生のメッセージに診断文字列を含める）
//   error-once … ページ読み込み後の最初の 1 回だけ失敗する（再試行の検証用）
//   それ以外   … 本物の取得関数（先行実装用のモック）に委譲する
// ※ 検証のため feature の内部ファイルを直接 import している（アプリのコードでは index.ts 経由とすること）。
import { getProduct as realGetProduct } from '@/features/products/api/get-product'
import { getProducts as realGetProducts } from '@/features/products/api/get-products'
import { ApiAbortError } from '@/lib/api-client'

const DIAG_MARKER = 'DIAG-MARKER-7f3a'
let calls = 0

async function simulate(signal: AbortSignal | undefined): Promise<void> {
  calls += 1
  const scenario = sessionStorage.getItem('verify:products-api')
  if (scenario === 'loading') {
    await new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new ApiAbortError()), { once: true })
    })
  }
  if (scenario === 'error' || (scenario === 'error-once' && calls === 1)) {
    throw new Error(`internal failure ${DIAG_MARKER}`)
  }
}

export async function getProducts(filters:Parameters<typeof realGetProducts>[0],signal?: AbortSignal) {
  await simulate(signal)
  return realGetProducts(filters,signal)
}

export async function getProduct(productId: string, signal?: AbortSignal) {
  await simulate(signal)
  return realGetProduct(productId, signal)
}
