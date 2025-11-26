# 早押しクイズ - Web 版

通常の Web アプリケーションとして動作する早押しクイズです。

## 特徴

- Discord Activity 版と同じバックエンドを共有
- Discord 版とクロスプレイ可能
- 認証不要（ユーザー名固定）

## 接続情報（固定）

現在、以下の情報で固定されています。必要に応じて `src/App.tsx` で変更できます：

```typescript
const FIXED_GUILD_ID = "787568710776258640";
const FIXED_CHANNEL_ID = "1119660977982537831";
const FIXED_USER_ID = "guest";
const FIXED_USERNAME = "guest";
```

## セットアップ

1. 環境変数ファイルを作成：

```bash
cd web-client
cp .env.example .env
```

2. `.env` ファイルを編集してバックエンド URL を設定：

```bash
VITE_BACKEND_URL=http://localhost:8787
```

**注意**: HTTP/HTTPS で指定してください。WebSocket プロトコル (ws/wss) は自動的に変換されます。

## 開発サーバーの起動

```bash
cd web-client
pnpm dev
```

サーバーは http://localhost:5174 で起動します。

**注意**: `VITE_BACKEND_URL` 環境変数が設定されていない場合、アプリケーションはエラーを表示します。

## Discord 版とのクロスプレイ

Discord 版のユーザーと一緒にプレイするには：

1. Discord 版のユーザーに、接続先の guildId と channelId を確認してもらう
2. Web 版の `src/App.tsx` で `FIXED_GUILD_ID` と `FIXED_CHANNEL_ID` を変更
3. Web 版を再起動

例：

```typescript
const FIXED_GUILD_ID = "123456789"; // Discord の guildId
const FIXED_CHANNEL_ID = "987654321"; // Discord の channelId
```

## ビルド

```bash
pnpm build
```

ビルド成果物は `dist/` ディレクトリに出力されます。

## Cloudflare Pages へのデプロイ

### 初回デプロイ

1. 依存関係をインストール：

```bash
cd web-client
pnpm install
```

2. ビルドを実行：

```bash
pnpm build
```

3. デプロイを実行：

```bash
pnpm deploy
```

初回デプロイ時、プロジェクト名を入力するよう求められます（例: `quiz-activity-web`）。

### 環境変数の設定

デプロイ後、Cloudflare Dashboard で環境変数を設定：

1. Cloudflare Dashboard → Pages → プロジェクトを選択
2. Settings → Environment variables
3. 以下の環境変数を追加：

```
VITE_BACKEND_URL=https://your-backend.workers.dev
```

または、コマンドラインで設定：

```bash
wrangler pages secret put VITE_BACKEND_URL
# プロンプトでバックエンドURLを入力
```

### 更新デプロイ

```bash
cd web-client
pnpm build
pnpm deploy
```

### 注意事項

- 環境変数を変更した場合は、再デプロイが必要です
- `_headers` ファイルでセキュリティヘッダーを設定しています
- `_redirects` ファイルで SPA のルーティングに対応しています
