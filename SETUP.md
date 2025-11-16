# 早押しクイズ - セットアップ手順

## 📋 前提条件

- Node.js 18 以上
- pnpm
- Cloudflare Wrangler CLI
- Discord Developer Portal でのアプリケーション作成

## 🚀 セットアップ手順

### 1. 依存関係のインストール

```bash
# ルートディレクトリで
pnpm install
```

### 2. D1 データベースのセットアップ

```bash
cd backend

# データベースを作成
pnpm wrangler d1 create quiz-activity-db
# → database_id をコピーして wrangler.toml の YOUR_DATABASE_ID に貼り付け

# スキーマを適用
pnpm wrangler d1 execute quiz-activity-db --file=schema.sql --local

# サンプルデータを投入
pnpm wrangler d1 execute quiz-activity-db --file=seed.sql --local
```

### 3. 環境変数の設定

#### バックエンド（`backend/.dev.vars`）

```bash
DISCORD_CLIENT_ID=your_discord_client_id
DISCORD_CLIENT_SECRET=your_discord_client_secret
DISCORD_PUBLIC_KEY=your_discord_public_key
```

#### クライアント（`client/.env`）

```bash
VITE_BACKEND_URL=ws://localhost:8787
VITE_DISCORD_CLIENT_ID=your_discord_client_id
```

### 4. 起動

#### ターミナル 1: バックエンド

```bash
cd backend
pnpm dev
# → http://localhost:8787 で起動
```

#### ターミナル 2: クライアント

```bash
cd client
pnpm dev
# → http://localhost:5173 で起動
```

## 🎮 動作確認

1. ブラウザで `http://localhost:5173` を開く
2. Discord SDK の認証が完了するまで待つ
3. WebSocket 接続が確立される（"✓ Connected" 表示）
4. プレイヤーリストに自分が表示される
5. ホストとして「ゲーム開始」ボタンをクリック
6. 問題が表示され、ゲームが進行する

## 🐛 トラブルシューティング

### WebSocket 接続ができない

- バックエンドが起動しているか確認
- `client/.env` の `VITE_BACKEND_URL` が正しいか確認
- ブラウザの開発者ツールでエラーを確認

### データベースエラー

```bash
# データベースをリセット
cd backend
pnpm wrangler d1 execute quiz-activity-db --file=schema.sql --local
pnpm wrangler d1 execute quiz-activity-db --file=seed.sql --local
```

### Discord 認証エラー

- Discord Developer Portal でリダイレクト URL を確認
- 環境変数の `DISCORD_CLIENT_ID` が正しいか確認

## 📦 本番デプロイ

### バックエンド

```bash
cd backend

# 本番用D1データベースを作成
pnpm wrangler d1 create quiz-activity-db-prod
# → database_id を wrangler.toml の production セクションに設定

# スキーマとデータを適用
pnpm wrangler d1 execute quiz-activity-db-prod --env=production --file=schema.sql
pnpm wrangler d1 execute quiz-activity-db-prod --env=production --file=seed.sql

# デプロイ
pnpm deploy
```

### クライアント

```bash
cd client

# 環境変数を本番用に設定
# VITE_BACKEND_URL=wss://your-worker.your-subdomain.workers.dev

# ビルド
pnpm build

# Cloudflare Pages にデプロイ
# または他のホスティングサービスにデプロイ
```

## 🎯 実装状況

### ✅ 完了

- D1 データベース（スキーマ、サンプルデータ）
- 型定義（バックエンド・クライアント）
- Durable Object（完全なゲームロジック）
- WebSocket 接続管理
- 基本 UI（全ゲーム状態対応）

### 🔜 今後の拡張

- 問題文の段階表示（1 文字ずつ）
- アニメーション・演出の強化
- 効果音
- スコアボードの詳細表示
- 設定変更 UI（ホスト専用）

## 📚 参考資料

- [仕様書](./docs/SPECIFICATION.md)
- [Discord Embedded App SDK](https://discord.com/developers/docs/activities/overview)
- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- [Cloudflare D1](https://developers.cloudflare.com/d1/)
