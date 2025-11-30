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

import { getQuestionSetId } from "./sheets-mapping";

export class GameRoom {
  private env: Env;
  private gameState: GameRoomState;
  private connections: Map<WebSocket, string | null>; // WebSocket → userId (join前はnull)
  private timers: Map<string, number>; // タイマー管理

  constructor(_state: DurableObjectState, env: Env) {
    this.env = env;
    this.connections = new Map();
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
      characterSelection: null,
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

    // 接続を登録（初期値はnull）
    this.connections.set(server, null);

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
      // WebSocketとuserIdを紐付け
      this.connections.set(ws, message.userId);

      this.addPlayer(message.userId, message.username, message.avatarUrl);
      this.broadcastState();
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
        this.handleBuzz(message.userId, message.buzzedAtCharCount);
        break;

      case "select_character":
        this.handleSelectCharacter(message.userId, message.character);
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
    const userId = this.connections.get(ws);
    this.connections.delete(ws);

    // WAITING状態の場合のみ即座に退出処理
    if (userId && this.gameState.state === "WAITING") {
      this.removePlayer(userId);

      // 全員退出した場合
      if (this.gameState.players.size === 0) {
        this.resetGame();
      }

      this.broadcastState();
    }
    // ゲーム中は何もしない（resetGame時に処理）
  }

  // ========================================
  // プレイヤー管理
  // ========================================

  private addPlayer(
    userId: string,
    username: string,
    avatarUrl?: string
  ): void {
    // 既存プレイヤーの場合は無視
    if (this.gameState.players.has(userId)) {
      return;
    }

    // avatarUrlが未設定または空の場合、自動割り当て
    const finalAvatarUrl =
      !avatarUrl || avatarUrl.trim() === ""
        ? this.assignAvatarUrl()
        : avatarUrl;

    const player: Player = {
      userId,
      username,
      avatarUrl: finalAvatarUrl,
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

  private assignAvatarUrl(): string {
    // 既存プレイヤーが使用中のアバターIDを収集
    const usedIds = new Set<number>();
    for (const player of this.gameState.players.values()) {
      const match = player.avatarUrl.match(/avatars\/(\d)\.png/);
      if (match) {
        usedIds.add(parseInt(match[1]));
      }
    }

    // 0から順に未使用のIDを探す
    for (let id = 0; id <= 5; id++) {
      if (!usedIds.has(id)) {
        return `https://cdn.discordapp.com/embed/avatars/${id}.png`;
      }
    }

    // 全て使われている場合はランダム
    const randomId = Math.floor(Math.random() * 6);
    return `https://cdn.discordapp.com/embed/avatars/${randomId}.png`;
  }

  private removePlayer(userId: string): void {
    // プレイヤーを削除
    this.gameState.players.delete(userId);

    // ホストが退出した場合は再設定
    if (this.gameState.hostId === userId) {
      const remainingPlayers = Array.from(this.gameState.players.keys());
      this.gameState.hostId =
        remainingPlayers.length > 0 ? remainingPlayers[0] : null;
    }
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
      let query = "SELECT id FROM questions";
      const bindings: any[] = [];

      // 問題セットでフィルタリング
      if (this.gameState.settings.selectedQuestionSetIds.length > 0) {
        const placeholders = this.gameState.settings.selectedQuestionSetIds
          .map(() => "?")
          .join(",");
        query += ` WHERE question_set_id IN (${placeholders})`;
        bindings.push(...this.gameState.settings.selectedQuestionSetIds);
      } else {
        // クソ問データセットは弾く
        query += ` WHERE question_set_id != ${getQuestionSetId("クソ問")}`;
      }

      query += " ORDER BY RANDOM() LIMIT ?";
      bindings.push(this.gameState.settings.maxQuestions);

      const result = await this.env.DB.prepare(query)
        .bind(...bindings)
        .all();

      if (!result.success || !result.results || result.results.length === 0) {
        console.error("No questions found in database");
        return;
      }

      // 問題IDキューを作成
      this.gameState.questionQueue = result.results.map(
        (row) => row.id as number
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
        "SELECT id, question_text, answer, answer_reading, wrong_answers, question_set_id FROM questions WHERE id = ?"
      )
        .bind(questionId)
        .first();

      if (!result) {
        console.error("Question not found:", questionId);
        return;
      }

      // 誤答選択肢をカンマ区切りで配列に変換
      const wrongAnswersStr = result.wrong_answers as string | null;
      const wrongAnswers = wrongAnswersStr
        ? wrongAnswersStr.split(",").map((s) => s.trim())
        : undefined;

      this.gameState.currentQuestion = {
        id: result.id as number,
        text: result.question_text as string,
        answer: result.answer as string,
        answerReading: result.answer_reading as string,
        wrongAnswers,
        questionSetId: result.question_set_id as number,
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

  private handleBuzz(userId: string, buzzedAtCharCount: number): void {
    // READING_QUESTION状態でのみ早押し可能
    if (this.gameState.state !== "READING_QUESTION") {
      return;
    }

    // 失格者は早押し不可
    const player = this.gameState.players.get(userId);
    if (!player || player.isDisqualified) {
      return;
    }

    if (!this.gameState.currentQuestion) {
      return;
    }

    // クライアントから送られた文字数をそのまま使用
    this.gameState.currentQuestion.buzzedAtCharCount = buzzedAtCharCount;

    // 問題タイムアウトタイマーをクリア
    this.clearTimer("questionTimeout");

    // ANSWERING状態へ
    this.gameState.state = "ANSWERING";
    this.gameState.answeringPlayer = userId;

    // 文字選択を開始
    this.startCharacterSelection(userId);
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

  // ========================================
  // ゲームロジック - 結果表示
  // ========================================

  private transitionToResult(): void {
    this.gameState.state = "RESULT";
    this.broadcastState();

    // 勝敗判定
    if (this.checkGameEnd()) {
      // 3秒後にゲーム終了へ（RESULT表示後）
      this.setTimer(
        "resultDelay",
        () => {
          this.finishGame();
        },
        3000
      );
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

    // アクティブプレイヤー（失格していないプレイヤー）を取得
    const activePlayers = Array.from(this.gameState.players.values()).filter(
      (p) => !p.isDisqualified
    );

    // 勝利条件3: 全員失格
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

  // 現在接続されているuserIdのSetを取得
  private getConnectedUserIds(): Set<string> {
    const userIds = new Set<string>();
    for (const userId of this.connections.values()) {
      if (userId !== null) {
        userIds.add(userId);
      }
    }
    return userIds;
  }

  // 接続が切れたプレイヤーを削除
  private removeDisconnectedPlayers(): void {
    const connectedUserIds = this.getConnectedUserIds();

    for (const userId of this.gameState.players.keys()) {
      if (!connectedUserIds.has(userId)) {
        this.removePlayer(userId);
      }
    }
  }

  private resetGame(): void {
    // まず接続が切れたプレイヤーを削除
    this.removeDisconnectedPlayers();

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
  // ゲームロジック - 文字選択
  // ========================================

  private startCharacterSelection(userId: string): void {
    if (!this.gameState.currentQuestion) return;

    const answerReading = this.gameState.currentQuestion.answerReading;
    const firstChar = answerReading[0];
    const options = this.generateCharacterOptions(firstChar, 0);

    this.gameState.characterSelection = {
      charIndex: 0,
      selectedChars: [],
      options,
    };

    this.broadcastState();

    // 3秒のタイマー設定
    this.setTimer(
      "characterTimeout",
      () => {
        this.handleCharacterTimeout(userId);
      },
      3000
    );
  }

  private handleSelectCharacter(userId: string, character: string): void {
    // ANSWERING状態でのみ有効
    if (this.gameState.state !== "ANSWERING") return;

    // 解答権を持つプレイヤーのみ
    if (this.gameState.answeringPlayer !== userId) return;

    // characterSelection が存在することを確認
    if (!this.gameState.characterSelection || !this.gameState.currentQuestion)
      return;

    const { charIndex, selectedChars } = this.gameState.characterSelection;
    const answerReading = this.gameState.currentQuestion.answerReading;
    const correctChar = answerReading[charIndex];

    // タイマークリア
    this.clearTimer("characterTimeout");

    // 正誤判定
    if (character !== correctChar) {
      // 不正解 → RESULT へ
      this.handleIncorrectCharacter(userId);
      return;
    }

    // 正解 → 次の文字へ
    const newSelectedChars = [...selectedChars, character];

    if (newSelectedChars.length === answerReading.length) {
      // 全文字正解 → RESULT へ
      this.handleCorrectAnswer(userId);
      return;
    }

    // 次の文字の選択肢を生成
    const nextChar = answerReading[newSelectedChars.length];
    const nextOptions = this.generateCharacterOptions(
      nextChar,
      newSelectedChars.length
    );

    this.gameState.characterSelection = {
      charIndex: newSelectedChars.length,
      selectedChars: newSelectedChars,
      options: nextOptions,
    };

    this.broadcastState();

    // 次の文字のタイマー設定
    this.setTimer(
      "characterTimeout",
      () => {
        this.handleCharacterTimeout(userId);
      },
      3000
    );
  }

  private handleCharacterTimeout(userId: string): void {
    // タイムアウト → 誤答扱い
    this.handleIncorrectCharacter(userId);
  }

  private handleIncorrectCharacter(userId: string): void {
    const player = this.gameState.players.get(userId);
    if (!player || !this.gameState.currentQuestion) return;

    player.wrongCount++;
    if (player.wrongCount >= this.gameState.settings.maxWrongAnswers) {
      player.isDisqualified = true;
    }

    this.gameState.lastResult = {
      status: "incorrect",
      answer: this.gameState.currentQuestion.answer,
      playerId: userId,
    };

    this.gameState.characterSelection = null;
    this.gameState.questionCount++;
    this.transitionToResult();
  }

  private handleCorrectAnswer(userId: string): void {
    const player = this.gameState.players.get(userId);
    if (!player || !this.gameState.currentQuestion) return;

    player.correctCount++;

    this.gameState.lastResult = {
      status: "correct",
      answer: this.gameState.currentQuestion.answer,
      playerId: userId,
    };

    this.gameState.characterSelection = null;
    this.gameState.questionCount++;
    this.transitionToResult();
  }

  private generateCharacterOptions(
    correctChar: string,
    charIndex: number
  ): string[] {
    if (!this.gameState.currentQuestion) {
      return [];
    }

    const question = this.gameState.currentQuestion;

    // 誤答選択肢のSetを作成（正答を除く、最大3つ）
    const wrongCharsSet = new Set<string>();

    // 問題に誤答選択肢が設定されている場合、それを使用
    if (question.wrongAnswers && question.wrongAnswers.length > 0) {
      for (const wrongAnswer of question.wrongAnswers) {
        // n文字目が存在し、正答と異なる場合のみ追加
        if (
          wrongAnswer.length > charIndex &&
          wrongAnswer[charIndex] !== correctChar
        ) {
          wrongCharsSet.add(wrongAnswer[charIndex]);
          // 3つ集まったらループを抜ける
          if (wrongCharsSet.size >= 3) {
            break;
          }
        }
      }
    }

    // 3つ未満の場合、不足分をランダム生成で補完
    if (wrongCharsSet.size < 3) {
      const charType = this.getCharacterType(correctChar);
      const candidates = this.getCharacterCandidates(charType);

      // 正答と既存の誤答を除外
      const availableCandidates = candidates.filter(
        (c) => c !== correctChar && !wrongCharsSet.has(c)
      );

      // シャッフルして必要な数だけ追加
      const shuffled = availableCandidates.sort(() => Math.random() - 0.5);
      const needed = 3 - wrongCharsSet.size;

      for (let i = 0; i < needed && i < shuffled.length; i++) {
        wrongCharsSet.add(shuffled[i]);
      }
    }

    // 正答を加えて4択を作成し、シャッフル
    const options = [...Array.from(wrongCharsSet), correctChar].sort(
      () => Math.random() - 0.5
    );

    return options;
  }

  private getCharacterType(
    char: string
  ): "katakana" | "hiragana" | "lower" | "upper" | "number" | "other" {
    const code = char.charCodeAt(0);

    if (code >= 0x30a0 && code <= 0x30ff) return "katakana"; // カタカナ
    if (code >= 0x3040 && code <= 0x309f) return "hiragana"; // ひらがな
    if (code >= 0x41 && code <= 0x5a) return "upper"; // A-Z
    if (code >= 0x61 && code <= 0x7a) return "lower"; // a-z
    if (code >= 0x30 && code <= 0x39) return "number"; // 0-9

    return "other";
  }

  private getCharacterCandidates(charType: string): string[] {
    switch (charType) {
      case "katakana":
        return "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン".split(
          ""
        );
      case "hiragana":
        return "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをん".split(
          ""
        );
      case "lower":
        return "abcdefghijklmnopqrstuvwxyz".split("");
      case "upper":
        return "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
      case "number":
        return "0123456789".split("");
      default:
        // その他の文字（記号など）は適当な候補を返す
        return ["＋", "－", "×", "÷", "＝", "？", "！", "・"];
    }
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

    for (const ws of this.connections.keys()) {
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
      players: Array.from(this.gameState.players.values()).sort((a, b) => {
        // 失格者を後ろに
        if (a.isDisqualified !== b.isDisqualified) {
          return a.isDisqualified ? 1 : -1;
        }
        // 正答数で降順ソート
        if (a.correctCount !== b.correctCount) {
          return b.correctCount - a.correctCount;
        }
        // 同点の場合、誤答数で昇順ソート
        return a.wrongCount - b.wrongCount;
      }),
      hostId: this.gameState.hostId,
      settings: this.gameState.settings,
      currentQuestion: this.gameState.currentQuestion,
      lastResult: this.gameState.lastResult,
      answeringPlayer: this.gameState.answeringPlayer,
      characterSelection: this.gameState.characterSelection,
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
