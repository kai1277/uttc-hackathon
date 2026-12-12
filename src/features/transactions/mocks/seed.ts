// 【暫定モック】FE-05 のモック API の初期データ。実在の人物・出品とは無関係のサンプル値。
//
// 商品 ID・商品名・価格は FE-03（features/products/mocks/products.ts）のサンプル商品と一致させている。
// 他 feature の内部ファイルを実行時に import しないため、値を複製している（FE-03 側を変更した場合はここも合わせる）。
// 画像は外部サービスに依存しないよう、共通のインライン SVG プレースホルダーを使う。

/** 商品画像のプレースホルダー（外部への通信が発生しない data URL）。 */
export const PLACEHOLDER_IMAGE_URL =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">' +
      '<rect width="240" height="240" fill="#e8eefc"/>' +
      '<text x="120" y="128" font-size="20" text-anchor="middle" fill="#59636e" font-family="sans-serif">SAMPLE</text>' +
      '</svg>',
  )

/** 他の利用者（モック）。id はアプリ内部のユーザー ID（UUID）。Firebase UID は持たない。 */
export const SAMPLE_SELLER = {
  id: '5e11e7a0-0000-4000-8000-000000000001',
  display_name: 'サンプル出品者',
  created_at: '2026-12-01T00:00:00Z',
} as const

export const SAMPLE_BUYER = {
  id: '5e11e7a0-0000-4000-8000-000000000002',
  display_name: 'サンプル購入者',
  created_at: '2026-12-01T00:00:00Z',
} as const

export const SAMPLE_CATEGORY = { id: '0b6f7c2e-1a2b-4c3d-8e4f-5a6b7c8d9e01', name: 'その他', sort_order: 100 } as const

/** FE-03 のサンプル商品と同じ ID・商品名・価格（出品者は SAMPLE_SELLER、すべて販売中）。 */
export const SHARED_SAMPLE_ITEMS: readonly { id: string; name: string; price: number }[] = [
  { id: '0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01', name: 'Python入門 教科書', price: 1800 },
  { id: '1c2d4e6f-8b52-4e7c-a0d2-3a9b6e4c7d02', name: '線形代数の参考書', price: 2400 },
  { id: '2d3e5f70-9c63-4f8d-b1e3-4bac7f5d8e03', name: 'ワイヤレスイヤホン', price: 6500 },
  { id: '3e4f6071-ad74-4a9e-82f4-5cbd806e9f04', name: 'USB-C 充電器 65W', price: 3200 },
  { id: '4f507182-be85-4baf-93a5-6dce917fa005', name: 'ノートパソコンスタンド', price: 2980 },
  { id: '50618293-cf96-4cc0-a4b6-7edfa280b106', name: 'デニムジャケット', price: 4800 },
  { id: '617293a4-d0a7-4dd1-b5c7-8fe0b391c207', name: 'スニーカー 26cm', price: 7200 },
  { id: '7283a4b5-e1b8-4ee2-86d8-90f1c4a2d308', name: 'キャンバストートバッグ', price: 1500 },
  { id: '8394b5c6-f2c9-4ff3-97e9-a102d5b3e409', name: '方眼ノート 5冊セット', price: 600 },
  { id: '94a5c6d7-03da-4004-a8fa-b213e6c4f50a', name: 'ボールペン 10本セット', price: 600 },
  { id: 'a5b6d7e8-14eb-4115-b90b-c324f7d5a60b', name: 'ボードゲーム（2〜4人用）', price: 3800 },
  { id: 'b6c7e8f9-25fc-4226-8a1c-d435a8e6b70c', name: 'フィルムカメラ', price: 24800 },
]

/** ログイン中の利用者に初回アクセス時に作るサンプル（自分の出品・販売中の取引・取り下げ済み商品）。 */
export const VIEWER_SAMPLE_ITEMS: readonly {
  key: 'own-listed' | 'own-reserved' | 'own-withdrawn'
  name: string
  price: number
}[] = [
  { key: 'own-listed', name: '【サンプル】自分の出品: 卓上ライト', price: 2000 },
  { key: 'own-reserved', name: '【サンプル】自分の出品: 電卓', price: 1200 },
  { key: 'own-withdrawn', name: '【サンプル】取り下げた出品: マグカップ', price: 800 },
]
