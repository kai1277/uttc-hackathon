import { HealthCheckPanel } from '@/features/health'

// 開発用ページ: バックエンド疎通確認と、旧トップページにあったプロジェクト情報を表示する。

const stack = [
  ['フロントエンド', 'React + TypeScript (Vite)', 'Vercel'],
  ['バックエンド', 'Python 3.12 + FastAPI', 'Google Cloud Run'],
  ['データベース', 'PostgreSQL 16', 'Google Cloud SQL'],
  ['AI API', 'Google Gemini API', 'Vertex AI（Gemini Enterprise Agent Platform）'],
  ['機械学習', 'scikit-learn（教師あり: 価格予測 / 教師なし: クラスタリング）', 'Cloud Run 上で推論'],
  ['CI', 'GitHub Actions', 'lint / build / test'],
] as const

const requirements = [
  ['ユーザー登録・認証', '実装中'],
  ['商品出品', '実装中'],
  ['商品購入', '実装中'],
  ['教師あり学習（価格予測）', '実装中'],
  ['教師なし学習（商品クラスタリング）', '実装中'],
  ['Gemini API 連携', '設定状態の確認エンドポイントあり（推論の動作確認は未実施）'],
  ['デプロイ（Cloud Run / Vercel / Cloud SQL）', '構成済み'],
] as const

export function DevHealthRoute() {
  return (
    <>
      <div className="page-header">
        <p className="badge">UTTC Hackathon 2026 / AIコース</p>
        <h1>疎通確認（開発用）</h1>
      </div>

      <section className="card apology">
        <h2>🙇 レビュアーの皆さまへ</h2>
        <p>
          ご確認いただきありがとうございます。そして、申し訳ありません。
          現時点ではアプリ本体の機能はまだ完成していません。
        </p>
        <p>
          ただし、<strong>指定された技術スタックとデプロイ構成（React → Vercel、
          Python → Cloud Run、DB → Cloud SQL、Gemini API）はすべて揃えており</strong>、
          下の「疎通チェック」でバックエンド・DB との通信と、Gemini の設定状態を確認できます
          （Gemini は設定状態のみの確認で、実際の AI 推論は行いません）。
        </p>
        <p>
          ユーザー登録・出品・購入、そして機械学習機能（教師あり・教師なし）は
          <strong>Demo Day（12/12）までに必ず完成させて</strong>発表します。
          当日はぜひ触ってみてください。よろしくお願いいたします。
        </p>
      </section>

      <HealthCheckPanel />

      <section className="card">
        <h2>技術スタック / インフラ</h2>
        <table>
          <thead>
            <tr>
              <th>レイヤー</th>
              <th>言語・ツール</th>
              <th>デプロイ先</th>
            </tr>
          </thead>
          <tbody>
            {stack.map(([layer, tech, where]) => (
              <tr key={layer}>
                <td>{layer}</td>
                <td>{tech}</td>
                <td>{where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>必須要件の対応状況</h2>
        <table>
          <tbody>
            {requirements.map(([req, status]) => (
              <tr key={req}>
                <td>{req}</td>
                <td>{status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
