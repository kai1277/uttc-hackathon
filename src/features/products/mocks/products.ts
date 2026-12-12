// 【先行実装用のモックデータ】実際に出品されている商品ではない。
// 正式な商品 API（ARCH-01）が確定するまで、api/ の取得関数だけがこのファイルを参照する。
// コンポーネント・hooks から直接 import しないこと。
// 本番ビルドに含まれるため、本番公開前に正式 API への置き換えとあわせて削除する。
//
// - ID は UUID 形式のサンプル値（実在のデータとは無関係）
// - 画像は同じディレクトリのローカル SVG プレースホルダー（外部サービスに依存しない）
// - 実在の人物・出品者の情報は含めない
import type { ProductDetail } from '../types'
import book1 from './images/book-1.svg'
import book2 from './images/book-2.svg'
import fashion1 from './images/fashion-1.svg'
import fashion2 from './images/fashion-2.svg'
import fashion3 from './images/fashion-3.svg'
import gadget1 from './images/gadget-1.svg'
import gadget2 from './images/gadget-2.svg'
import hobby1 from './images/hobby-1.svg'
import hobby2 from './images/hobby-2.svg'
import stationery1 from './images/stationery-1.svg'

const SAMPLE_NOTE = '※ これは画面確認用のサンプル商品です。実際には出品されていません。'

const sample = (text: string) => `${text}\n\n${SAMPLE_NOTE}`

export const mockProducts: readonly ProductDetail[] = [
  {
    id: '0b9f3c2e-7a41-4d6b-9c1e-2f8a5d3b6c01',
    title: 'Python入門 教科書',
    price: 1800,
    thumbnailUrl: book1,
    categoryLabel: '本',
    description: sample('大学の授業で使用した Python の入門書です。\n数ページに書き込みがあります。'),
    imageUrls: [book1],
  },
  {
    id: '1c2d4e6f-8b52-4e7c-a0d2-3a9b6e4c7d02',
    title: '線形代数の参考書',
    price: 2400,
    thumbnailUrl: book2,
    categoryLabel: '本',
    description: sample('演習問題の解答付きの参考書です。\n目立った汚れはありません。'),
    imageUrls: [book2],
  },
  {
    id: '2d3e5f70-9c63-4f8d-b1e3-4bac7f5d8e03',
    title: 'ワイヤレスイヤホン',
    price: 6500,
    thumbnailUrl: gadget1,
    categoryLabel: '家電',
    description: sample('半年ほど使用したワイヤレスイヤホンです。\n充電ケース付き。'),
    imageUrls: [gadget1, gadget2],
  },
  {
    id: '3e4f6071-ad74-4a9e-82f4-5cbd806e9f04',
    title: 'USB-C 充電器 65W',
    price: 3200,
    thumbnailUrl: null,
    categoryLabel: '家電',
    description: sample('ノートパソコンにも使える USB-C 充電器です。\n画像のない商品の表示確認用です。'),
    imageUrls: [],
  },
  {
    id: '4f507182-be85-4baf-93a5-6dce917fa005',
    title: 'ノートパソコンスタンド',
    price: 2980,
    thumbnailUrl: gadget2,
    categoryLabel: '家電',
    description: sample('折りたたみ式のアルミ製スタンドです。\n高さを 6 段階で調整できます。'),
    imageUrls: [gadget2],
  },
  {
    id: '50618293-cf96-4cc0-a4b6-7edfa280b106',
    title: 'デニムジャケット',
    price: 4800,
    thumbnailUrl: fashion1,
    categoryLabel: 'ファッション',
    description: sample('M サイズのデニムジャケットです。\n数回着用しました。'),
    imageUrls: [fashion1, fashion2, fashion3],
  },
  {
    id: '617293a4-d0a7-4dd1-b5c7-8fe0b391c207',
    title: 'スニーカー 26cm',
    price: 7200,
    thumbnailUrl: fashion2,
    categoryLabel: 'ファッション',
    description: sample('白のスニーカーです。\n靴底に多少のすり減りがあります。'),
    imageUrls: [fashion2, fashion3],
  },
  {
    id: '7283a4b5-e1b8-4ee2-86d8-90f1c4a2d308',
    title: 'キャンバストートバッグ',
    price: 1500,
    thumbnailUrl: null,
    categoryLabel: 'ファッション',
    description: sample('A4 サイズが入るトートバッグです。\n画像のない商品の表示確認用です。'),
    imageUrls: [],
  },
  {
    id: '8394b5c6-f2c9-4ff3-97e9-a102d5b3e409',
    title: '方眼ノート 5冊セット',
    price: 600,
    thumbnailUrl: stationery1,
    categoryLabel: '文房具',
    description: sample('未使用の方眼ノート 5 冊セットです。'),
    imageUrls: [stationery1],
  },
  {
    id: '94a5c6d7-03da-4004-a8fa-b213e6c4f50a',
    title: 'ボールペン 10本セット',
    price: 600,
    thumbnailUrl: stationery1,
    categoryLabel: '文房具',
    description: sample('黒インクのボールペン 10 本セットです。\n未開封です。'),
    imageUrls: [stationery1],
  },
  {
    id: 'a5b6d7e8-14eb-4115-b90b-c324f7d5a60b',
    title: 'ボードゲーム（2〜4人用）',
    price: 3800,
    thumbnailUrl: hobby1,
    categoryLabel: 'ホビー',
    description: sample('2〜4 人で遊べるボードゲームです。\n部品はすべてそろっています。'),
    imageUrls: [hobby1, hobby2],
  },
  {
    id: 'b6c7e8f9-25fc-4226-8a1c-d435a8e6b70c',
    title: 'フィルムカメラ',
    price: 24800,
    thumbnailUrl: hobby2,
    categoryLabel: 'ホビー',
    description: sample('動作確認済みのフィルムカメラです。\nストラップ付き。'),
    imageUrls: [hobby2],
  },
]
