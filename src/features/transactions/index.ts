// transactions feature の外部公開インターフェース。他の場所からはこのファイル経由で import する。
//
// 【暫定】正式 API（BE-02 / BE-03 / BE-04）への接続前のため、契約を再現したモック API を使っている。
// - marketplaceRequest … モック API の呼び出し（mypage feature の api/ が使う。正式接続時は共通 apiClient に置き換え）
// - Firebase UID とアプリ内部のユーザー ID（UUID）は別物。モックは Firebase UID ごとに内部ユーザーを自動作成する
export { ProductPurchaseView } from './components/ProductPurchaseView'
export { StatusBadge } from './components/StatusBadge'
export { TransactionDetailView } from './components/TransactionDetailView'
export { TransactionHistoryList } from './components/TransactionHistoryList'
export { getMockListingSeed } from './mocks/marketplace-mock'
export { marketplaceRequest } from './api/client'
export { formatDateTime, formatPrice } from './utils/format'
export { transactionKeys } from './hooks/query-keys'
export type { ItemStatus, UserPublic } from './types'
