// 早押しクイズ - メインエントリーポイント

import { Hono } from "hono";
import { cors } from "hono/cors";
import { GameRoom } from "./game-room";
import type { Env } from "./types";
import { syncSheetsToD1, syncSheetsToD1Auto } from "./sync-sheets";

type DiscordTokenResponse = {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  scope: string;
};

const app = new Hono<{ Bindings: Env }>();

// ========================================
// WebSocket接続エンドポイント（CORSより前に定義）
// ========================================

app.get("/game/:guildId/:channelId", async (c) => {
  const guildId = c.req.param("guildId");
  const channelId = c.req.param("channelId");

  // roomId を作成
  const roomId = `${guildId}:${channelId}`;

  // Durable Object IDを取得
  const id = c.env.GAME_ROOM.idFromName(roomId);
  const stub = c.env.GAME_ROOM.get(id);

  // WebSocketアップグレードリクエストを作成
  const url = new URL(c.req.url);
  url.searchParams.set("roomId", roomId);

  const upgradeRequest = new Request(url.toString(), {
    headers: c.req.raw.headers,
  });

  // Durable Objectにリクエストを転送
  return stub.fetch(upgradeRequest);
});

// ========================================
// CORS設定（WebSocket以外のエンドポイント用）
// ========================================

app.use(
  "/*",
  cors({
    origin: "*", // 本番環境では適切なドメインを設定
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  })
);

// ========================================
// ヘルスチェック
// ========================================

app.get("/", (c) => {
  return c.json({
    message: "Quiz Activity Backend API",
    version: "1.0.0",
    status: "ok",
  });
});

// ========================================
// Discord OAuth2トークン交換
// ========================================

app.post("/api/token", async (c) => {
  try {
    const { code } = await c.req.json();

    if (!code) {
      return c.json({ error: "Code is required" }, 400);
    }

    const clientId = c.env.DISCORD_CLIENT_ID;
    const clientSecret = c.env.DISCORD_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      return c.json({ error: "Discord credentials not configured" }, 500);
    }

    const params = new URLSearchParams();
    params.append("client_id", clientId);
    params.append("client_secret", clientSecret);
    params.append("grant_type", "authorization_code");
    params.append("code", code);

    const response = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params,
    });

    const data = (await response.json()) as DiscordTokenResponse;

    if (!response.ok) {
      return c.json({ error: "Failed to exchange token", details: data }, 400);
    }

    return c.json({
      access_token: data.access_token,
      token_type: data.token_type,
      expires_in: data.expires_in,
      refresh_token: data.refresh_token,
      scope: data.scope,
    });
  } catch (error) {
    console.error("Token exchange error:", error);
    return c.json({ error: "Internal server error" }, 500);
  }
});

// ========================================
// 問題取得（デバッグ用）
// ========================================

app.get("/api/questions", async (c) => {
  try {
    const result = await c.env.DB.prepare(
      "SELECT id, question_text, answer FROM questions LIMIT 10"
    ).all();

    return c.json({
      success: true,
      questions: result.results,
    });
  } catch (error) {
    console.error("Failed to fetch questions:", error);
    return c.json({ error: "Failed to fetch questions" }, 500);
  }
});

// ========================================
// 問題セット一覧取得
// ========================================

app.get("/api/question-sets", async (c) => {
  try {
    const result = await c.env.DB.prepare(
      "SELECT id, name FROM question_sets ORDER BY id"
    ).all();

    return c.json({
      success: true,
      questionSets: result.results,
    });
  } catch (error) {
    console.error("Failed to fetch question sets:", error);
    return c.json({ error: "Failed to fetch question sets" }, 500);
  }
});

// ========================================
// Google Sheets同期（管理者用）
// ========================================

app.post("/api/admin/sync-sheets", async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const { sheetNames } = body;

    // sheetNamesが指定されていない場合は自動差分検出モードを使用
    if (!sheetNames) {
      console.log("Using auto-differential sync mode");
      const result = await syncSheetsToD1Auto(c.env);
      return c.json(result);
    }

    // sheetNamesが指定されている場合はバリデーション
    if (!Array.isArray(sheetNames) || sheetNames.length === 0) {
      return c.json(
        {
          success: false,
          message: "Invalid request",
          error: "sheetNames must be a non-empty array if provided",
        },
        400
      );
    }

    // すべての要素が文字列であることを確認
    if (!sheetNames.every((name) => typeof name === "string")) {
      return c.json(
        {
          success: false,
          message: "Invalid request",
          error: "All elements in sheetNames must be strings",
        },
        400
      );
    }

    // 指定されたシートのみを同期
    console.log(`Using manual sync mode with sheets: ${sheetNames.join(", ")}`);
    const result = await syncSheetsToD1(c.env, sheetNames);
    return c.json(result);
  } catch (error) {
    console.error("Sync error:", error);
    return c.json(
      {
        success: false,
        message: "Sync failed",
        error: error instanceof Error ? error.message : String(error),
      },
      500
    );
  }
});

// ========================================
// エクスポート
// ========================================

export default app;
export { GameRoom };
