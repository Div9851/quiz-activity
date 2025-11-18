import { useEffect, useState, useRef } from "react";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { useGameWebSocket } from "./hooks/useGameWebSocket";
import { useProgressiveText } from "./hooks/useProgressiveText";
import { GameSettingsPanel } from "./components/GameSettings";
import type {
  SerializedGameRoom,
  GameSettings,
  GameState,
  AnswerResultStatus,
} from "./types";

function App() {
  const [discordSdk, setDiscordSdk] = useState<DiscordSDK | null>(null);
  const [auth, setAuth] = useState<{
    access_token: string;
    user: { username: string; id: string; avatar: string };
  } | null>(null);
  const [gameState, setGameState] = useState<SerializedGameRoom | null>(null);

  // Discord SDK初期化
  useEffect(() => {
    const setupDiscord = async () => {
      const sdk = new DiscordSDK(import.meta.env.VITE_DISCORD_CLIENT_ID);
      await sdk.ready();

      setDiscordSdk(sdk);

      // Authenticate with Discord
      const { code } = await sdk.commands.authorize({
        client_id: import.meta.env.VITE_DISCORD_CLIENT_ID,
        response_type: "code",
        state: "",
        prompt: "none",
        scope: ["identify", "guilds"],
      });

      // Exchange code for access token via backend
      const response = await fetch("/api/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code }),
      });

      const { access_token } = await response.json();

      // Get user info
      const userResponse = await fetch("https://discord.com/api/users/@me", {
        headers: { Authorization: `Bearer ${access_token}` },
      });
      const user = await userResponse.json();

      setAuth({ access_token, user });
    };

    setupDiscord();
  }, []);

  // WebSocket接続（authとdiscordSdkが揃ってからjoin）
  const { isConnected, sendMessage } = useGameWebSocket({
    guildId: discordSdk?.guildId ?? undefined,
    channelId: discordSdk?.channelId ?? undefined,
    userId: auth?.user.id,
    username: auth?.user.username,
    avatarUrl: auth?.user.avatar
      ? `https://cdn.discordapp.com/avatars/${auth.user.id}/${auth.user.avatar}.png`
      : undefined,
    onStateUpdate: setGameState,
  });

  // 問題文の段階表示
  const { displayedText, isComplete } = useProgressiveText({
    fullText: gameState?.currentQuestion?.text || "",
    charInterval: gameState?.settings.charInterval || 100,
    isActive: gameState?.state === "READING_QUESTION",
  });

  // 状態変化を監視してSEを再生
  const prevStateRef = useRef<GameState | null>(null);

  useEffect(() => {
    if (!gameState) return;

    const currentState = gameState.state;
    const prevState = prevStateRef.current;

    // 状態が変わった場合のみSEを再生
    if (currentState !== prevState) {
      playSound(currentState, gameState.lastResult?.status);
    }

    prevStateRef.current = currentState;
  }, [gameState, gameState?.state, gameState?.lastResult?.status]);

  // 音声再生関数
  const playSound = (state: GameState, resultStatus?: AnswerResultStatus) => {
    let soundFile: string | null = null;

    switch (state) {
      case "QUESTION_INTRO":
        soundFile = "/sounds/question-intro.mp3";
        break;
      case "ANSWERING":
        soundFile = "/sounds/answering.mp3";
        break;
      case "RESULT":
        soundFile =
          resultStatus === "correct"
            ? "/sounds/result-correct.mp3"
            : "/sounds/result-wrong.mp3";
        break;
      case "FINISHED":
        soundFile = "/sounds/finished.mp3";
        break;
    }

    if (soundFile) {
      const audio = new Audio(soundFile);
      audio.play().catch((err) => console.error("Failed to play sound:", err));
    }
  };

  // 問題完全表示後の残り時間計算
  const [timeoutProgress, setTimeoutProgress] = useState(100);

  useEffect(() => {
    if (
      !isComplete ||
      gameState?.state !== "READING_QUESTION" ||
      !gameState?.currentQuestion
    ) {
      setTimeoutProgress(100);
      return;
    }

    // 完全表示された瞬間をクライアント側の基準時刻として記録
    const timeoutStartTime = Date.now();
    const questionTimeout = gameState.settings.questionTimeout;

    const updateProgress = () => {
      const now = Date.now();
      const elapsed = now - timeoutStartTime;
      const remaining = Math.max(0, questionTimeout - elapsed);
      const progress = (remaining / questionTimeout) * 100;
      setTimeoutProgress(progress);
    };

    updateProgress();
    const interval = setInterval(updateProgress, 100);
    return () => clearInterval(interval);
  }, [
    isComplete,
    gameState?.state,
    gameState?.currentQuestion,
    gameState?.settings,
  ]);

  if (!auth) {
    return (
      <div style={{ padding: "20px", paddingTop: "60px", textAlign: "center" }}>
        <h1>Loading...</h1>
      </div>
    );
  }

  if (!gameState) {
    return (
      <div style={{ padding: "20px", paddingTop: "60px", textAlign: "center" }}>
        <h1>Connecting to game...</h1>
      </div>
    );
  }

  const currentPlayer = gameState.players.find(
    (p) => p.userId === auth.user.id
  );
  const isHost = gameState.hostId === auth.user.id;

  // 早押しボタン
  const handleBuzz = (userId?: string) => {
    if (!userId) {
      console.error("userId is not set");
      return;
    }
    // 現在表示されている文字数を送信
    const buzzedAtCharCount = displayedText.length;
    sendMessage({ type: "buzz", userId, buzzedAtCharCount });
  };

  // ゲーム開始
  const handleStartGame = (userId?: string) => {
    if (!userId) {
      console.error("userId is not set");
      return;
    }
    sendMessage({ type: "start_game", userId });
  };

  // もう一度プレイ
  const handleRestartGame = () => {
    sendMessage({ type: "restart_game" });
  };

  // 設定変更
  const handleUpdateSettings = (
    newSettings: Partial<GameSettings>,
    userId?: string
  ) => {
    if (!userId) {
      console.error("userId is not set");
      return;
    }
    sendMessage({ type: "update_settings", userId, settings: newSettings });
  };

  return (
    <div
      style={{
        padding: "20px",
        paddingTop: "60px",
        maxWidth: "800px",
        margin: "0 auto",
      }}
    >
      <h1>早押しクイズ</h1>

      {/* 接続状態 */}
      <div
        style={{ marginBottom: "20px", color: isConnected ? "green" : "red" }}
      >
        {isConnected ? "✓ Connected" : "✗ Disconnected"}
      </div>

      {/* プレイヤーリスト */}
      <div
        style={{
          marginBottom: "20px",
          padding: "10px",
          border: "1px solid #ccc",
          borderRadius: "5px",
        }}
      >
        <h3>プレイヤー ({gameState.players.length})</h3>
        {gameState.players.map((player) => (
          <div
            key={player.userId}
            style={{
              padding: "5px",
              display: "flex",
              alignItems: "center",
              gap: "10px",
            }}
          >
            <img
              src={player.avatarUrl}
              alt={player.username}
              style={{ width: "30px", height: "30px", borderRadius: "50%" }}
            />
            <span>{player.username}</span>
            {player.userId === gameState.hostId && <span>👑</span>}
            {player.isDisqualified && (
              <span style={{ color: "red" }}>❌失格</span>
            )}
            <span style={{ marginLeft: "auto" }}>
              ✓{player.correctCount} ✗{player.wrongCount}
            </span>
          </div>
        ))}
      </div>

      {/* ゲーム状態: WAITING */}
      {gameState.state === "WAITING" && (
        <div>
          <h2>待機中...</h2>

          {/* ゲーム設定（ホスト専用） */}
          <GameSettingsPanel
            settings={gameState.settings}
            onUpdate={(settings) =>
              handleUpdateSettings(settings, currentPlayer?.userId)
            }
            isHost={isHost}
          />

          {isHost ? (
            <button
              onClick={() => handleStartGame(currentPlayer?.userId)}
              style={{
                padding: "10px 20px",
                fontSize: "16px",
                cursor: "pointer",
              }}
            >
              ゲーム開始
            </button>
          ) : (
            <p>ホストがゲームを開始するのを待っています...</p>
          )}
        </div>
      )}

      {/* ゲーム状態: QUESTION_INTRO */}
      {gameState.state === "QUESTION_INTRO" && (
        <div
          className="scale-in"
          style={{
            textAlign: "center",
            padding: "50px",
            fontSize: "48px",
            fontWeight: "bold",
            color: "#646cff",
          }}
        >
          問題
        </div>
      )}

      {/* ゲーム状態: READING_QUESTION */}
      {gameState.state === "READING_QUESTION" && gameState.currentQuestion && (
        <div className="fade-in">
          <h2>問題 {gameState.questionCount + 1}</h2>
          {/* 進捗バー */}
          <div style={{ marginBottom: "20px" }}>
            <div
              style={{
                width: "100%",
                height: "8px",
                backgroundColor: "#333",
                borderRadius: "4px",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${isComplete ? timeoutProgress : 100}%`,
                  height: "100%",
                  backgroundColor: "#646cff",
                  transition: "width 0.1s linear",
                }}
              />
            </div>
          </div>
          {/* 問題文 */}
          <div
            style={{
              fontSize: "20px",
              padding: "20px",
              border: "2px solid #333",
              borderRadius: "10px",
              minHeight: "100px",
              fontFamily: "monospace",
              backgroundColor: "#1a1a2e",
            }}
          >
            {displayedText}
            <span
              style={{
                display: "inline-block",
                width: "2px",
                height: "1em",
                backgroundColor: "#333",
                marginLeft: "2px",
                animation: "blink 1s infinite",
              }}
            />
          </div>
          <div style={{ marginTop: "20px" }}>
            <button
              onClick={() => handleBuzz(currentPlayer?.userId)}
              disabled={currentPlayer?.isDisqualified}
            >
              解答する
            </button>
          </div>
        </div>
      )}

      {/* ゲーム状態: ANSWERING */}
      {gameState.state === "ANSWERING" && gameState.currentQuestion && (
        <div>
          <h2>解答中...</h2>
          <div
            style={{
              fontSize: "20px",
              padding: "20px",
              border: "2px solid #333",
              borderRadius: "10px",
              minHeight: "100px",
              fontFamily: "monospace",
              backgroundColor: "#1a1a2e",
            }}
          >
            {gameState.currentQuestion.buzzedAtCharCount !== undefined
              ? gameState.currentQuestion.text.substring(
                  0,
                  gameState.currentQuestion.buzzedAtCharCount
                )
              : gameState.currentQuestion.text}
          </div>

          {/* 解答の進捗状況（全員に表示） */}
          <div
            style={{
              marginTop: "20px",
              fontSize: "clamp(20px, 4vw, 24px)",
              textAlign: "center",
              fontFamily: "monospace",
            }}
          >
            <span style={{ color: "#4ade80", fontWeight: "bold" }}>
              {gameState.characterSelection?.selectedChars.join("") || ""}
            </span>
          </div>

          {gameState.answeringPlayer === auth.user.id ? (
            // 解答プレイヤー：4択ボタンを表示
            <div style={{ marginTop: "20px" }}>
              <p style={{ fontSize: "18px", marginBottom: "10px" }}>
                文字を選択してください
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "10px",
                  maxWidth: "400px",
                  margin: "0 auto",
                }}
              >
                {gameState.characterSelection?.options.map((char, index) => (
                  <button
                    key={index}
                    onClick={() =>
                      sendMessage({
                        type: "select_character",
                        userId: auth.user.id,
                        character: char,
                      })
                    }
                    style={{
                      padding: "20px",
                      fontSize: "clamp(24px, 6vw, 32px)",
                      cursor: "pointer",
                      backgroundColor: "#646cff",
                      color: "white",
                      border: "none",
                      borderRadius: "10px",
                      transition: "transform 0.1s",
                    }}
                    onMouseEnter={(e) =>
                      (e.currentTarget.style.transform = "scale(1.05)")
                    }
                    onMouseLeave={(e) =>
                      (e.currentTarget.style.transform = "scale(1)")
                    }
                  >
                    {char}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            // 他のプレイヤー：解答者の名前のみ表示
            <div style={{ marginTop: "20px", textAlign: "center" }}>
              <p style={{ fontSize: "18px" }}>
                {
                  gameState.players.find(
                    (p) => p.userId === gameState.answeringPlayer
                  )?.username
                }
                さんが解答中...
              </p>
            </div>
          )}
        </div>
      )}

      {/* ゲーム状態: RESULT */}
      {gameState.state === "RESULT" && gameState.lastResult && (
        <div className="scale-in" style={{ padding: "30px" }}>
          <h2
            style={{
              fontSize: "48px",
              color:
                gameState.lastResult.status === "correct"
                  ? "#4ade80"
                  : "#f87171",
              textShadow: "0 2px 10px rgba(0,0,0,0.3)",
              textAlign: "center",
            }}
          >
            {gameState.lastResult.status === "correct" && "⭕ 正解"}
            {gameState.lastResult.status === "incorrect" && "❌ 不正解"}
            {gameState.lastResult.status === "answer_timeout" && "時間切れ"}
            {gameState.lastResult.status === "question_timeout" && "時間切れ"}
          </h2>

          {/* 問題文を表示 */}
          {gameState.currentQuestion && (
            <div
              style={{
                fontSize: "20px",
                padding: "20px",
                border: "2px solid #333",
                borderRadius: "10px",
                minHeight: "100px",
                fontFamily: "monospace",
                backgroundColor: "#1a1a2e",
                marginBottom: "20px",
                textAlign: "left",
              }}
            >
              {gameState.currentQuestion.text}
            </div>
          )}

          {/* 答えを読み付きで表示 */}
          <p
            style={{
              fontSize: "28px",
              fontWeight: "bold",
              textAlign: "center",
            }}
          >
            正解: {gameState.lastResult.answer}
            {gameState.currentQuestion?.answerReading &&
              `（${gameState.currentQuestion.answerReading}）`}
          </p>
        </div>
      )}

      {/* ゲーム状態: FINISHED */}
      {gameState.state === "FINISHED" && (
        <div
          className="fade-in"
          style={{ textAlign: "center", padding: "30px" }}
        >
          <h2 style={{ fontSize: "48px", marginBottom: "20px" }}>ゲーム終了</h2>
          {gameState.winners.length > 0 ? (
            <div>
              <h3>優勝{gameState.winners.length > 1 && "（同点）"}</h3>
              {gameState.winners.map((winner) => (
                <div
                  key={winner.userId}
                  style={{ fontSize: "24px", padding: "10px" }}
                >
                  🎉 {winner.username} - ✓{winner.correctCount} ✗
                  {winner.wrongCount}
                </div>
              ))}
            </div>
          ) : (
            <p>勝者なし</p>
          )}
          <button
            onClick={handleRestartGame}
            style={{
              marginTop: "20px",
              padding: "10px 20px",
              fontSize: "18px",
            }}
          >
            もう一度プレイ
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
