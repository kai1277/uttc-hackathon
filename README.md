# 次世代フリマアプリ — フロントエンド（UTTC Hackathon 2026 / AIコース）

> ## 🙇 レビュアーの皆さまへ
>
> ご確認いただきありがとうございます。そして、申し訳ありません。
> 中間提出の時点では、アプリ本体の機能（ユーザー登録・出品・購入・機械学習）はまだ完成していません。
>
> ただし、**要件で指定された技術スタックとデプロイ構成はすべて整えています。**
> 公開URLの **`/dev/health`** を開くと、フロントエンド（Vercel）からバックエンド（Cloud Run）・DB（Cloud SQL）へ実際に通信できているかと、
> Gemini（Vertex AI）の設定状態を確認できる「疎通チェック」ページが表示されます（トップページのヘッダーの「疎通確認」からも移動できます）。
> Gemini のチェックは設定状態の確認のみで、実際の推論は実行せず、推論の成功を保証するものではありません。
>
> 必須機能は **Demo Day（12/12）までに必ず完成させて** 発表します。よろしくお願いいたします。

- バックエンドのリポジトリ: https://github.com/kai1277/uttc-hackathon-backend

## 公開URL

| 対象 | URL |
| --- | --- |
| フロントエンド（Vercel） | https://uttc-hackathon-jet.vercel.app （疎通確認: `/dev/health`） |
| バックエンド（Cloud Run） | https://furima-api-qzr7rlwwba-an.a.run.app （`/health`, `/health/db`, `/health/gemini`, `/docs`） |

## 技術スタック（要件との対応）

| レイヤー | 要件 | 採用技術 | デプロイ先 | リポジトリ |
| --- | --- | --- | --- | --- |
| フロントエンド | React | React 19 + TypeScript + Vite（React Router / TanStack Query） | **Vercel** | このリポジトリ |
| バックエンド | Python | Python 3.12 + FastAPI + SQLAlchemy | **Cloud Run** | uttc-hackathon-backend |
| データベース | Cloud SQL | PostgreSQL 16 | **Cloud SQL** | uttc-hackathon-backend |
| AI API | Google Gemini API | Gemini（`google-genai`, Vertex AI 経由） | Vertex AI | uttc-hackathon-backend |
| 機械学習 | 教師あり / 教師なし | scikit-learn 等 | Cloud Run で推論 | uttc-hackathon-backend |
| CI | — | GitHub Actions（lint / build） | — | 両方 |

## アーキテクチャ

```
[Browser]
   │  HTTPS
   ▼
[Vercel]  React (Vite)  ──fetch (VITE_API_BASE_URL)──▶  [Cloud Run]  FastAPI (Python)
                                                         │   │
                                     Unix socket (/cloudsql)   │ Vertex AI (サービスアカウント認証)
                                                         ▼   ▼
                                           [Cloud SQL PostgreSQL]  [Gemini API]
                                     DB パスワードは Secret Manager から注入
```

## ディレクトリ構成

Bulletproof React を参考にした feature-based architecture です。開発規約の詳細は [CLAUDE.md](./CLAUDE.md) を参照してください。

```
src/
├── main.tsx                # エントリ
├── vite-env.d.ts           # 環境変数（VITE_*）の型定義
├── index.css               # 全体共通のスタイル
├── app/                    # アプリ全体の構成
│   ├── App.tsx / provider.tsx / router.tsx
│   └── routes/             # 画面ごとのルートコンポーネント（未実装画面はプレースホルダー）
├── features/               # 機能単位のモジュール（api/ components/ hooks/ types/ index.ts）
│   └── health/             # バックエンド疎通確認（/dev/health）
├── components/             # 共通 UI（layout/ ui/ errors/）
├── config/                 # env.ts（環境変数）、paths.ts（ルートのパス定義）
├── lib/                    # api-client.ts（fetch ラッパー）、query-client.ts、error-message.ts
└── utils/                  # 汎用関数・型ガード
scripts/verify/             # モック API を使った回帰検証スクリプト
```

ルートページ（`/`）は現在、商品一覧の仮画面（プレースホルダー）です。以前トップページにあった疎通チェックとレビュアー向けの案内は `/dev/health` に移動しました。

| パス | 画面 |
| --- | --- |
| `/` | ホーム・商品一覧（仮画面） |
| `/products/:productId` | 商品詳細 |
| `/products/new` | 商品出品 |
| `/login` / `/register` | ログイン / ユーザー登録 |
| `/mypage` | マイページ |
| `/transactions/:transactionId` | 取引画面 |
| `/dev/health` | バックエンド疎通確認（開発用） |

## ローカル開発

Node.js 22（CI と同じ）を使用します。

```bash
npm ci                       # package-lock.json どおりに依存関係をインストール
cp .env.example .env.local   # VITE_API_BASE_URL にバックエンドの URL を設定（末尾スラッシュなし）
npm run dev                  # http://localhost:5173
```

- 疎通確認は http://localhost:5173/dev/health に直接アクセスして行います（ヘッダーの「疎通確認」からも移動できます）。公開環境では https://uttc-hackathon-jet.vercel.app/dev/health です（`vercel.json` の SPA リライトにより直接アクセス・再読み込みが可能）。
- ページを開くと `/health`・`/health/db`・`/health/gemini` の 3 件が自動実行され、「再チェック」ボタンで再実行できます。判定条件は次のとおりです（`src/features/health/api/get-health.ts`）。
  - **OK**: 通常の HTTP 2xx（204 No Content、空ボディ、`detail` / `status` を含まない JSON も OK）
  - **NG**: HTTP 4xx・5xx
  - **NG**: HTTP 2xx でも、レスポンスの JSON が `status: "ng"` の場合（バックエンドの失敗表示の契約に従う）
  - **NG**: 不正な JSON や非 JSON（Content-Type が JSON のメディアタイプでない）など、期待するレスポンス形式に違反する場合
  - **NG**: 接続失敗などのネットワークエラー
  - オフライン時は「接続待ち」、通信中は「確認中…」と表示されます。
- 各チェックの確認内容:
  - `/health/db`（Database）: DB の利用可能状態を確認します（200 `{"status":"ok","detail":"Database available"}` / 503 `{"status":"ng","detail":"Database unavailable"}`）。
  - `/health/gemini`（Gemini設定確認）: Gemini の**設定状態のみ**を確認します（200 `{"status":"ok","detail":"Gemini configured"}` / 503 `{"status":"ng","detail":"Gemini not configured"}`）。実際の Gemini 推論・文章生成は実行せず、推論の成功を保証するものではありません。
- `VITE_API_BASE_URL` が未設定の場合、疎通チェックは「未設定」と表示され、再チェックはできません。
- 本番ビルドでは、バックエンドが返す補足情報（`detail`）やエラー内容は表示しません（`npm run dev` のときのみ成功時の補足情報を表示）。
- バックエンドの CORS 既定値は `http://localhost:5173` のみです。別ポートで起動すると API に接続できない場合があります。
- バックエンドの起動方法は uttc-hackathon-backend の README を参照してください。

## 検証

```bash
npm run lint                 # oxlint
npm run build                # tsc -b（strict）&& vite build
```

CI（GitHub Actions）でも同じ `npm ci` → `npm run lint` → `npm run build` が実行されます。

モック API を使った回帰検証（本番のバックエンドには接続しません）:

```bash
node scripts/verify/api-client.verify.mjs   # 共通 API クライアント・health API 層
node scripts/verify/health-ui.verify.mjs    # /dev/health 画面・各ルート（本番ビルド + headless Chrome）
node scripts/verify/error-ui.verify.mjs     # エラー表示・ルートエラー境界（サーバーサイド描画）
```

`health-ui.verify.mjs` はローカルの Google Chrome を使います。macOS 以外や別の場所にある場合は `CHROME_PATH` で実行ファイルを指定してください。

## デプロイ

Vercel に GitHub リポジトリをインポートし（Root Directory はリポジトリのルート）、
環境変数 `VITE_API_BASE_URL` に Cloud Run の URL を設定します。
