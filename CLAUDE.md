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

```bash
npm install
cp .env.example .env.local   # VITE_API_BASE_URL を設定
npm run dev                  # http://localhost:5173
npm run lint                 # oxlint
npm run build                # tsc -b && vite build
```

**検証（必須）:** 実装完了時は `npm run lint` と `npm run build` を実行し、両方が通ることを確認する（CI と同じ内容）。

---

## 3. フロントエンド固有のルール

### アーキテクチャ（Bulletproof React 準拠の feature-based）
```
src/
├── app/          # アプリのエントリ・ルーティング・プロバイダー
├── features/     # 機能単位のモジュール
│   └── <feature>/
│       ├── api/         # その feature の API 呼び出し
│       ├── components/  # その feature 専用のコンポーネント
│       ├── hooks/       # その feature 専用の hooks
│       ├── types/       # その feature 専用の型
│       └── index.ts     # 外部公開インターフェース
├── components/   # 複数 feature で使う汎用 UI コンポーネント
├── hooks/        # 複数 feature で使う汎用 hooks
├── lib/          # API クライアント等、ライブラリのラッパー
├── config/       # 環境変数の読み込み・定数
├── types/        # 複数 feature で使う共通型のみ
└── utils/        # 汎用ユーティリティ関数
```
- feature 固有の API・components・hooks・types は各 feature 内で管理する。
- `src/types/` には**複数 feature で使用する型のみ**を置く。1 つの feature でしか使わない型は feature 内に置く。
- feature の外部公開は `features/<feature>/index.ts` 経由とし、他 feature の内部ファイルを直接 import しない。
- 現状は `src/App.tsx` / `src/main.tsx` のみの初期状態。ディレクトリは必要になったタスクで作成する（空ディレクトリを先回りで作らない）。

### API 通信
- **コンポーネント内に `fetch` 等の API 通信を直接書かない。** `lib/` の API クライアントと `features/<feature>/api/` を経由し、コンポーネントからは hooks 等を通して利用する。
- API のベース URL は `config/` で `import.meta.env.VITE_API_BASE_URL` から読み込み、各所でハードコードしない。

### 型安全性
- TypeScript の `strict` を明示的に有効化する方針とする（現状 `tsconfig.app.json` に未記載。有効化は専用タスクとして扱い、他タスクのついでに変更しない）。
- 安易な `any` を使わない。不明な値は `unknown` で受けて絞り込む。やむを得ず使う場合は理由をコメントする。
- `verbatimModuleSyntax` が有効なため、型のみの import は `import type` を使う。

### 優先順位
- UI の装飾よりも、**機能性・型安全性・保守性**を優先する。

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
