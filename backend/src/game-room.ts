// 早押しクイズ - GameRoom Durable Object

import {
  GameRoomState,
  Player,
  ClientMessage,
  ServerMessage,
  SerializedGameRoom,
  DEFAULT_SETTINGS,
  Env,
} from "./types";

export class GameRoom {
  private state: DurableObjectState;
  private env: Env;
  private gameState: GameRoomState;
  private connections: Set<WebSocket>;
  private timers: Map<string, number>; // タイマー管理

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.connections = new Set();
    this.timers = new Map();

    // ゲーム状態の初期化
    this.gameState = {
      roomId: "",
      state: "WAITING",
      players: new Map(),
      hostId: null,
      settings: { ...DEFAULT_SETTINGS },
      currentQuestion: null,
      lastResult: null,
      answeringPlayer: null,
      questionCount: 0,
      questionQueue: [],
      winners: [],
    };
  }

  // ========================================
  // WebSocket接続管理
  // ========================================

  async fetch(request: Request): Promise<Response> {
    // WebSocketアップグレード
    const upgradeHeader = request.headers.get("Upgrade");
    if (upgradeHeader !== "websocket") {
      return new Response("Expected WebSocket", { status: 400 });
    }

    // roomIdを取得（URLから）
    const url = new URL(request.url);
    const roomId = url.searchParams.get("roomId");
    if (!roomId) {
      return new Response("Missing roomId", { status: 400 });
    }

    this.gameState.roomId = roomId;

    // WebSocketペアを作成
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    // WebSocket接続を受け入れる
    server.accept();

    // 接続を登録
    this.connections.add(server);

    // イベントハンドラを設定
    server.addEventListener("message", async (event) => {
      try {
        const message = JSON.parse(event.data as string) as ClientMessage;
        await this.handleMessage(server, message);
      } catch (error) {
        console.error("Message handling error:", error);
        this.sendError(server, "Invalid message format");
      }
    });

    server.addEventListener("close", () => {
      this.handleWebSocketClose(server);
    });

    server.addEventListener("error", (event) => {
      console.error("WebSocket error:", event);
      this.handleWebSocketClose(server);
    });

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  // メッセージ処理
  private async handleMessage(
    ws: WebSocket,
    message: ClientMessage
  ): Promise<void> {
    // join メッセージ
    if (message.type === "join") {
      this.addPlayer(message.userId, message.username, message.avatarUrl);
      this.broadcastState();
      return;
    }

    // leave メッセージ
    if (message.type === "leave") {
      this.handlePlayerLeave(message.userId);
      return;
    }

    // メッセージタイプごとの処理
    switch (message.type) {
      case "update_settings":
        this.handleUpdateSettings(message.userId, message.settings);
        break;

      case "start_game":
        await this.handleStartGame(message.userId);
        break;

      case "buzz":
        this.handleBuzz(message.userId);
        break;

      case "submit_answer":
        this.handleSubmitAnswer(message.userId, message.answer);
        break;

      case "restart_game":
        this.handleRestartGame();
        break;

      default:
        this.sendError(ws, "Unknown message type");
    }
  }

  // WebSocket切断処理
  private handleWebSocketClose(ws: WebSocket): void {
    this.connections.delete(ws);
  }

  // ========================================
  // プレイヤー管理
  // ========================================

  private addPlayer(userId: string, username: string, avatarUrl: string): void {
    // 既存プレイヤーの場合は無視
    if (this.gameState.players.has(userId)) {
      return;
    }

    const player: Player = {
      userId,
      username,
      avatarUrl,
      correctCount: 0,
      wrongCount: 0,
      isDisqualified: false,
    };

    this.gameState.players.set(userId, player);

    // 最初のプレイヤーをホストに設定
    if (this.gameState.hostId === null) {
      this.gameState.hostId = userId;
    }
  }

  private handlePlayerLeave(userId: string): void {
    // プレイヤーを削除
    this.gameState.players.delete(userId);

    // ホストが退出した場合
    if (this.gameState.hostId === userId) {
      const remainingPlayers = Array.from(this.gameState.players.keys());

      if (remainingPlayers.length > 0) {
        // 残っているプレイヤーの最初の人を新ホストに昇格
        this.gameState.hostId = remainingPlayers[0];
      } else {
        // 全員退出した場合
        this.gameState.hostId = null;
        this.resetGame();
      }
    }

    this.broadcastState();
  }

  // ========================================
  // ゲームロジック - 設定
  // ========================================

  private handleUpdateSettings(
    userId: string,
    settings: Partial<typeof DEFAULT_SETTINGS>
  ): void {
    // ホストのみ設定変更可能
    if (this.gameState.hostId !== userId) {
      return;
    }

    // WAITING状態でのみ変更可能
    if (this.gameState.state !== "WAITING") {
      return;
    }

    // 設定を更新
    this.gameState.settings = {
      ...this.gameState.settings,
      ...settings,
    };

    this.broadcastState();
  }

  // ========================================
  // ゲームロジック - ゲーム開始
  // ========================================

  private async handleStartGame(userId: string): Promise<void> {
    // ホストのみゲーム開始可能
    if (this.gameState.hostId !== userId) {
      return;
    }

    // WAITING状態でのみ開始可能
    if (this.gameState.state !== "WAITING") {
      return;
    }

    // 問題をランダムに取得
    try {
      const result = await this.env.DB.prepare(
        "SELECT id FROM questions ORDER BY RANDOM() LIMIT ?"
      )
        .bind(this.gameState.settings.maxQuestions)
        .all();

      if (!result.success || !result.results || result.results.length === 0) {
        console.error("No questions found in database");
        return;
      }

      // 問題IDキューを作成
      this.gameState.questionQueue = result.results.map(
        (row: any) => row.id as number
      );
      this.gameState.questionCount = 0;

      // 最初の問題へ
      await this.startQuestionIntro();
    } catch (error) {
      console.error("Failed to fetch questions:", error);
    }
  }

  // ========================================
  // ゲームロジック - 問題演出開始
  // ========================================

  private async startQuestionIntro(): Promise<void> {
    // キューから問題IDを取得
    const questionId = this.gameState.questionQueue.shift();
    if (questionId === undefined) {
      // 問題がない場合はゲーム終了
      this.finishGame();
      return;
    }

    // 問題詳細を取得
    try {
      const result = await this.env.DB.prepare(
        "SELECT id, question_text, answer FROM questions WHERE id = ?"
      )
        .bind(questionId)
        .first();

      if (!result) {
        console.error("Question not found:", questionId);
        return;
      }

      const now = Date.now();

      this.gameState.currentQuestion = {
        id: result.id as number,
        text: result.question_text as string,
        answer: result.answer as string,
        introStartTime: now,
        questionStartTime: 0, // まだ設定しない
      };

      this.gameState.state = "QUESTION_INTRO";
      this.gameState.lastResult = null;
      this.gameState.answeringPlayer = null;

      this.broadcastState();

      // questionIntroDuration後に問題文表示に遷移
      this.setTimer(
        "questionIntro",
        () => {
          this.startReadingQuestion();
        },
        this.gameState.settings.questionIntroDuration
      );
    } catch (error) {
      console.error("Failed to fetch question details:", error);
    }
  }

  // ========================================
  // ゲームロジック - 問題文読み上げ開始
  // ========================================

  private startReadingQuestion(): void {
    if (!this.gameState.currentQuestion) {
      return;
    }

    const now = Date.now();
    this.gameState.currentQuestion.questionStartTime = now;
    this.gameState.state = "READING_QUESTION";

    this.broadcastState();

    // タイムアウトタイマーを設定
    const questionLength = this.gameState.currentQuestion.text.length;
    const fullDisplayTime =
      questionLength * this.gameState.settings.charInterval;
    const timeoutDuration =
      fullDisplayTime + this.gameState.settings.questionTimeout;

    this.setTimer(
      "questionTimeout",
      () => {
        this.handleQuestionTimeout();
      },
      timeoutDuration
    );
  }

  // ========================================
  // ゲームロジック - 早押し
  // ========================================

  private handleBuzz(userId: string): void {
    // READING_QUESTION状態でのみ早押し可能
    if (this.gameState.state !== "READING_QUESTION") {
      return;
    }

    // 失格者は早押し不可
    const player = this.gameState.players.get(userId);
    if (!player || player.isDisqualified) {
      return;
    }

    // 問題タイムアウトタイマーをクリア
    this.clearTimer("questionTimeout");

    // ANSWERING状態へ
    this.gameState.state = "ANSWERING";
    this.gameState.answeringPlayer = userId;

    this.broadcastState();

    // 解答タイムアウトタイマーを設定
    this.setTimer(
      "answerTimeout",
      () => {
        this.handleAnswerTimeout(userId);
      },
      this.gameState.settings.answerTimeout
    );
  }

  // ========================================
  // ゲームロジック - 解答送信
  // ========================================

  private handleSubmitAnswer(userId: string, answer: string): void {
    // ANSWERING状態でのみ解答可能
    if (this.gameState.state !== "ANSWERING") {
      return;
    }

    // 解答権を持つプレイヤーのみ解答可能
    if (this.gameState.answeringPlayer !== userId) {
      return;
    }

    // 解答タイムアウトタイマーをクリア
    this.clearTimer("answerTimeout");

    // 正解判定
    const player = this.gameState.players.get(userId);
    if (!player || !this.gameState.currentQuestion) {
      return;
    }

    const isCorrect =
      answer.trim() === this.gameState.currentQuestion.answer.trim();

    if (isCorrect) {
      player.correctCount++;
      this.gameState.lastResult = {
        status: "correct",
        answer: this.gameState.currentQuestion.answer,
        playerId: userId,
      };
    } else {
      player.wrongCount++;
      if (player.wrongCount >= this.gameState.settings.maxWrongAnswers) {
        player.isDisqualified = true;
      }
      this.gameState.lastResult = {
        status: "incorrect",
        answer: this.gameState.currentQuestion.answer,
        playerId: userId,
      };
    }

    this.gameState.questionCount++;
    this.transitionToResult();
  }

  // ========================================
  // タイムアウト処理
  // ========================================

  private handleQuestionTimeout(): void {
    if (!this.gameState.currentQuestion) {
      return;
    }

    this.gameState.lastResult = {
      status: "question_timeout",
      answer: this.gameState.currentQuestion.answer,
      playerId: null,
    };

    this.gameState.questionCount++;
    this.transitionToResult();
  }

  private handleAnswerTimeout(userId: string): void {
    const player = this.gameState.players.get(userId);
    if (!player || !this.gameState.currentQuestion) {
      return;
    }

    player.wrongCount++;
    if (player.wrongCount >= this.gameState.settings.maxWrongAnswers) {
      player.isDisqualified = true;
    }

    this.gameState.lastResult = {
      status: "answer_timeout",
      answer: this.gameState.currentQuestion.answer,
      playerId: userId,
    };

    this.gameState.questionCount++;
    this.transitionToResult();
  }

  // ========================================
  // ゲームロジック - 結果表示
  // ========================================

  private transitionToResult(): void {
    this.gameState.state = "RESULT";
    this.broadcastState();

    // 勝敗判定
    if (this.checkGameEnd()) {
      // 即座にゲーム終了へ
      this.finishGame();
    } else {
      // 3秒後に次の問題へ
      this.setTimer(
        "resultDelay",
        async () => {
          await this.startQuestionIntro();
        },
        3000
      );
    }
  }

  // ========================================
  // ゲームロジック - 勝敗判定
  // ========================================

  private checkGameEnd(): boolean {
    // 勝利条件1: 誰かが winScore 以上
    for (const player of this.gameState.players.values()) {
      if (player.correctCount >= this.gameState.settings.winScore) {
        return true;
      }
    }

    // 勝利条件2: 問題数上限到達
    if (this.gameState.questionCount >= this.gameState.settings.maxQuestions) {
      return true;
    }

    // 勝利条件3: 全員失格
    const activePlayers = Array.from(this.gameState.players.values()).filter(
      (p) => !p.isDisqualified
    );
    if (activePlayers.length === 0) {
      return true;
    }

    return false;
  }

  private determineWinners(): Player[] {
    const activePlayers = Array.from(this.gameState.players.values()).filter(
      (p) => !p.isDisqualified
    );

    if (activePlayers.length === 0) {
      return []; // 全員失格の場合、勝者なし
    }

    // 最大正答数を取得
    const maxCorrect = Math.max(...activePlayers.map((p) => p.correctCount));

    // 最大正答数のプレイヤーを全員返す
    return activePlayers.filter((p) => p.correctCount === maxCorrect);
  }

  // ========================================
  // ゲームロジック - ゲーム終了
  // ========================================

  private finishGame(): void {
    this.gameState.state = "FINISHED";
    this.gameState.winners = this.determineWinners();

    // 全タイマーをクリア
    this.clearAllTimers();

    this.broadcastState();
  }

  // ========================================
  // ゲームロジック - 再スタート
  // ========================================

  private handleRestartGame(): void {
    // FINISHED状態でのみ再スタート可能
    if (this.gameState.state !== "FINISHED") {
      return;
    }

    this.resetGame();
    this.broadcastState();
  }

  private resetGame(): void {
    // プレイヤーのスコアをリセット
    for (const player of this.gameState.players.values()) {
      player.correctCount = 0;
      player.wrongCount = 0;
      player.isDisqualified = false;
    }

    this.gameState.state = "WAITING";
    this.gameState.currentQuestion = null;
    this.gameState.lastResult = null;
    this.gameState.answeringPlayer = null;
    this.gameState.questionCount = 0;
    this.gameState.questionQueue = [];
    this.gameState.winners = [];

    this.clearAllTimers();
  }

  // ========================================
  // タイマー管理
  // ========================================

  private setTimer(name: string, callback: () => void, delay: number): void {
    this.clearTimer(name);
    const timerId = setTimeout(callback, delay) as unknown as number;
    this.timers.set(name, timerId);
  }

  private clearTimer(name: string): void {
    const timerId = this.timers.get(name);
    if (timerId !== undefined) {
      clearTimeout(timerId);
      this.timers.delete(name);
    }
  }

  private clearAllTimers(): void {
    for (const timerId of this.timers.values()) {
      clearTimeout(timerId);
    }
    this.timers.clear();
  }

  // ========================================
  // 状態同期
  // ========================================

  private broadcastState(): void {
    const message: ServerMessage = {
      type: "sync_state",
      state: this.serializeGameState(),
    };

    const messageStr = JSON.stringify(message);

    for (const ws of this.connections) {
      try {
        ws.send(messageStr);
      } catch (error) {
        console.error("Failed to send message:", error);
      }
    }
  }

  private serializeGameState(): SerializedGameRoom {
    return {
      roomId: this.gameState.roomId,
      state: this.gameState.state,
      players: Array.from(this.gameState.players.values()),
      hostId: this.gameState.hostId,
      settings: this.gameState.settings,
      currentQuestion: this.gameState.currentQuestion,
      lastResult: this.gameState.lastResult,
      answeringPlayer: this.gameState.answeringPlayer,
      questionCount: this.gameState.questionCount,
      questionQueue: this.gameState.questionQueue,
      winners: this.gameState.winners,
    };
  }

  // ========================================
  // エラー送信
  // ========================================

  private sendError(ws: WebSocket, message: string): void {
    try {
      ws.send(
        JSON.stringify({
          type: "error",
          message,
        })
      );
    } catch (error) {
      console.error("Failed to send error:", error);
    }
  }
}
