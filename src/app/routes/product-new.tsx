import { CreateListingForm } from '@/features/listings'

// 商品出品。
export function ProductNewRoute() {
  return (
    <section>
      <div className="page-header">
        <h1>商品出品</h1>
        {/* 【暫定】正式な商品 API に接続するまではモックで動作しているため明示する（API 接続時に削除） */}
        <p className="sub" role="note">
          現在は画面確認用のモックで動作しています。出品内容はこのブラウザ内にのみ保持され、実際には出品されません。
        </p>
      </div>
      <CreateListingForm />
    </section>
  )
}
