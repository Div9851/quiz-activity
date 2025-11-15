# Quiz Activity - Discord Activity

Discord Activity として動作するクイズアプリケーション。TypeScript + React + Cloudflare で構築されています。

## 📋 プロジェクト構成

```
quiz-activity/
├── client/          # React フロントエンド (Vite)
├── backend/         # Cloudflare Workers バックエンド (Hono)
├── package.json     # ルートパッケージ設定
└── pnpm-workspace.yaml
```

## 🛠️ 技術スタック

### クライアント
- **React 18** - UI ライブラリ
- **TypeScript** - 型安全な開発
- **Vite** - 高速ビルドツール
- **Discord Embedded App SDK** - Discord Activity 統合

### バックエンド
- **Cloudflare Workers** - サーバーレス実行環境
- **Hono** - 軽量 Web フレームワーク
- **TypeScript** - 型安全な開発

## 📦 セットアップ手順

### 1. 依存関係のインストール

```bash
# pnpm がインストールされていない場合
npm install -g pnpm

# プロジェクトの依存関係をインストール
pnpm install
```

### 2. Discord Application の設定

1. [Discord Developer Portal](https://discord.com/developers/applications) にアクセス
2. "New Application" をクリックして新しいアプリケーションを作成
3. アプリケーション設定から以下の情報を取得：
   - **Client ID**
   - **Client Secret**
   - **Public Key**

4. "Activities" タブで Embedded App SDK を有効化
5. OAuth2 設定:
   - Redirect URLs を追加:
     - 開発: `http://localhost:5173`
     - 本番: あなたの Cloudflare Pages URL
   - Scopes: `identify`, `guilds` を選択

### 3. 環境変数の設定

#### クライアント

```bash
cd client
cp .env.example .env
```

`.env` ファイルを編集：
```env
VITE_DISCORD_CLIENT_ID=your_actual_client_id
```

#### バックエンド

```bash
cd backend
cp .dev.vars.example .dev.vars
```

`.dev.vars` ファイルを編集：
```env
DISCORD_CLIENT_ID=your_actual_client_id
DISCORD_CLIENT_SECRET=your_actual_client_secret
DISCORD_PUBLIC_KEY=your_actual_public_key
```

### 4. 開発サーバーの起動

#### 両方同時に起動
```bash
pnpm dev
```

#### 個別に起動
```bash
# クライアント (http://localhost:5173)
pnpm dev:client

# バックエンド (http://localhost:8787)
pnpm dev:backend
```

## 🚀 デプロイ

### Cloudflare Workers (バックエンド)

1. Cloudflare アカウントにログイン：
```bash
cd backend
pnpm wrangler login
```

2. 環境変数を設定：
```bash
pnpm wrangler secret put DISCORD_CLIENT_ID
pnpm wrangler secret put DISCORD_CLIENT_SECRET
pnpm wrangler secret put DISCORD_PUBLIC_KEY
```

3. デプロイ：
```bash
pnpm deploy:backend
```

### Cloudflare Pages (クライアント)

#### 方法 1: Wrangler CLI

```bash
cd client
pnpm build
pnpm deploy:client
```

#### 方法 2: Cloudflare Dashboard

1. [Cloudflare Dashboard](https://dash.cloudflare.com/) にアクセス
2. "Pages" → "Create a project" → "Connect to Git"
3. リポジトリを選択
4. ビルド設定：
   - **Build command**: `cd client && pnpm install && pnpm build`
   - **Build output directory**: `client/dist`
   - **Root directory**: `/`
5. 環境変数を設定：
   - `VITE_DISCORD_CLIENT_ID`: Discord Client ID

### デプロイ後の設定

1. Discord Developer Portal に戻る
2. OAuth2 Redirect URLs にデプロイされた URL を追加
3. バックエンドの URL をクライアントの API プロキシ設定に追加（必要に応じて）

## 📝 スクリプト

| コマンド | 説明 |
|---------|------|
| `pnpm install` | すべての依存関係をインストール |
| `pnpm dev` | クライアントとバックエンドを同時に起動 |
| `pnpm dev:client` | クライアントのみ起動 |
| `pnpm dev:backend` | バックエンドのみ起動 |
| `pnpm build` | 両方をビルド |
| `pnpm build:client` | クライアントをビルド |
| `pnpm build:backend` | バックエンドをビルド |
| `pnpm deploy:client` | クライアントをデプロイ |
| `pnpm deploy:backend` | バックエンドをデプロイ |
| `pnpm lint` | すべてのコードを lint |
| `pnpm type-check` | 型チェックを実行 |

## 🔧 トラブルシューティング

### Discord SDK が初期化できない
- `VITE_DISCORD_CLIENT_ID` が正しく設定されているか確認
- Discord Developer Portal でアプリケーションが正しく設定されているか確認

### CORS エラー
- バックエンドの CORS 設定を確認
- クライアントとバックエンドの URL が正しいか確認

### 認証エラー
- Discord OAuth2 の Redirect URL が正しく設定されているか確認
- Client Secret が正しいか確認

## 📚 参考リンク

- [Discord Embedded App SDK](https://discord.com/developers/docs/activities/overview)
- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- [Cloudflare Pages](https://developers.cloudflare.com/pages/)
- [Vite](https://vitejs.dev/)
- [Hono](https://hono.dev/)

## 📄 ライセンス

MIT
