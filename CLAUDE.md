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
| 環境変数 | `VITE_API_BASE_URL`（バックエンドの URL、末尾スラッシュなし）、`VITE_FIREBASE_*`（Firebase の公開クライアント設定 4 つ。README「認証」参照） |
| ルーティング | React Router v7（`react-router`） |
| サーバー状態 | TanStack Query v5 |
| 認証 | Firebase Authentication（`firebase` 12.x。13.x は Node 24.12 以上が必要で CI の Node 22 と合わないため。既知の依存リスクは README「既知の依存関係のリスク」参照） |

```bash
npm ci                       # package-lock.json どおりにインストール
cp .env.example .env.local   # VITE_API_BASE_URL（と、認証を使う場合は VITE_FIREBASE_*）を設定
npm run dev                  # http://localhost:5173（疎通確認は /dev/health）
npm run lint                 # oxlint
npm run build                # tsc -b && vite build

# モックを使った回帰検証（本番のバックエンドには接続しない）
node scripts/verify/api-client.verify.mjs   # 共通 API クライアント・health API 層
node scripts/verify/health-ui.verify.mjs    # /dev/health 画面・各ルート（ローカルの Google Chrome が必要。CHROME_PATH で指定可）
node scripts/verify/error-ui.verify.mjs     # ErrorMessage / RouteErrorBoundary が生のエラーを表示しないこと
node scripts/verify/auth-session.verify.mjs # 認証付きリクエスト・セッション切替・認証操作の競合・ログアウト失敗・Mutation のセッション照合・認証エラー文言（Firebase には接続しない）
node scripts/verify/auth-ui.verify.mjs      # ログイン・登録・ログアウト・認証ガード・本番ビルドの内容（Chrome が必要。認証基盤はフェイク）
node scripts/verify/products-data.verify.mjs      # 契約・検索・認証再試行・AI
node scripts/verify/products-ui.verify.mjs        # 商品一覧・詳細（Chrome）
node scripts/verify/transactions-data.verify.mjs  # 購入・取引・プロフィール
node scripts/verify/transactions-ui.verify.mjs    # 登録・出品・画像・AI・購入・取引（Chrome）
```

**検証（必須）:** 実装完了時は `npm run lint` と `npm run build` を実行し、両方が通ることを確認する（CI と同じ内容）。`lib/`・`components/ui/ErrorMessage.tsx`・`components/errors/`・health feature を変更した場合は、上記の検証スクリプトも実行する。`lib/api-client.ts`・`app/router.tsx`・`components/layout/`・auth feature を変更した場合は、auth の 2 つの検証スクリプトも実行する。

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
- 共通基盤（FE-01）として `app/`・`components/`・`config/`・`lib/`・`utils/` と、バックエンド疎通確認の `features/health`（画面は `/dev/health`）が実装済み。認証基盤（FE-02）として `features/auth` が実装済み（Firebase SDK を使うのは `features/auth/lib/firebase-adapter.ts` のみ）。`hooks/`・`types/` はまだ無い。ディレクトリは必要になったタスクで作成する（空ディレクトリを先回りで作らない）。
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
- 失敗はエラークラスで区別する: `ApiError`（HTTP 2xx 以外）/ `ApiNetworkError`（接続失敗）/ `ApiResponseFormatError`（形式不正）/ `ApiAbortError`（キャンセル）/ `ApiConfigError`（接続先が未設定 `reason: 'missing'`／不正 `'invalid'`。ベース URL は http/https のみで、クエリ・フラグメント・ユーザー名・パスワードを含められない）/ `ApiAuthError`（認証付きリクエストを送れない。未ログイン・送信先不正等）。
- queryFn では TanStack Query から渡される `signal` を API 関数に渡す。キャンセル（`ApiAbortError`）を通信エラーとして表示しない。

### 認証付きリクエストとユーザー固有のキャッシュ（FE-02）
- **認証付き API は `{ auth: true }` で明示する**（例: `apiClient.get('/api/me', { auth: true, signal })`）。指定したリクエストだけに `Authorization: Bearer <Firebase ID Token>` が付く。公開 API には付けない。
- `headers` で `Authorization` を直接指定しない（`auth` の有無に関わらず送信せず `ApiAuthError('forbidden-header')` になる）。
- 認証付きリクエストは、`VITE_API_BASE_URL` と同じオリジン・同じベースパス配下にのみ送られる。本番は https 必須（http は開発時の localhost / 127.0.0.1 / [::1] のみ）、URL 内のユーザー名・パスワードは拒否、リダイレクトは追従しない（`ApiNetworkError`）。違反時は送信せず `ApiAuthError('untrusted-target')`。
- **ユーザー固有のクエリは queryKey に Firebase UID を含める**（例: `['users', 'me', uid]`）。uid は `useAuth().user?.uid` から取得し、`enabled` は `status === 'signed-in'` のときだけにする。アプリ内部のユーザー ID（UUID）は Firebase UID とは別物として扱う。
- ログイン・ログアウト・ユーザー切替・同じ UID の再ログイン・他タブでの変更のたびに認証セッションが切り替わり、旧セッションの通信は中断、実行中のクエリはキャンセル、QueryClient のキャッシュ（クエリ・mutation）は全て除去される。ID トークンの更新だけでは切り替わらない。
- 旧セッションの認証付きリクエストは、完了しても `ApiAbortError` になる（成功・`ApiError` として返らない）。mutation の `onError` 等で `ApiAbortError` を通信エラーとして表示しない。キャッシュ更新は UID を含む queryKey に対して行う。
- ログアウトは開始時点で旧セッションの通信中断・キャッシュ除去を行い、完了まで `status: 'signing-out'`、Firebase のログアウトを確認できなければ `'sign-out-failed'`（再試行を促す）になる。どちらの状態でも認証付き通信は `ApiAuthError('no-session')`、保護画面は表示しない（`RequireAuth`／`GuestOnly` がログアウト状況を表示する）。
- ログイン・登録・ログアウトは同時に 1 つだけ（実行中に別の操作を始めると `AuthBusyError`）。Provider の停止・ユーザーの切替などで無効になった操作の結果は `AuthOperationCancelledError` になるため、画面ではエラー表示・画面遷移をしない（`isAuthOperationCancelled` で判定）。
- 認証セッションの所有者は `AuthProvider` の session-manager。api-client への登録は `registerAuthSessionProvider()` の戻り値（`unregister`）で行い、置き換えられた古い登録の解除は新しい登録に影響しない。別の登録に置き換えられた時点で旧 manager には同期的に通知され、旧セッションの通信・認証操作・購読はその場で無効になる。認証状態の通知は、受信時の Firebase の `currentUser` と一致する場合だけ反映する（遅れて届いた古い通知は無視）。直接呼び出さない（`features/auth` の内部で行う）。
- 認証付き GET と、認証依存関数が業務処理前に拒否することを確認した更新 API に限り、401 で同じ開始セッションのトークンを強制更新して1回再試行する。更新は `unauthorized` の明示が必要。購入 POST は対象外。再度401なら現在のセッションのみ終了する。403・429・5xx・通信障害で Mutation を再送しない。
- Firebase 認証と内部登録は別に扱う。登録状態は auth の `useMe` で共有し、保護画面の表示には取得成功が必要。画像は `FormData` を共通クライアントに渡し Content-Type はブラウザに任せる。
- 認証エラーの表示は `features/auth` の固定文言を使い、Firebase の `error.message`・エラーコード・入力値を表示・出力しない。ID トークン・パスワードを URL・ログ・例外メッセージに含めない。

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

#### 認証付き Mutation のセッション照合（FE-02-R1 / R2）
認証付き Mutation（今後の出品・取引・プロフィール更新等）は、**ユーザー操作の時点**のセッションを捕捉し、通信と副作用の前に照合する。`useAuth()` の `captureSession()` / `isCurrentSession(ref)` を使う（実装例は `features/auth/index.ts` のコメント）。`mutate` の呼び出しから `onMutate`・`mutationFn` の実行までには非同期の境界があり、その間にセッションが切り替わりうるため、`onMutate` で捕捉してはいけない。
1. `mutate` / `mutateAsync` を呼ぶ直前に `captureSession()` を実行し、戻り値（`AuthSessionRef`。UID とセッション世代のみで秘密情報を含まない）と業務入力を **variables** として渡す（例: `mutate({ session, input })`）。`null`（未ログイン・ログアウト中等）なら開始しない。
2. `onMutate` では variables の開始セッションを使い、`captureSession()` で捕捉し直さない。副作用の前と、`await` の後に照合する。
3. `mutationFn` は認証付き通信の直前に `isCurrentSession(session)` を照合し、`false` なら `ApiAbortError` を投げる。照合と `apiClient` の呼び出しの間に `await` を挟まない（通信の前に別の非同期処理をする場合は、その完了後に照合する）。
4. `onSuccess` / `onError` / `onSettled` でも variables の同じ開始セッションを照合し、`false` なら何もしない。コールバック内で `await` した場合は、その後の副作用の直前にも再確認する。
5. 失効後の通信・ロールバック・invalidate・キャッシュ更新・画面遷移・通知・通常のエラー表示を行わない。キャッシュ更新は開始セッションの `uid` を含む queryKey に対して行う。
6. `ApiAbortError` は業務エラーではない（エラー表示・ロールバックの対象にしない）。
- 同じ UID の再ログインも別のセッションとして扱う（`isCurrentSession` は UID ではなくセッションの同一性で判定する）。Provider の停止・置き換え・再作成後も旧参照は無効。
- クライアント側の中断は、サーバー側で処理が取り消されたことを保証しない（サーバーで完了している可能性がある）。

- ~~**FE01-04 認証とキャッシュのセッション境界**~~ → **FE-02 で対応済み**（上記「認証付きリクエストとユーザー固有のキャッシュ」参照。`setRequestHeadersResolver` は削除し、`auth: true` と `registerAuthSessionProvider` に置き換えた）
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
