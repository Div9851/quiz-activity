// ゲーム設定コンポーネント（ホスト専用）

import { useState } from "react";
import type { GameSettings } from "../types";

type GameSettingsProps = {
  settings: GameSettings;
  onUpdate: (settings: Partial<GameSettings>) => void;
  isHost: boolean;
};

export function GameSettingsPanel({
  settings,
  onUpdate,
  isHost,
}: GameSettingsProps) {
  const [showSettings, setShowSettings] = useState(false);

  if (!isHost) {
    return null;
  }

  return (
    <div
      style={{
        marginBottom: "20px",
        padding: "15px",
        border: "2px solid #646cff",
        borderRadius: "8px",
        backgroundColor: "#1a1a2e",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <h3 style={{ margin: 0 }}>⚙️ ゲーム設定（ホスト専用）</h3>
        <button
          onClick={() => setShowSettings(!showSettings)}
          style={{
            padding: "5px 15px",
            fontSize: "14px",
            cursor: "pointer",
          }}
        >
          {showSettings ? "閉じる" : "設定を変更"}
        </button>
      </div>

      {showSettings && (
        <div style={{ marginTop: "15px" }}>
          {/* 勝利に必要な正答数 */}
          <div style={{ marginBottom: "15px" }}>
            <label
              style={{
                display: "block",
                marginBottom: "5px",
                fontSize: "14px",
              }}
            >
              勝利に必要な正答数:
            </label>
            <input
              type="number"
              min="1"
              max="20"
              value={settings.winScore}
              onChange={(e) =>
                onUpdate({ winScore: parseInt(e.target.value) || 1 })
              }
              style={{
                padding: "8px",
                fontSize: "16px",
                width: "100px",
                borderRadius: "4px",
                border: "1px solid #646cff",
                backgroundColor: "#242424",
                color: "white",
              }}
            />
            <span style={{ marginLeft: "10px", fontSize: "14px" }}>問正解</span>
          </div>

          {/* 失格となる誤答数 */}
          <div style={{ marginBottom: "15px" }}>
            <label
              style={{
                display: "block",
                marginBottom: "5px",
                fontSize: "14px",
              }}
            >
              失格となる誤答数:
            </label>
            <input
              type="number"
              min="1"
              max="10"
              value={settings.maxWrongAnswers}
              onChange={(e) =>
                onUpdate({ maxWrongAnswers: parseInt(e.target.value) || 1 })
              }
              style={{
                padding: "8px",
                fontSize: "16px",
                width: "100px",
                borderRadius: "4px",
                border: "1px solid #646cff",
                backgroundColor: "#242424",
                color: "white",
              }}
            />
            <span style={{ marginLeft: "10px", fontSize: "14px" }}>
              問不正解
            </span>
          </div>

          {/* 問題数の上限 */}
          <div style={{ marginBottom: "15px" }}>
            <label
              style={{
                display: "block",
                marginBottom: "5px",
                fontSize: "14px",
              }}
            >
              問題数の上限:
            </label>
            <input
              type="number"
              min="1"
              max="50"
              value={settings.maxQuestions}
              onChange={(e) =>
                onUpdate({ maxQuestions: parseInt(e.target.value) || 1 })
              }
              style={{
                padding: "8px",
                fontSize: "16px",
                width: "100px",
                borderRadius: "4px",
                border: "1px solid #646cff",
                backgroundColor: "#242424",
                color: "white",
              }}
            />
            <span style={{ marginLeft: "10px", fontSize: "14px" }}>問</span>
          </div>

          {/* 問題文表示速度 */}
          <div style={{ marginBottom: "15px" }}>
            <label
              style={{
                display: "block",
                marginBottom: "5px",
                fontSize: "14px",
              }}
            >
              問題文表示速度:
            </label>
            <select
              value={settings.charInterval}
              onChange={(e) =>
                onUpdate({ charInterval: parseInt(e.target.value) })
              }
              style={{
                padding: "8px",
                fontSize: "16px",
                borderRadius: "4px",
                border: "1px solid #646cff",
                backgroundColor: "#242424",
                color: "white",
                cursor: "pointer",
              }}
            >
              <option value={50}>超高速（50ms）</option>
              <option value={75}>高速（75ms）</option>
              <option value={100}>標準（100ms）</option>
              <option value={150}>ゆっくり（150ms）</option>
              <option value={200}>超ゆっくり（200ms）</option>
            </select>
          </div>

          {/* 解答制限時間 */}
          <div style={{ marginBottom: "15px" }}>
            <label
              style={{
                display: "block",
                marginBottom: "5px",
                fontSize: "14px",
              }}
            >
              解答制限時間:
            </label>
            <select
              value={settings.answerTimeout}
              onChange={(e) =>
                onUpdate({ answerTimeout: parseInt(e.target.value) })
              }
              style={{
                padding: "8px",
                fontSize: "16px",
                borderRadius: "4px",
                border: "1px solid #646cff",
                backgroundColor: "#242424",
                color: "white",
                cursor: "pointer",
              }}
            >
              <option value={3000}>3秒</option>
              <option value={5000}>5秒（標準）</option>
              <option value={7000}>7秒</option>
              <option value={10000}>10秒</option>
            </select>
          </div>

          <div
            style={{
              marginTop: "15px",
              padding: "10px",
              backgroundColor: "#2a2a3e",
              borderRadius: "4px",
              fontSize: "12px",
              color: "#aaa",
            }}
          >
            設定はゲーム開始前にのみ変更できます
          </div>
        </div>
      )}
    </div>
  );
}
