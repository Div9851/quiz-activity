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
// 問題セット
// ========================================

export type QuestionSet = {
  id: number;
  name: string;
};

// ========================================
// ゲーム設定
// ========================================

export type GameSettings = {
  winScore: number; // 勝利に必要な正答数（デフォルト: 5）
  maxWrongAnswers: number; // 失格となる誤答数（デフォルト: 3）
  maxQuestions: number; // 問題数の上限（デフォルト: 30）
  questionIntroDuration: number; // 「問題」の表示時間（ミリ秒、デフォルト: 1500）
  charInterval: number; // 1文字の表示間隔（ミリ秒、デフォルト: 100）
  questionTimeout: number; // 問題完全表示後の待機時間（ミリ秒、デフォルト: 3000）
  selectedQuestionSetIds: number[]; // 選択された問題セットIDの配列（空配列 = 全セット）
};

export const DEFAULT_SETTINGS: GameSettings = {
  winScore: 5,
  maxWrongAnswers: 3,
  maxQuestions: 30,
  questionIntroDuration: 1500,
  charInterval: 100,
  questionTimeout: 3000,
  selectedQuestionSetIds: [], // デフォルトは全セット
};

// ========================================
// 問題
// ========================================

export type Question = {
  id: number;
  text: string; // 問題文
  answer: string; // 正解（表示用）
  answerReading: string; // 正解の読み（カタカナ、ひらがな等）
  wrongAnswers?: string[]; // 誤答選択肢の読み（配列）
  questionSetId: number; // 問題セットID
  buzzedAtCharCount?: number; // 早押しされた時点の文字数（ANSWERING状態で使用）
};

// ========================================
// 文字選択
// ========================================

export type CharacterSelection = {
  charIndex: number; // 現在何文字目か（0-based）
  selectedChars: string[]; // これまでに選択された文字
  options: string[]; // 現在の4択（順序も含む）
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
// ゲームルーム（内部状態）
// ========================================

export type GameRoomState = {
  roomId: string; // `${guildId}:${channelId}`
  state: GameState; // 現在の状態
  players: Map<string, Player>; // プレイヤー一覧（key: userId）
  hostId: string | null; // ホストのユーザーID（最初に入室したプレイヤー）
  settings: GameSettings; // ゲーム設定
  currentQuestion: Question | null; // 現在の問題
  lastResult: AnswerResult | null; // 前回の解答結果
  answeringPlayer: string | null; // 現在解答中のプレイヤーID
  characterSelection: CharacterSelection | null; // 文字選択の状態
  questionCount: number; // 出題済みの問題数
  questionQueue: number[]; // 出題予定の問題IDキュー
  winners: Player[]; // 勝者リスト（FINISHED時、同点の場合は複数）
};

// ========================================
// WebSocketメッセージ型
// ========================================

// クライアント → サーバー
export type ClientMessage =
  | {
      type: "init";
    }
  | {
      type: "join";
      userId: string;
      username: string;
      avatarUrl?: string;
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
      buzzedAtCharCount: number;
    }
  | {
      type: "select_character";
      userId: string;
      character: string;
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
  characterSelection: CharacterSelection | null; // 文字選択の状態
  questionCount: number;
  questionQueue: number[];
  winners: Player[];
};

// ========================================
// Cloudflare Workers の環境型
// ========================================

export type Env = {
  GAME_ROOM: DurableObjectNamespace;
  DB: D1Database;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_PUBLIC_KEY?: string;
  GOOGLE_SHEETS_API_KEY?: string;
  GOOGLE_SPREADSHEET_ID?: string;
};
