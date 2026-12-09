# 次世代フリマアプリ（UTTC Hackathon 2026 / AIコース）

> ## 🙇 レビュアーの皆さまへ
>
> ご確認いただきありがとうございます。そして、申し訳ありません。
> 中間提出の時点では、アプリ本体の機能（ユーザー登録・出品・購入・機械学習）はまだ完成していません。
>
> ただし、**要件で指定された技術スタックとデプロイ構成はすべて整えています。**
> 公開URLを開くと、フロントエンド（Vercel）からバックエンド（Cloud Run）・DB（Cloud SQL）・Gemini API へ
> 実際に通信できているかを確認できる「疎通チェック」ページが表示されます。
>
> 必須機能は **Demo Day（12/12）までに必ず完成させて** 発表します。よろしくお願いいたします。

## 公開URL

| 対象 | URL |
| --- | --- |
| フロントエンド（Vercel） | https://uttc-hackathon-jet.vercel.app |
| バックエンド（Cloud Run） | https://furima-api-qzr7rlwwba-an.a.run.app （`/health`, `/health/db`, `/health/gemini`, `/docs`） |

## 技術スタック（要件との対応）

| レイヤー | 要件 | 採用技術 | デプロイ先 |
| --- | --- | --- | --- |
| フロントエンド | React | React 19 + TypeScript + Vite | **Vercel** |
| バックエンド | Python | Python 3.12 + FastAPI + SQLAlchemy | **Cloud Run** |
| データベース | Cloud SQL | PostgreSQL 16 | **Cloud SQL** |
| AI API | Google Gemini API | Gemini（`google-genai`, Vertex AI 経由） | Vertex AI |
| 機械学習 | 教師あり / 教師なし | scikit-learn 等（[ml/README.md](ml/README.md)） | Cloud Run で推論 |
| CI | — | GitHub Actions（lint / test / build） | — |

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

```
.
├── frontend/          # React + Vite（Vercel にデプロイ）
├── backend/           # FastAPI（Dockerfile で Cloud Run にデプロイ）
│   ├── app/main.py
│   ├── app/config.py  # 環境変数による設定
│   ├── app/db.py      # Cloud SQL 接続
│   └── app/routers/health.py  # 疎通確認 API
├── ml/                # 機械学習（準備中）
├── infra/             # GCP 構築・デプロイスクリプト
├── docker-compose.yml # ローカル用 PostgreSQL
└── .github/workflows/ci.yml
```

## ローカル開発

```bash
# DB
docker compose up -d

# バックエンド
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8080

# フロントエンド（別ターミナル）
cd frontend
npm install
cp .env.example .env.local
npm run dev   # http://localhost:5173
```

## デプロイ

```bash
# 1. GCP（初回のみ）: 環境固有の値は infra/env.local.sh に書く（.gitignore 済み）
echo 'export PROJECT_ID="<your-gcp-project-id>"' > infra/env.local.sh
gcloud auth login
bash infra/setup_gcp.sh
bash infra/deploy_backend.sh   # 表示された Cloud Run URL を控える

# 2. Vercel: GitHub リポジトリをインポートし Root Directory を frontend に設定
#    環境変数 VITE_API_BASE_URL = <Cloud Run の URL>
```
