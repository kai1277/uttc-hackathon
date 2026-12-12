import { useParams } from 'react-router'
import { TransactionDetailView } from '@/features/transactions'

// 取引画面（router.tsx で RequireAuth により保護済み）。transactionId の検証は transactions feature 側で行う。
export function TransactionRoute() {
  const { transactionId } = useParams<'transactionId'>()
  return <TransactionDetailView transactionId={transactionId} />
}
