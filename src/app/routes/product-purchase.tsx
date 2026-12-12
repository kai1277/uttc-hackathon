import { useParams } from 'react-router'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { useMyProfile } from '@/features/mypage'
import { ProductPurchaseView } from '@/features/transactions'

// 購入確認画面（予定パス: /products/:productId/purchase）。
// 【統合作業で対応】router.tsx・config/paths.ts への登録（RequireAuth で保護すること）と、商品詳細からの導線。
// productId の検証は transactions feature 側で行う。出品者本人の判定に使う内部ユーザー ID は GET /api/me（暫定モック）から取得する。
export function ProductPurchaseRoute() {
  const { productId } = useParams<'productId'>()
  const profile = useMyProfile()

  if (profile.isError) {
    return <ErrorMessage title="利用者情報を取得できませんでした" error={profile.error} onRetry={() => void profile.refetch()} />
  }
  if (profile.isPending) return <Loading label="読み込み中…" />
  return (
    <>
      {/* 【暫定】正式 API 接続前のため明示する（接続時に削除） */}
      <p className="sub" role="note">
        画面確認用のモックデータで動作しています。実際の購入・請求は行われません。
      </p>
      <ProductPurchaseView productId={productId} viewerUserId={profile.data.id} />
    </>
  )
}
