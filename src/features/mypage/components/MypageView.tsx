import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { TransactionHistoryList } from '@/features/transactions'
import { useMyProfile } from '../hooks/use-my-profile'
import { MyListingsSection } from './MyListingsSection'
import { ProfileSection } from './ProfileSection'
import './mypage.css'

/** マイページ（プロフィール・出品一覧・購入履歴・販売履歴）。 */
export function MypageView() {
  const profile = useMyProfile()

  return (
    <>
      <h1>マイページ</h1>
      {/* 【暫定】正式 API（BE-02 / BE-03 / BE-04）接続前のため明示する（接続時に削除） */}
      <p className="sub" role="note">
        表示しているプロフィール・出品・取引は画面確認用のモックデータです（再読み込みで初期状態に戻ります）。
      </p>
      {profile.isError ? (
        <ErrorMessage title="プロフィールを取得できませんでした" error={profile.error} onRetry={() => void profile.refetch()} />
      ) : profile.isPending ? (
        <Loading label="プロフィールを読み込み中…" />
      ) : (
        <>
          <ProfileSection me={profile.data} />
          <MyListingsSection userId={profile.data.id} />
        </>
      )}
      <section className="card" aria-labelledby="mypage-purchases">
        <h2 id="mypage-purchases">購入履歴</h2>
        <TransactionHistoryList role="buyer" />
      </section>
      <section className="card" aria-labelledby="mypage-sales">
        <h2 id="mypage-sales">販売履歴</h2>
        <TransactionHistoryList role="seller" />
      </section>
    </>
  )
}
