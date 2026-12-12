// mypage feature の型（契約 UserMe・ItemSummary・ItemSummaryPage を api/ で検証した結果。snake_case のまま扱う）。
import type { ItemStatus } from '@/features/transactions'

/**
 * 自分の情報（契約 UserMe）。id はアプリ内部のユーザー ID（UUID）で、Firebase UID とは別物。
 * 【暫定】BE-02 接続前はモックの値。
 */
export type UserMe = {
  id: string
  display_name: string
  created_at: string
  updated_at: string
}

/** 出品一覧の商品（契約 ItemSummary のうち表示に使う項目）。 */
export type MyItem = {
  id: string
  name: string
  price: number
  status: ItemStatus
  thumbnail_url: string | null
  created_at: string
}

export type MyItemPage = { items: MyItem[]; total: number; limit: number; offset: number }

/** 出品一覧の表示条件。active は U5 の既定（withdrawn を除く）、withdrawn は status=withdrawn で取得する。 */
export type MyItemsFilter = 'active' | 'withdrawn'
