import type { ItemCondition, ItemStatus } from '../types'

// 表示ラベル（api-contract.md §2.2 の FE 用の参考）
export const CONDITION_LABELS: Record<ItemCondition, string> = {
  new: '新品・未使用',
  like_new: '未使用に近い',
  good: '目立った傷や汚れなし',
  fair: 'やや傷や汚れあり',
  poor: '傷や汚れあり',
  very_poor: '全体的に状態が悪い',
}

export const STATUS_LABELS: Record<ItemStatus, string> = {
  listed: '販売中',
  reserved: '取引中',
  sold: '売り切れ',
  withdrawn: '出品取り消し',
}
