# 次世代フリマアプリ — フロントエンド（UTTC Hackathon 2026 / AIコース）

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

- バックエンドのリポジトリ: https://github.com/kai1277/uttc-hackathon-backend

## 公開URL

| 対象 | URL |
| --- | --- |
| フロントエンド（Vercel） | https://uttc-hackathon-jet.vercel.app |
| バックエンド（Cloud Run） | https://furima-api-qzr7rlwwba-an.a.run.app （`/health`, `/health/db`, `/health/gemini`, `/docs`） |

## 技術スタック（要件との対応）

| レイヤー | 要件 | 採用技術 | デプロイ先 | リポジトリ |
| --- | --- | --- | --- | --- |
| フロントエンド | React | React 19 + TypeScript + Vite | **Vercel** | このリポジトリ |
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

## ローカル開発

```bash
npm install
cp .env.example .env.local   # VITE_API_BASE_URL にバックエンドの URL を設定
npm run dev                  # http://localhost:5173
```

バックエンドの起動方法は uttc-hackathon-backend の README を参照してください。

## デプロイ

Vercel に GitHub リポジトリをインポートし（Root Directory はリポジトリのルート）、
環境変数 `VITE_API_BASE_URL` に Cloud Run の URL を設定します。
