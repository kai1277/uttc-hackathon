# CLAUDE.md — uttc-hackathon（フロントエンド）

次世代フリマアプリ（UTTC Hackathon 2026 / AIコース）のフロントエンドです。
このリポジトリで作業する Claude Code セッションは、以下の規約に必ず従ってください。

- バックエンド: [uttc-hackathon-backend](https://github.com/kai1277/uttc-hackathon-backend)（FastAPI / Cloud Run）
- デプロイ: Vercel（`vercel.json`、Root Directory はリポジトリのルート）
- **このリポジトリは PUBLIC です。** 書いたもの・出力したものはすべて公開される前提で扱ってください。

---

## 1. 共通ルール（フロントエンド・バックエンド共通）

### 並列開発（Git Worktree）
- Git Worktree を使い、**タスク単位**で並列開発する。1 タスク = 1 ブランチ = 1 Worktree。
- Worktree は両リポジトリの親ディレクトリにある `worktrees/` 配下に置く（例: `worktrees/frontend/<task>`）。作成・削除はユーザーの指示があった場合のみ行う。
- **作業開始時に必ず以下を確認し、結果を把握してから作業する。**
  ```bash
  git branch --show-current
  git status
  git worktree list
  ```
- **割り当てられた Worktree 内のみで作業する。** 他の Worktree・メインのチェックアウト・バックエンドリポジトリのファイルは編集しない。
- 担当範囲外の変更や、タスクに不要なリファクタリング・整形・リネームを行わない。

### 契約の変更は報告
- **API 契約（エンドポイント・リクエスト/レスポンス形式）、複数 feature で共有する型（`src/types/`）、DB スキーマ**の変更が必要になった場合は、独断で変更せず、理由と変更案をユーザーに報告して判断を仰ぐ。
- バックエンド側の API が未実装・仕様不明の場合も、推測で契約を確定させず報告する（暫定のモックを置く場合はその旨を明記）。

### Git 操作
- ユーザーの許可なく `commit` / `push` / `merge` / `rebase` / `reset` を行わない。
- `git checkout -- .`、`git clean`、`git stash drop` などの作業内容を失う操作も行わない。

### 秘密情報
- `.env`、`.env.local`、APIキー、サービスアカウントキー、トークン、GCP プロジェクト固有の値をコミット・出力しない（`.gitignore` 済みでも中身をログやレポートに貼らない）。
- フロントエンドの環境変数（`VITE_*`）はビルド成果物に埋め込まれ**誰でも読める**。秘密情報を `VITE_*` に入れない。
- 新しい環境変数を追加する場合は `.env.example` にプレースホルダーのみを記載する。

### 完了報告
実装完了後は、以下を報告する。
1. 変更内容（変更ファイルと要点）
2. テスト・検証結果（実行したコマンドと結果。失敗した場合はその出力）
3. 未解決事項・既知の制約
4. 他タスク・他リポジトリへの影響（API 契約、共通型、環境変数、ルーティング等）

### その他
- 既存の CI/CD（GitHub Actions `.github/workflows/ci.yml`、Vercel）とインフラ構成を尊重し、勝手に変更しない。
- 不要な依存関係の追加や過度な抽象化を避ける。依存を追加する場合は理由を報告する。
- 並列実行時は実行環境の競合に注意する（§4 参照）。

---

## 2. 技術スタック・コマンド

| 項目 | 内容 |
| --- | --- |
| フレームワーク | React 19 + TypeScript + Vite |
| Lint | oxlint（`.oxlintrc.json`） |
| Node | CI は Node 22 |
| 環境変数 | `VITE_API_BASE_URL`（バックエンドの URL、末尾スラッシュなし） |
| ルーティング | React Router v7（`react-router`） |
| サーバー状態 | TanStack Query v5 |

```bash
npm ci                       # package-lock.json どおりにインストール
cp .env.example .env.local   # VITE_API_BASE_URL を設定
npm run dev                  # http://localhost:5173（疎通確認は /dev/health）
npm run lint                 # oxlint
npm run build                # tsc -b && vite build

# モックを使った回帰検証（本番のバックエンドには接続しない）
node scripts/verify/api-client.verify.mjs   # 共通 API クライアント・health API 層
node scripts/verify/health-ui.verify.mjs    # /dev/health 画面・各ルート（ローカルの Google Chrome が必要。CHROME_PATH で指定可）
node scripts/verify/error-ui.verify.mjs     # ErrorMessage / RouteErrorBoundary が生のエラーを表示しないこと
```

**検証（必須）:** 実装完了時は `npm run lint` と `npm run build` を実行し、両方が通ることを確認する（CI と同じ内容）。`lib/`・`components/ui/ErrorMessage.tsx`・`components/errors/`・health feature を変更した場合は、上記の検証スクリプトも実行する。

---

## 3. フロントエンド固有のルール

### アーキテクチャ（Bulletproof React 準拠の feature-based）
```
src/
├── main.tsx      # エントリ
├── vite-env.d.ts # 環境変数（VITE_*）の型定義
├── app/          # アプリ全体の構成・ルーティング・プロバイダー
│   ├── App.tsx / provider.tsx / router.tsx
│   └── routes/          # 1 画面 = 1 ファイルのルートコンポーネント（feature を組み立てる）
├── features/     # 機能単位のモジュール
│   └── <feature>/
│       ├── api/         # その feature の API 呼び出し
│       ├── components/  # その feature 専用のコンポーネント
│       ├── hooks/       # その feature 専用の hooks
│       ├── types/       # その feature 専用の型
│       └── index.ts     # 外部公開インターフェース
├── components/   # 複数 feature で使う汎用 UI コンポーネント（layout/ ui/ errors/）
├── hooks/        # 複数 feature で使う汎用 hooks
├── lib/          # API クライアント（api-client.ts）、QueryClient、公開用エラー文言（error-message.ts）
├── config/       # 環境変数の読み込み（env.ts）、ルートのパス定義（paths.ts）
├── types/        # 複数 feature で使う共通型のみ
└── utils/        # 汎用ユーティリティ関数
```
- feature 固有の API・components・hooks・types は各 feature 内で管理する。
- `src/types/` には**複数 feature で使用する型のみ**を置く。1 つの feature でしか使わない型は feature 内に置く。
- feature の外部公開は `features/<feature>/index.ts` 経由とし、他 feature の内部ファイルを直接 import しない。
- 共通基盤（FE-01）として `app/`・`components/`・`config/`・`lib/`・`utils/` と、バックエンド疎通確認の `features/health`（画面は `/dev/health`）が実装済み。`hooks/`・`types/` はまだ無い。ディレクトリは必要になったタスクで作成する（空ディレクトリを先回りで作らない）。
- import は `@/` エイリアス（`src/` を指す）を使う。

### 並列開発のルール（feature 単位）
- 各タスクは**担当する `features/<feature>/` と、担当画面の `app/routes/<page>.tsx` の中だけで実装する。** ルートコンポーネントは feature の `index.ts` から import して画面を組み立てる。
- 予定している画面のルート（ホーム・商品詳細・出品・ログイン・登録・マイページ・取引・404）は `router.tsx` と `config/paths.ts` に**登録済み**。既存画面の実装ではこれらを変更せず、`app/routes/<page>.tsx` のプレースホルダーを置き換える。
- **共有ファイルは競合しやすいため、変更は必要最小限にする**: `app/router.tsx`（ルート定義）、`config/paths.ts`（パス定義）、`components/layout/Header.tsx`（共通ヘッダー・ナビ）、`src/index.css`（全体スタイル）、`lib/api-client.ts`（共通 API クライアント）、`lib/error-message.ts`、`app/provider.tsx`（Provider）、`lib/query-client.ts`（QueryClient の既定設定）。共通 API クライアントと QueryClient の既定値の変更は全 feature に影響するため、ユーザーに報告してから行う。新しい画面の追加など変更が必要な場合は、該当行の追加だけにとどめ、既存行の並べ替え・整形をしない。
- feature 専用のスタイルは feature 内に置き、`index.css` には全体共通のものだけを追加する。
- リンクは `paths.<name>.getHref()` で生成し、URL 文字列をハードコードしない。
- TanStack Query の queryKey は feature 名から始める（例: `['products', productId]`）。

### API 通信
- **コンポーネント内に `fetch` 等の API 通信を直接書かない。** `lib/` の API クライアントと `features/<feature>/api/` を経由し、コンポーネントからは hooks 等を通して利用する。
- API のベース URL は `config/` で `import.meta.env.VITE_API_BASE_URL` から読み込み、各所でハードコードしない。
- **共通 API クライアント（`lib/api-client.ts`）の戻り値は `unknown`。** `features/<feature>/api/` で型ガード（`utils/type-guards.ts` の `isRecord` 等）によりレスポンスの構造を検証し、具体的な型に絞り込んでから返す。未検証の値を `as T` 等で任意の型に変換しない（スキーマライブラリの追加は要相談）。
- レスポンスボディの期待値を `responseBody` で指定する。既定の `'json'` は空ボディ・非 JSON・壊れた JSON を `ApiResponseFormatError`（契約違反）にする。204 や空ボディが正当な API は `'json-optional'`（空なら `undefined`）または `'none'` を使う。
- 失敗はエラークラスで区別する: `ApiError`（HTTP 2xx 以外）/ `ApiNetworkError`（接続失敗）/ `ApiResponseFormatError`（形式不正）/ `ApiAbortError`（キャンセル）/ `ApiConfigError`（接続先未設定）。
- queryFn では TanStack Query から渡される `signal` を API 関数に渡す。キャンセル（`ApiAbortError`）を通信エラーとして表示しない。

### エラー表示と診断情報
- **公開画面に生の例外メッセージ・スタックトレース・バックエンドの診断文字列（`ApiError.body`、エラーレスポンスの `detail` 等）を表示しない。** 表示する文言は `lib/error-message.ts` の `getPublicErrorMessage()`（固定文言＋必要に応じて HTTP ステータス）または `components/ui/ErrorMessage` を使う。
- 成功レスポンスに含まれる診断情報（DB バージョン、内部状態等）も公開画面に表示しない。開発時のみ必要な情報は `env.isDevelopment` で出し分ける。
- エラーオブジェクトやレスポンスボディを `console` やエラー収集サービスにそのまま出力しない（URL のクエリ文字列・トークン等が含まれうる）。`ApiError` 等が保持する `url` はクエリ文字列を除外済み。

### 型安全性
- TypeScript の `strict` は `tsconfig.app.json` / `tsconfig.node.json` で有効化済み。無効化・緩和（`// @ts-ignore` の多用等）をしない。
- 安易な `any` を使わない。不明な値は `unknown` で受けて絞り込む。やむを得ず使う場合は理由をコメントする。
- `verbatimModuleSyntax` が有効なため、型のみの import は `import type` を使う。

### 優先順位
- UI の装飾よりも、**機能性・型安全性・保守性**を優先する。

### 後続タスクで対応必須の事項（FE-01 レビューからの引き継ぎ）
以下は未対応。該当タスクでは必ず対応し、方式・形式は独断で決めずユーザーに確認する。

- **FE01-04 認証とキャッシュのセッション境界**（認証機能の実装時）
  - 認証付きリクエストを明示する（全リクエストに一律で認証情報を付けない。`setRequestHeadersResolver` の扱いを含めて設計する）
  - 認証情報の送信先オリジンを検証する（`VITE_API_BASE_URL` 以外に送らない）
  - 認証付き通信のリダイレクト方針を決める
  - ユーザー単位の Query Key にする（ユーザー間でキャッシュを共有しない）
  - ログアウト・アカウント切替時に通信をキャンセルし、キャッシュを除去する
- **FE01-06 商品 ID とルーティングの衝突**（バックエンドとの API 契約確定後）
  - 商品 ID の形式を確定する（現在 `paths.productDetail.getHref` は `string | number` を受け付ける）
  - ルートパラメータの ID を実行時に検証する
  - 予約語（例: `/products/new` の `new`）やパスの正規化によるルートの衝突を防ぐ
- **FE01-R2-04 React Router のコンソール出力とエラー収集方針**（エラー収集の導入時）
  - React Router は捕捉したルートエラーを開発時のコンソールに出力する。エラー収集サービスを導入する際は、`RouterProvider` の `onError` 等で出力内容を制御し、例外の message・URL のクエリ・レスポンスボディ等の秘密情報や診断情報が送信されないよう設計する

---

## 4. 実行環境の競合に注意

| 用途 | デフォルトポート |
| --- | --- |
| Vite dev server | 5173 |
| バックエンド（uvicorn） | 8080 |
| PostgreSQL（docker compose） | 5432 |

- 複数 Worktree で同時に `npm run dev` する場合は `npm run dev -- --port 5174` のようにポートをずらす。バックエンドの CORS 既定値は `http://localhost:5173` のみなので、別ポートで API に接続できない場合はその旨を報告する（バックエンド設定は勝手に変えない）。
- 起動したサーバーは作業終了時に停止する。他セッションが起動したプロセスを停止しない。
- `node_modules` は Worktree ごとに独立している。必要なら Worktree 内で `npm ci` を実行する（`package-lock.json` を不用意に更新しない）。
