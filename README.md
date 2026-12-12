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
│   ├── auth/               # 認証（Firebase Authentication・認証ガード・セッション管理）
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
| `/products/new` | 商品出品（ログイン必須） |
| `/login` / `/register` | ログイン / ユーザー登録 |
| `/mypage` | マイページ（ログイン必須） |
| `/transactions/:transactionId` | 取引画面（ログイン必須） |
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

## 認証（Firebase Authentication）

メールアドレス・パスワードによるログイン・ユーザー登録・ログアウトを Firebase Authentication で行います（`src/features/auth/`）。

- ユーザー登録で行うのは **Firebase アカウントの作成まで**です。バックエンドのアプリユーザー登録（`POST /api/users`）・`GET /api/me`・`PATCH /api/me` は、API 契約（ARCH-01）の確定後に接続します。
- ログイン必須の画面（出品・マイページ・取引）は、ログイン状態の確認が終わるまで待ち、未ログインならログイン画面へ移動します。ログイン後は元の画面に戻ります（戻り先はアプリ内のパスに限定）。
- ログイン状態はブラウザに保存され（Firebase の既定）、タブを閉じても維持されます。ほかのタブとも同期します。
- ログアウト中は「ログアウトしています…」と表示し、ログイン必須の画面を表示しません。ログアウトに失敗した場合は、安全のためログイン必須の機能を停止したまま再試行を促します。
- ログイン失敗時は、アカウントの有無やパスワード違い・無効化等の理由を区別しない同じ文言を表示します。登録時に既存のアドレスだった場合も、存在を断定しない文言でログインを案内します（画面の文言だけではアカウントの列挙を防げないため、Firebase の「メールアドレス列挙保護」も有効にします）。
- 認証付き API は `{ auth: true }` を指定したリクエストだけが `Authorization: Bearer <ID Token>` を送ります。認証付きの更新処理（Mutation）は、ユーザー操作の時点のセッションを捕捉して variables で渡し、通信・副作用の直前に照合します。詳しい規約は [CLAUDE.md](./CLAUDE.md)「認証付きリクエストとユーザー固有のキャッシュ」「認証付き Mutation のセッション照合」を参照してください。

### 環境変数（フロントエンド）

Firebase Console の「プロジェクトの設定 > マイアプリ（ウェブアプリ）」の `firebaseConfig` から取得し、`.env.local`（ローカル）と Vercel の環境変数に設定します。

| 変数 | firebaseConfig のキー | 備考 |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | `apiKey` | 公開される識別子（秘密情報ではない）。不正利用を防ぐため GCP 側で利用制限をかける |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` | 通常は `<プロジェクトID>.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` | バックエンドが ID Token を検証するときのプロジェクト ID と一致させる |
| `VITE_FIREBASE_APP_ID` | `appId` | |

- 4 つのうち 1 つでも未設定の場合、認証機能は無効になります（ログイン画面に「現在ログイン機能を利用できません」と表示）。公開画面はそのまま動作します。
- これらは `VITE_*` としてビルド成果物に埋め込まれ、誰でも読めます。公開を前提とした値ですが、実際の値はリポジトリにコミットしません。

**公開クライアント設定と秘密情報の区別**

| 区分 | 例 | 置き場所 |
| --- | --- | --- |
| 公開クライアント設定 | 上記 `VITE_FIREBASE_*` | フロントエンド（Vercel の環境変数・`.env.local`） |
| サーバー側の秘密情報 | サービスアカウントキー、Admin SDK の認証情報 | **フロントエンドには絶対に置かない。** バックエンドは Cloud Run のサービスアカウント（ADC）で Firebase Admin SDK を使う想定（鍵ファイルを作らない） |

### 既知の依存関係のリスク（firebase 12.19.0）

`npm audit` は、`firebase` パッケージが依存する Firestore 用の `@grpc/grpc-js` を原因として、High 4 パッケージ（原因となるアドバイザリは High 1 件・Low 1 件: GHSA-m9gg-hp2v-232j、GHSA-f596-whhp-79r4）を報告します。

- このアプリが使うのは `firebase/app` と `firebase/auth` のみで、Firestore・SSR・gRPC サーバーは使用せず、本番ビルドにも含まれません（`auth-ui.verify.mjs` で確認）。
- Node.js 22（CI）と firebase 12.19.0 を維持します（13.x は Node 24.12 以上が必要）。`npm audit fix --force`、`@grpc/grpc-js` の強制 override、Firebase のメジャーバージョン変更は行いません。
- Firebase SDK の更新時、または Firestore・SSR 等の利用範囲を広げるときに再評価します。

### Firebase Console・GCP で必要な設定（インフラ管理側で確認・実施）

このリポジトリの作業では Firebase・GCP・Vercel の設定は変更していません。実際の設定値と API キーの制限方法はインフラ管理側で決定します。

1. Firebase プロジェクトを用意する（Cloud Run と同じ GCP プロジェクトに紐付けると、バックエンドが鍵ファイルなしで ID Token を検証できる）
2. ウェブアプリを登録し、`firebaseConfig` の 4 つの値を取得する
3. Authentication > Sign-in method で「メール / パスワード」を有効にする（「メールリンク」は不要）
4. Authentication > 設定 で「メールアドレス列挙保護」が有効か確認する（ログイン失敗時にアカウントの有無が分からないようにするため）
5. Authentication > 設定 > 承認済みドメインに、`localhost` と Vercel の本番ドメインがあるか確認する
6. 必要に応じて、パスワードポリシー（最低文字数等）を設定する（フロントエンドは 6 文字以上を確認）
7. GCP の「API とサービス > 認証情報」で、ブラウザ用 API キーの利用制限（HTTP リファラー、使用できる API）を検討する
8. Vercel の Production / Preview / Development の環境変数に `VITE_FIREBASE_*` を設定する
9. バックエンド側: Firebase Admin SDK による ID Token の検証、`CORS_ORIGINS` への Vercel のドメインの追加、CORS で `Authorization` ヘッダーを許可（バックエンドのタスクで対応）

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
node scripts/verify/auth-session.verify.mjs # 認証付きリクエスト・セッション切替・認証操作の競合・ログアウト失敗・Mutation のセッション照合・認証エラー文言
node scripts/verify/auth-ui.verify.mjs      # ログイン・登録・ログアウト・認証ガード・本番ビルドの内容（本番ビルド + headless Chrome）
```

認証の検証では実際の Firebase に接続しません（認証基盤をフェイクに差し替えるか、外部への通信を遮断して実行します）。検証用のビルド・サーバーは `.env.local` やシェルの `VITE_*` を読み込まず、スクリプトが指定した値だけで動作します（`scripts/verify/env.mjs`）。実際の Firebase での認証状態の通知順序・複数タブの同期は、この検証の対象外です。

`health-ui.verify.mjs`・`auth-ui.verify.mjs` はローカルの Google Chrome を使います。macOS 以外や別の場所にある場合は `CHROME_PATH` で実行ファイルを指定してください。

## デプロイ

Vercel に GitHub リポジトリをインポートし（Root Directory はリポジトリのルート）、
環境変数 `VITE_API_BASE_URL` に Cloud Run の URL を、認証を有効にする場合は `VITE_FIREBASE_*`（上記「認証」参照）を設定します。
