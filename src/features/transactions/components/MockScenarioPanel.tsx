// 【開発時のみ】モック API の障害・状態変更を再現する操作パネル。env.isDevelopment のときだけ表示する。
// 正式 API 接続時にモックとあわせて削除する。
import { useState } from 'react'
import { type MockFaultMode, mockControl } from '../mocks/marketplace-mock'

type MockScenarioPanelProps = { itemId: string }

const PURCHASE_FAULTS: { value: MockFaultMode | ''; label: string }[] = [
  { value: '', label: '正常' },
  { value: 'network-before', label: '通信障害（購入は成立しない）' },
  { value: 'network-after', label: '購入成立後に通信障害' },
  { value: 'server-error', label: '5xx（購入は成立しない）' },
  { value: 'commit-later', label: '通信障害、数秒後に購入成立（処理の遅延）' },
  { value: 'hang', label: '応答なし（タイムアウト）' },
]

export function MockScenarioPanel({ itemId }: MockScenarioPanelProps) {
  const [message, setMessage] = useState('')
  const [fault, setFault] = useState<MockFaultMode | ''>('')
  const done = (text: string) => setMessage(`${text}（再読み込みや「購入状況を再確認」で反映を確認できます）`)

  return (
    <aside className="tx-mock-panel" aria-label="モック操作（開発時のみ）">
      <h2>モック操作（開発時のみ・正式 API 接続時に削除）</h2>
      <p>
        <label>
          次の購入 POST：{' '}
          <select
            value={fault}
            onChange={(e) => {
              const value = e.target.value as MockFaultMode | ''
              setFault(value)
              mockControl.clearFaults()
              if (value) mockControl.injectFault('T1', value, 3000)
              setMessage(value ? '次の購入 POST に障害を設定しました' : '障害の設定を解除しました')
            }}
          >
            {PURCHASE_FAULTS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      </p>
      <div className="tx-actions">
        <button
          type="button"
          className="tx-button"
          onClick={() => {
            const current = mockControl.itemStatus(itemId)
            if (current) mockControl.setItemPrice(itemId, current.price + 100)
            done('出品者が価格を 100 円上げました')
          }}
        >
          価格を変更（+100 円）
        </button>
        <button type="button" className="tx-button" onClick={() => (mockControl.purchaseByOther(itemId), done('他の利用者が購入しました'))}>
          他の利用者が購入
        </button>
        <button type="button" className="tx-button" onClick={() => (mockControl.withdrawItem(itemId), done('出品が取り下げられました'))}>
          出品を取り下げ
        </button>
        <button
          type="button"
          className="tx-button"
          onClick={() => (mockControl.injectFault('T2', 'network-before'), done('次の取引一覧の取得を失敗させます'))}
        >
          次の取引一覧の取得を失敗させる
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </aside>
  )
}
