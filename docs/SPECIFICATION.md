# 早押しクイズ - 仕様書

## 📋 概要

Discord Activity として動作する複数人参加型の早押しクイズゲーム。

### 基本仕様

- 複数人でプレイ可能
- 部屋は Activity が実行されたサーバーID とチャンネルID で一意に定まる
- Activity を立ち上げると自動で部屋に入る（なければ作成される）
- ゲームロジックは全てサーバー（Durable Object）が保持
- クライアントはサーバーから受け取った状態に基づいて描画するのみ

## 🏗️ アーキテクチャ

```
┌─────────────────────────────────────────────────────────┐
│  Client (React + Discord SDK)                           │
│  ・UI表示                                                │
│  ・WebSocket接続                                         │
│  ・ユーザー入力の送信                                    │
│  ・問題文の段階表示（クライアント側で制御）              │
└────────────┬────────────────────────────────────────────┘
             │ WebSocket
             ↓
┌─────────────────────────────────────────────────────────┐
│  Cloudflare Workers (Hono)                              │
│  ・WebSocket のアップグレード                            │
│  ・Durable Object へのルーティング                       │
│  ・認証処理                                              │
└────────────┬────────────────────────────────────────────┘
             │
             ↓
┌─────────────────────────────────────────────────────────┐
│  Durable Object (GameRoom)                              │
│  ・ゲーム状態の管理                                      │
│  ・WebSocket 接続の管理                                  │
│  ・ゲームロジックの実行                                  │
│  ・状態の同期（sync_state）                              │
│  ・タイムアウト処理                                      │
└────────────┬────────────────────────────────────────────┘
             │
             ↓
┌─────────────────────────────────────────────────────────┐
│  Cloudflare D1 (SQLite)                                 │
│  ・問題データの保存                                      │
│  ・問題のランダム取得                                    │
└─────────────────────────────────────────────────────────┘
```

## 🗄️ データベース設計

### questions テーブル

```sql
CREATE TABLE questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_text TEXT NOT NULL,       -- 問題文
  answer TEXT NOT NULL,               -- 正解
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### ランダム問題取得の仕様

**実装方法**: ゲーム開始時の事前生成方式

**動作**:
1. ゲーム開始時（`start_game`）に、以下のクエリで問題IDを取得：
   ```sql
   SELECT id FROM questions 
   ORDER BY RANDOM() 
   LIMIT ?  -- maxQuestions
   ```

2. 取得した問題IDを `questionQueue` に格納

3. 各問題表示時に `questionQueue` から問題IDを1つ取り出し（`shift()`）、詳細を取得：
   ```sql
   SELECT id, question_text, answer 
   FROM questions 
   WHERE id = ?
   ```

4. `questionQueue` が空になったら問題数上限に到達

**メリット**:
- ✅ シンプルで実装しやすい
- ✅ 1ゲーム内で問題の重複が絶対に発生しない
- ✅ SQLiteの`ORDER BY RANDOM()`を活用（効率的）
- ✅ ゲーム中のDB負荷が低い
- ✅ 問題の順序が決定的（再現性があり、デバッグしやすい）

**考慮点**:
- ゲーム開始時に少し遅延が発生（最大10問程度なら無視できる）
- データベースの問題数が`maxQuestions`より少ない場合の対応が必要

## 📊 データ型定義

### ゲーム状態

```typescript
type GameState = 
  | "WAITING"           // プレイヤー待機中（設定もこの状態で行う）
  | "QUESTION_INTRO"    // 「問題」演出
  | "READING_QUESTION"  // 問題文読み上げ中
  | "ANSWERING"         // 誰かが解答中
  | "RESULT"            // 正解/不正解表示中
  | "FINISHED"          // ゲーム終了

type Player = {
  userId: string                    // Discord ユーザーID
  username: string                  // Discord ユーザー名
  avatarUrl: string                 // Discord アバターURL
  correctCount: number              // 正答数
  wrongCount: number                // 誤答数
  isDisqualified: boolean           // 失格フラグ
}

type GameSettings = {
  winScore: number                  // 勝利に必要な正答数（デフォルト: 3）
  maxWrongAnswers: number           // 失格となる誤答数（デフォルト: 3）
  maxQuestions: number              // 問題数の上限（デフォルト: 10）
  questionIntroDuration: number     // 「問題」の表示時間（ミリ秒、デフォルト: 1500）
  charInterval: number              // 1文字の表示間隔（ミリ秒、デフォルト: 100）
  questionTimeout: number           // 問題完全表示後の待機時間（ミリ秒、デフォルト: 10000）
  answerTimeout: number             // 解答制限時間（ミリ秒、デフォルト: 5000）
}

type Question = {
  id: number
  text: string                      // 問題文
  answer: string                    // 正解
  introStartTime: number            // 「問題」表示開始時刻（Unix timestamp）
  questionStartTime: number         // 問題文表示開始時刻（Unix timestamp）
}

type AnswerResultStatus = 
  | "correct"              // 正解
  | "incorrect"            // 不正解
  | "answer_timeout"       // 早押し後、時間内に解答しなかった
  | "question_timeout"     // 誰も早押しボタンを押さなかった

type AnswerResult = {
  status: AnswerResultStatus        // 解答結果のステータス
  answer: string                    // 正解の答え
  playerId: string | null           // 解答したプレイヤーID（question_timeout時はnull）
}

type GameRoom = {
  roomId: string                    // `${guildId}:${channelId}`
  state: GameState                  // 現在の状態
  players: Map<string, Player>      // プレイヤー一覧（key: userId）
  hostId: string | null             // ホストのユーザーID（最初に入室したプレイヤー）
  settings: GameSettings            // ゲーム設定
  currentQuestion: Question | null  // 現在の問題
  lastResult: AnswerResult | null   // 前回の解答結果
  answeringPlayer: string | null    // 現在解答中のプレイヤーID
  questionCount: number             // 出題済みの問題数
  questionQueue: number[]           // 出題予定の問題IDキュー
  winners: Player[]                 // 勝者リスト（FINISHED時、同点の場合は複数）
}
```

## 📡 WebSocket メッセージ型

### クライアント → サーバー

```typescript
type ClientMessage = 
  | {
      type: "init"                     // WebSocket接続直後に1回だけ送信
      userId: string
      username: string
      avatarUrl: string
    }
  | {
      type: "update_settings"
      settings: Partial<GameSettings>  // WAITING 状態でホストのみ実行可能
    }
  | {
      type: "start_game"               // ゲーム開始（ホストのみ）
    }
  | {
      type: "buzz"                     // 早押しボタン
    }
  | {
      type: "submit_answer"
      answer: string                   // 解答テキスト
    }
  | {
      type: "restart_game"             // もう一度プレイ（FINISHED 状態で実行可能）
    }
```

### サーバー → クライアント（一本化）

```typescript
type ServerMessage = {
  type: "sync_state"
  state: SerializedGameRoom          // ゲーム全体の状態（常に完全な状態を送信）
}

// Map を JSON シリアライズ可能な形式に変換
type SerializedGameRoom = {
  roomId: string
  state: GameState
  players: Player[]                  // Map → 配列に変換
  hostId: string | null
  settings: GameSettings
  currentQuestion: Question | null
  lastResult: AnswerResult | null
  answeringPlayer: string | null
  questionCount: number
  questionQueue: number[]            // 出題予定の問題IDキュー
  winners: Player[]                  // 勝者リスト（同点の場合は複数）
}
```

## 🎮 ゲームフロー

### 1. WAITING 状態（待機・設定）

**目的**: プレイヤーの入室待ちと、ゲーム設定

**動作**:
- WebSocket 接続後、クライアントが `init` メッセージを送信
- サーバーがプレイヤーを登録（入室処理）
- 最初に入室したプレイヤーが自動的にホストになる
- ホストは `update_settings` でゲーム設定を変更可能
  - 勝利に必要な正答数（winScore）
  - 失格となる誤答数（maxWrongAnswers）
  - 問題数の上限（maxQuestions）
  - タイムアウト時間など
- 設定変更のたびに `sync_state` で全プレイヤーに状態をブロードキャスト
- ホストが `start_game` を送信するとゲーム開始

**UI**:
- プレイヤーリスト表示
- ホストには設定UI表示（スライダーや入力フィールド）
- ホストには「ゲーム開始」ボタン表示
- 非ホストには「ホストがゲームを開始するのを待っています」表示

**遷移条件**:
- `start_game` → **QUESTION_INTRO**

---

### 2. QUESTION_INTRO 状態（問題演出）

**目的**: 問題開始の演出

**動作**:
- サーバーがDBから問題をランダムに取得
- `introStartTime` を現在時刻に設定
- `currentQuestion` に問題情報を設定（問題文はまだ表示しない）
- 状態を QUESTION_INTRO に変更して `sync_state` 送信
- クライアント側で：
  - 「問題」と大きく表示
  - 効果音を再生
  - フェードイン・パルスアニメーション
- サーバー側で `questionIntroDuration`（デフォルト1.5秒）後に自動的に READING_QUESTION へ遷移

**UI**:
- 画面中央に「問題」と大きく表示
- アニメーション効果
- 早押しボタンは無効化

**遷移条件**:
- `questionIntroDuration` 経過後自動的に → **READING_QUESTION**

---

### 3. READING_QUESTION 状態（問題文読み上げ）

**目的**: 問題文の表示と早押し受付

**動作**:
- サーバーが `questionStartTime` を現在時刻に設定
- 状態を READING_QUESTION に変更して `sync_state` 送信
- クライアント側で：
  - `questionStartTime` からの経過時間を計算
  - `charInterval`（デフォルト100ms）ごとに1文字ずつ表示
  - 例: 経過時間が500msなら5文字表示
- サーバー側で：
  - 完全表示時間 = 問題文の長さ × `charInterval`
  - 完全表示時間 + `questionTimeout` でタイムアウトタイマーを設定
- プレイヤーは `buzz` メッセージで早押し可能
- 最初に `buzz` を送信したプレイヤーが解答権を獲得 → ANSWERING へ
- タイムアウト時（誰も押さなかった場合）:
  - `lastResult` に `{ status: "question_timeout", answer: 正解, playerId: null }` を設定
  - RESULT 状態へ遷移

**UI**:
- 問題文を1文字ずつ表示（カーソル演出付き）
- 早押しボタンを表示（有効化）
- 問題完全表示後はカウントダウンタイマー表示
- 各プレイヤーのスコア表示

**遷移条件**:
- プレイヤーが `buzz` → **ANSWERING**
- タイムアウト → **RESULT**

---

### 4. ANSWERING 状態（解答中）

**目的**: 早押しプレイヤーの解答受付

**動作**:
- サーバーが `answeringPlayer` に解答権を持つプレイヤーIDを設定
- `sync_state` 送信
- 問題タイムアウトタイマーをクリア
- 解答タイムアウトタイマーを `answerTimeout`（デフォルト5秒）で開始
- 解答プレイヤーが `submit_answer` で解答を送信
- サーバーで正解判定：
  - 正解の場合: `correctCount++`
  - 不正解の場合: `wrongCount++`、`maxWrongAnswers` 以上で `isDisqualified = true`
- `lastResult` に結果を設定して RESULT へ遷移
- 解答タイムアウト時（時間内に解答しなかった場合）:
  - 誤答扱い: `wrongCount++`
  - `maxWrongAnswers` 以上なら `isDisqualified = true`
  - `lastResult` に `{ status: "answer_timeout", answer: 正解, playerId: userId }` を設定
  - RESULT 状態へ遷移

**UI**:
- 解答プレイヤー: 解答入力フィールドと送信ボタン、カウントダウンタイマー
- 他のプレイヤー: 「○○さんが解答中...」表示
- 問題文は完全に表示された状態で維持

**遷移条件**:
- `submit_answer` 受信 → **RESULT**
- 解答タイムアウト → **RESULT**

---

### 5. RESULT 状態（結果表示）

**目的**: 正解/不正解の表示とスコア更新

**動作**:
- `lastResult` に結果が設定された状態
- `sync_state` 送信
- クライアント側で:
  - 正解/不正解を表示
  - 正解の答えを表示
  - 効果音を再生（正解音/不正解音）
  - 更新されたスコアボード表示
- サーバー側で勝敗判定:
  - 誰かの `correctCount` が `winScore` 以上 → **FINISHED**（勝者あり）
  - `questionCount` が `maxQuestions` 以上 → **FINISHED**（最多正解者が勝者）
  - 全員失格 → **FINISHED**（勝者なし）
  - それ以外 → **3秒後に自動的に QUESTION_INTRO へ**

**UI**:
- 正解/不正解の大きな表示
- 正解の答えを表示
- 解答したプレイヤー名
- 更新されたスコアボード
- 操作ボタンなし（自動進行）

**遷移条件**:
- 勝利条件達成 → **FINISHED**（即座に）
- 問題数上限到達 → **FINISHED**（即座に）
- 全員失格 → **FINISHED**（即座に）
- それ以外 → **3秒後に自動的に QUESTION_INTRO**

---

### 6. FINISHED 状態（ゲーム終了）

**目的**: 最終結果の表示

**動作**:
- `winner` に勝者情報を設定（勝者がいない場合は null）
- 状態を FINISHED に変更して `sync_state` 送信
- 全タイマーをクリア
- プレイヤーが `restart_game` を送信すると:
  - 全プレイヤーのスコアをリセット
  - `questionCount` を 0 にリセット
  - WAITING 状態に戻る

**UI**:
- 勝者の表示（いない場合は引き分け表示）
- 最終スコアボード（全プレイヤーのスコア）
- 「もう一度プレイ」ボタン

**遷移条件**:
- `restart_game` → **WAITING**

---

## ⏱️ タイムアウト仕様

### 問題タイムアウト（READING_QUESTION 状態）

**目的**: 誰も早押しボタンを押さない場合の対応

**タイムアウト時間**:
```
完全表示時間 = 問題文の文字数 × charInterval (例: 30文字 × 100ms = 3000ms)
タイムアウト = 完全表示時間 + questionTimeout (例: 3000ms + 10000ms = 13000ms)
```

**動作**:
- タイマー開始: READING_QUESTION 状態に遷移した時
- タイマークリア: 誰かが `buzz` を送信した時
- タイムアウト発生時:
  - `lastResult = { status: "question_timeout", answer: 正解, playerId: null }`
  - RESULT 状態へ遷移
  - スコアは変動しない

### 解答タイムアウト（ANSWERING 状態）

**目的**: 解答権を得たプレイヤーが解答しない場合の対応

**タイムアウト時間**: `answerTimeout`（デフォルト: 5000ms）

**動作**:
- タイマー開始: ANSWERING 状態に遷移した時
- タイマークリア: `submit_answer` を受信した時
- タイムアウト発生時:
  - 解答プレイヤーの `wrongCount++`
  - `maxWrongAnswers` 以上なら `isDisqualified = true`
  - `lastResult = { status: "answer_timeout", answer: 正解, playerId: userId }`
  - RESULT 状態へ遷移

---

## 🎬 演出仕様

### QUESTION_INTRO の演出

**視覚効果**:
- 画面中央に「問題」を大きく表示
- フェードイン: 透明度 0 → 1（0.3秒）
- スケール: 0.8 → 1（0.3秒）
- パルスアニメーション: 拡大縮小を繰り返す

**音響効果**:
- 問題開始の効果音を再生（例: question-start.mp3）

**タイミング**:
- 表示時間: `questionIntroDuration`（デフォルト: 1500ms）

### READING_QUESTION の演出

**視覚効果**:
- 問題文を1文字ずつ表示
- カーソル点滅（タイピング風）
- タイマーのカウントダウン表示

### ANSWERING の演出

**視覚効果**:
- 早押しボタンの押下アニメーション
- 解答プレイヤーの強調表示

**音響効果**:
- 早押し音（例: buzz.mp3）

### RESULT の演出

**視覚効果**:
- 正解: 緑色の背景、◯マーク
- 不正解: 赤色の背景、×マーク
- アニメーション: フェードイン、バウンス

**音響効果**:
- 正解音（例: correct.mp3）
- 不正解音（例: wrong.mp3）

### FINISHED の演出

**視覚効果**:
- 勝者の強調表示
- 紙吹雪エフェクト（オプション）
- スコアボードのアニメーション

**音響効果**:
- ゲーム終了音（例: game-end.mp3）

---

## 🎨 UI/UX 仕様

### レイアウト

```
┌─────────────────────────────────────────┐
│  ヘッダー                               │
│  - ゲームタイトル                       │
│  - 現在の状態表示                       │
└─────────────────────────────────────────┘
┌─────────────────────────────────────────┐
│  メインエリア                           │
│  - 状態に応じた画面                     │
│  - WAITING: プレイヤーリスト + 設定     │
│  - QUESTION_INTRO: 「問題」             │
│  - READING_QUESTION: 問題文 + 早押し    │
│  - ANSWERING: 解答入力                  │
│  - RESULT: 結果表示                     │
│  - FINISHED: 最終結果                   │
└─────────────────────────────────────────┘
┌─────────────────────────────────────────┐
│  サイドバー（常時表示）                 │
│  - プレイヤーリスト                     │
│  - 各プレイヤーのスコア                 │
│  - 失格プレイヤーの表示                 │
└─────────────────────────────────────────┘
```

### 色設計

- **プライマリカラー**: `#5865F2`（Discord ブルー）
- **正解**: `#57F287`（緑）
- **不正解**: `#ED4245`（赤）
- **警告**: `#FEE75C`（黄）
- **背景**: `#2C2F33`（ダークグレー）
- **テキスト**: `#FFFFFF`（白）

### レスポンシブ対応

- Discord Activity の埋め込みサイズに最適化
- 最小幅: 800px
- 最小高さ: 600px

---

## 🔌 WebSocket 接続管理

### 接続フロー

**クライアント側**:
```typescript
// WebSocket 接続
const ws = new WebSocket(wsUrl)

ws.onopen = () => {
  // 接続直後に初期化メッセージを送信
  ws.send(JSON.stringify({
    type: "init",
    userId: auth.user.id,
    username: auth.user.username,
    avatarUrl: getAvatarUrl(auth.user)
  }))
}

ws.onmessage = (event) => {
  const message = JSON.parse(event.data)
  if (message.type === "sync_state") {
    // ゲーム状態を更新
    updateGameState(message.state)
  }
}

ws.onclose = () => {
  // 自動的に退出処理される（サーバー側で検知）
  console.log("WebSocket disconnected")
}
```

**サーバー側**:
```typescript
class GameRoom {
  // WebSocket接続ごとの情報を管理
  private connections = new Map<WebSocket, { 
    initialized: boolean
    userId?: string 
  }>()
  
  async handleWebSocketConnection(ws: WebSocket) {
    // 新しい接続を登録
    this.connections.set(ws, { initialized: false })
  }
  
  async handleMessage(ws: WebSocket, message: ClientMessage) {
    const conn = this.connections.get(ws)
    
    if (message.type === "init") {
      // プレイヤー登録（入室処理）
      this.addPlayer(message.userId, message.username, message.avatarUrl, ws)
      this.connections.set(ws, { 
        initialized: true, 
        userId: message.userId 
      })
      this.broadcastState()
      return
    }
    
    // init前は他のメッセージを拒否
    if (!conn?.initialized) {
      ws.send(JSON.stringify({ 
        type: "error", 
        message: "Not initialized" 
      }))
      return
    }
    
    // 通常のメッセージ処理...
  }
  
  async handleWebSocketClose(ws: WebSocket) {
    const conn = this.connections.get(ws)
    
    if (conn?.userId) {
      // 自動退出処理
      this.handlePlayerLeave(conn.userId)
    }
    
    this.connections.delete(ws)
  }
}
```

### 入室処理

**動作**:
1. クライアントが WebSocket 接続
2. `init` メッセージでユーザー情報を送信
3. サーバーがプレイヤーを `players` Map に登録
4. 最初の入室者が自動的にホストになる
5. 全プレイヤーに `sync_state` をブロードキャスト

**利点**:
- ✅ 明示的な join メッセージ不要
- ✅ WebSocket の状態とプレイヤーの状態が一致
- ✅ シンプルで自然な設計

### 退出処理

**動作**:
1. クライアントの WebSocket 切断を検知
2. サーバーが自動的に `handlePlayerLeave` を呼び出し
3. プレイヤーを `players` Map から削除
4. ホストが退出した場合は次のプレイヤーに昇格
5. 全プレイヤーに `sync_state` をブロードキャスト

**トリガー**:
- ブラウザを閉じる
- タブを閉じる
- ネットワーク切断
- 意図的な切断（ws.close()）

**利点**:
- ✅ 明示的な leave メッセージ不要
- ✅ 強制終了やクラッシュにも対応
- ✅ クライアント側の実装が簡潔

---

## 👥 プレイヤー管理仕様

### ホスト退出時の処理

**動作**:
```typescript
handlePlayerLeave(userId: string) {
  // プレイヤーを削除
  this.state.players.delete(userId)
  
  // ホストが退出した場合
  if (this.state.hostId === userId) {
    const remainingPlayers = Array.from(this.state.players.keys())
    
    if (remainingPlayers.length > 0) {
      // 残っているプレイヤーの最初の人を新ホストに昇格
      this.state.hostId = remainingPlayers[0]
    } else {
      // 全員退出した場合
      this.state.hostId = null
      // ゲーム状態をリセット
      this.resetGame()
    }
  }
  
  this.broadcastState()
}
```

**状態別の影響**:
- **WAITING 状態**: 新ホストが設定変更とゲーム開始可能
- **ゲーム中**: ゲームは継続、新ホストには特別な権限なし
- **全員退出**: ゲーム状態をリセット、次の入室者が新ホスト

**UI表示**:
- ホストバッジ（👑）をプレイヤー名の横に表示
- ホスト変更時は通知なし（自然に引き継がれる）

---

### 勝者判定と同点処理

**勝者判定ロジック**:
```typescript
determineWinners(): Player[] {
  const activePlayers = Array.from(this.state.players.values())
    .filter(p => !p.isDisqualified)
  
  if (activePlayers.length === 0) {
    return []  // 全員失格の場合、勝者なし
  }
  
  // 最大正答数を取得
  const maxCorrect = Math.max(...activePlayers.map(p => p.correctCount))
  
  // 最大正答数のプレイヤーを全員返す
  return activePlayers.filter(p => p.correctCount === maxCorrect)
}
```

**勝利条件のトリガー**:
1. 誰かの `correctCount` が `winScore` 以上
2. `questionCount` が `maxQuestions` 以上（問題数上限到達）
3. 全員が失格（`isDisqualified = true`）

**同点の扱い**:
- 最も多く正解したプレイヤー全員を勝者とする
- `winners` 配列に複数のプレイヤーが含まれる

**UI表示**:

単独勝者の場合:
```
🏆 優勝
[アバター] プレイヤーA
正解: 3問  誤答: 1問
```

同点の場合:
```
🏆 優勝（同点）
[アバター] プレイヤーA  正解: 3問  誤答: 1問
[アバター] プレイヤーB  正解: 3問  誤答: 2問
```

**表示順**:
- 同点の場合、誤答数の少ない順に表示（参考情報として）
- 完全に同じ成績の場合は入室順

---

## 🔐 セキュリティ仕様

### 認証

- Discord OAuth2 による認証
- トークンは backend で検証
- WebSocket 接続時に userId と username を送信

### 権限管理

- **ホスト権限**:
  - ゲーム設定の変更（WAITING 状態）
  - ゲーム開始
  - 自動的に最初に入室したプレイヤーがホスト
  - ホストが退出した場合は次のプレイヤーがホストに昇格

### 入力検証

- 解答テキスト: 最大長 100 文字
- 設定値: 妥当な範囲内（例: winScore は 1-100）

---

## 🧪 テストケース

### 基本フロー

1. プレイヤーAが入室 → ホストになる
2. プレイヤーB, Cが入室
3. ホストがゲーム開始
4. 問題が表示される
5. プレイヤーBが早押し
6. プレイヤーBが正解を入力 → 正解
7. 自動的に次の問題へ
8. 勝利条件を満たす → ゲーム終了

### エッジケース

1. **タイムアウト**: 誰も早押しせずにタイムアウト → 3秒後に次の問題
2. **解答タイムアウト**: 早押し後、時間内に解答しない → 誤答扱い
3. **失格**: 誤答数が上限に達する
4. **全員失格**: 全プレイヤーが失格 → ゲーム終了
5. **問題数上限**: 勝者が出ないまま問題数上限に達する → 最多正解者が勝利
6. **途中退出**: プレイヤーが途中で退出
7. **ホスト退出**: ホストが途中で退出 → 次のプレイヤーがホストに

---

## 📦 実装優先順位

### Phase 1: 基盤構築（MVP）
1. D1 データベースのセットアップ
2. 型定義の作成
3. Durable Object の基本実装
4. WebSocket 通信の実装
5. 基本的なゲームフロー（WAITING → READING_QUESTION → RESULT → FINISHED）

### Phase 2: ゲームロジック
6. 早押し処理
7. 解答判定
8. スコア管理
9. 勝敗判定

### Phase 3: タイムアウト処理
10. 問題タイムアウト
11. 解答タイムアウト
12. RESULT状態からの自動遷移

### Phase 4: 演出
13. QUESTION_INTRO 状態の実装
14. 問題文の段階表示
15. アニメーション
16. 効果音（オプション）

### Phase 5: UI/UX 改善
17. レスポンシブ対応
18. エラーハンドリング
19. ローディング状態
20. 再接続処理

---

## 🔧 設定デフォルト値

```typescript
const DEFAULT_SETTINGS: GameSettings = {
  winScore: 3,                     // 3問正解で勝利
  maxWrongAnswers: 3,              // 3問誤答で失格
  maxQuestions: 10,                // 最大10問出題
  questionIntroDuration: 1500,     // 1.5秒間「問題」表示
  charInterval: 100,               // 0.1秒/文字
  questionTimeout: 10000,          // 完全表示後10秒でタイムアウト
  answerTimeout: 5000,             // 5秒以内に解答
}
```

---

## 📝 TODO / 将来の拡張

- [ ] 問題のカテゴリ選択機能
- [ ] 難易度選択機能
- [ ] ランキング機能（過去の戦績保存）
- [ ] カスタム問題セットの作成
- [ ] スペクテーターモード（観戦のみ）
- [ ] リプレイ機能
- [ ] チーム戦モード
- [ ] ヒント機能

---

## 📚 参考資料

- [Discord Embedded App SDK](https://discord.com/developers/docs/activities/overview)
- [Cloudflare Durable Objects](https://developers.cloudflare.com/durable-objects/)
- [Cloudflare D1](https://developers.cloudflare.com/d1/)
- [WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket)
