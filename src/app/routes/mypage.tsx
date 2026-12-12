import { MypageView } from '@/features/mypage'

// マイページ（router.tsx で RequireAuth により保護済み）。
export function MypageRoute() {
  return <MypageView />
}
