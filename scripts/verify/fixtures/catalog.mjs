const rows = [
  [
    '0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01',
    'Python入門 教科書',
    1800,
    '本',
    '大学の授業で使用した Python の入門書です。\n数ページに書き込みがあります。',
    1,
  ],
  [
    '1c2d4e6f-8b52-4e7c-a0d2-3a9b6e4c7d02',
    '線形代数の参考書',
    2400,
    '本',
    '演習問題の解答付きの参考書です。\n目立った汚れはありません。',
    1,
  ],
  [
    '2d3e5f70-9c63-4f8d-b1e3-4bac7f5d8e03',
    'ワイヤレスイヤホン',
    6500,
    '家電',
    '半年ほど使用したワイヤレスイヤホンです。\n充電ケース付き。',
    2,
  ],
  [
    '3e4f6071-ad74-4a9e-82f4-5cbd806e9f04',
    'USB-C 充電器 65W',
    3200,
    '家電',
    'ノートパソコンにも使える USB-C 充電器です。\n画像のない商品の表示確認用です。',
    0,
  ],
  [
    '4f507182-be85-4baf-93a5-6dce917fa005',
    'ノートパソコンスタンド',
    2980,
    '家電',
    '折りたたみ式のアルミ製スタンドです。\n高さを 6 段階で調整できます。',
    1,
  ],
  [
    '50618293-cf96-4cc0-a4b6-7edfa280b106',
    'デニムジャケット',
    4800,
    'ファッション',
    'M サイズのデニムジャケットです。\n数回着用しました。',
    3,
  ],
  [
    '617293a4-d0a7-4dd1-b5c7-8fe0b391c207',
    'スニーカー 26cm',
    7200,
    'ファッション',
    '白のスニーカーです。\n靴底に多少のすり減りがあります。',
    2,
  ],
  [
    '7283a4b5-e1b8-4ee2-86d8-90f1c4a2d308',
    'キャンバストートバッグ',
    1500,
    'ファッション',
    'A4 サイズが入るトートバッグです。\n画像のない商品の表示確認用です。',
    0,
  ],
  [
    '8394b5c6-f2c9-4ff3-97e9-a102d5b3e409',
    '方眼ノート 5冊セット',
    600,
    '文房具',
    '未使用の方眼ノート 5 冊セットです。',
    1,
  ],
  [
    '94a5c6d7-03da-4004-a8fa-b213e6c4f50a',
    'ボールペン 10本セット',
    600,
    '文房具',
    '黒インクのボールペン 10 本セットです。\n未開封です。',
    1,
  ],
  [
    'a5b6d7e8-14eb-4115-b90b-c324f7d5a60b',
    'ボードゲーム（2〜4人用）',
    3800,
    'ホビー',
    '2〜4 人で遊べるボードゲームです。\n部品はすべてそろっています。',
    2,
  ],
  [
    'b6c7e8f9-25fc-4226-8a1c-d435a8e6b70c',
    'フィルムカメラ',
    24800,
    'ホビー',
    '動作確認済みのフィルムカメラです。\nストラップ付き。',
    1,
  ],
]
const uuid = (n) => 'ca000000-0000-4000-8000-' + String(n).padStart(12, '0')
const date = '2026-01-01T00:00:00Z'
export const categories = [...new Set(rows.map((r) => r[3]))].map((name, i) => ({ name, id: uuid(i), sort_order: i }))
const seller = { id: uuid(55), display_name: '出品者', created_at: date }
const catalog = rows.map(([id, name, price, label, description, n]) => {
  const category = categories.find((c) => c.name === label)
  const images = Array.from({ length: n || 1 }, (_, i) => ({
    id: uuid(i + 10),
    url: n
      ? 'data:image/svg+xml,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><title>' + i + '</title></svg>',
        )
      : 'data:image/png,broken',
    sort_order: i,
  }))
  return {
    id,
    name,
    price,
    category,
    category_id: category.id,
    description,
    images,
    seller,
    seller_id: seller.id,
    brand: null,
    condition: 'good',
    status: 'listed',
    thumbnail_url: images[0].url,
    created_at: date,
    updated_at: date,
  }
})
export function catalogResponse(path, q) {
  if (path === '/api/categories') return { items: categories }
  if (path === '/api/me') return { id: uuid(44), display_name: '利用者', created_at: date, updated_at: date }
  if (path.startsWith('/api/items/')) return catalog.find((i) => path.endsWith(i.id))
  const norm = (s) => s.normalize('NFKC').toLowerCase()
  const terms = norm(q.get('q') || '').split(/\s+/)
  const items = catalog.filter(
    (i) =>
      (!q.has('category_id') || i.category_id === q.get('category_id')) && terms.every((t) => norm(i.name).includes(t)),
  )
  if (q.get('sort')?.startsWith('price'))
    items.sort((a, b) => (a.price - b.price) * (q.get('sort') === 'price_asc' ? 1 : -1))
  const limit = Number(q.get('limit') || 20),
    offset = Number(q.get('offset') || 0)
  return { items: items.slice(offset, offset + limit), total: items.length, limit, offset }
}
