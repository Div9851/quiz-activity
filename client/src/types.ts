// 早押しクイズ - 型定義
// このファイルはバックエンドとクライアントで共有される

// ========================================
// ゲーム状態
// ========================================

export type GameState =
  | "WAITING" // プレイヤー待機中（設定もこの状態で行う）
  | "QUESTION_INTRO" // 「問題」演出
  | "READING_QUESTION" // 問題文読み上げ中
  | "ANSWERING" // 誰かが解答中
  | "RESULT" // 正解/不正解表示中
  | "FINISHED"; // ゲーム終了

// ========================================
// プレイヤー
// ========================================

export type Player = {
  userId: string; // Discord ユーザーID
  username: string; // Discord ユーザー名
  avatarUrl: string; // Discord アバターURL
  correctCount: number; // 正答数
  wrongCount: number; // 誤答数
  isDisqualified: boolean; // 失格フラグ
};

// ========================================
// ゲーム設定
// ========================================

export type GameSettings = {
  winScore: number; // 勝利に必要な正答数（デフォルト: 3）
  maxWrongAnswers: number; // 失格となる誤答数（デフォルト: 3）
  maxQuestions: number; // 問題数の上限（デフォルト: 10）
  questionIntroDuration: number; // 「問題」の表示時間（ミリ秒、デフォルト: 1500）
  charInterval: number; // 1文字の表示間隔（ミリ秒、デフォルト: 100）
  questionTimeout: number; // 問題完全表示後の待機時間（ミリ秒、デフォルト: 10000）
  answerTimeout: number; // 解答制限時間（ミリ秒、デフォルト: 5000）
};

export const DEFAULT_SETTINGS: GameSettings = {
  winScore: 3,
  maxWrongAnswers: 3,
  maxQuestions: 10,
  questionIntroDuration: 1500,
  charInterval: 100,
  questionTimeout: 3000,
  answerTimeout: 5000,
};

// ========================================
// 問題
// ========================================

export type Question = {
  id: number;
  text: string; // 問題文
  answer: string; // 正解
  introStartTime: number; // 「問題」表示開始時刻（Unix timestamp）
  questionStartTime: number; // 問題文表示開始時刻（Unix timestamp）
};

// ========================================
// 解答結果
// ========================================

export type AnswerResultStatus =
  | "correct" // 正解
  | "incorrect" // 不正解
  | "answer_timeout" // 早押し後、時間内に解答しなかった
  | "question_timeout"; // 誰も早押しボタンを押さなかった

export type AnswerResult = {
  status: AnswerResultStatus; // 解答結果のステータス
  answer: string; // 正解の答え
  playerId: string | null; // 解答したプレイヤーID（question_timeout時はnull）
};

// ========================================
// WebSocketメッセージ型
// ========================================

// クライアント → サーバー
export type ClientMessage =
  | {
      type: "join";
      userId: string;
      username: string;
      avatarUrl: string;
    }
  | {
      type: "leave";
      userId: string;
    }
  | {
      type: "update_settings";
      userId: string;
      settings: Partial<GameSettings>;
    }
  | {
      type: "start_game";
      userId: string;
    }
  | {
      type: "buzz";
      userId: string;
    }
  | {
      type: "submit_answer";
      userId: string;
      answer: string;
    }
  | {
      type: "restart_game";
    };

// サーバー → クライアント
export type ServerMessage = {
  type: "sync_state";
  state: SerializedGameRoom;
};

// Map を JSON シリアライズ可能な形式に変換
export type SerializedGameRoom = {
  roomId: string;
  state: GameState;
  players: Player[]; // Map → 配列に変換
  hostId: string | null;
  settings: GameSettings;
  currentQuestion: Question | null;
  lastResult: AnswerResult | null;
  answeringPlayer: string | null;
  questionCount: number;
  questionQueue: number[];
  winners: Player[];
};
