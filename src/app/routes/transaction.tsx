import { useParams } from 'react-router'
import { PagePlaceholder } from '@/components/ui/PagePlaceholder'

// 取引画面。transactions feature 実装時に置き換える。
export function TransactionRoute() {
  const { transactionId } = useParams<'transactionId'>()
  return (
    <PagePlaceholder title="取引画面">
      <p className="muted">transactionId: {transactionId}</p>
    </PagePlaceholder>
  )
}
