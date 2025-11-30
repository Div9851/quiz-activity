/**
 * Google Sheets同期処理
 * Cloudflare Workers環境でGoogle SheetsからD1データベースに同期します
 */

import type { Env } from "./types";
import { getQuestionSetId, SHEET_MAPPING } from "./sheets-mapping";

interface QuestionRow {
  questionText: string;
  answer: string;
  answerReading: string;
  wrongAnswers?: string; // カンマ区切りの誤答選択肢（オプション）
}

interface SheetData {
  sheetName: string;
  questionSetId: number;
  questions: QuestionRow[];
  dataHash: string; // シートデータのSHA-256ハッシュ値
}

interface SyncResult {
  success: boolean;
  message: string;
  stats?: {
    sheetsProcessed: number;
    totalQuestions: number;
    details: Array<{
      sheetName: string;
      questionSetId: number;
      questionCount: number;
    }>;
  };
  error?: string;
}

/**
 * Google Sheets API v4 レスポンス型
 */
interface GoogleSheetsResponse {
  range: string;
  majorDimension: string;
  values?: string[][];
}

/**
 * Google Sheetsからデータを取得
 */
async function fetchSheetsData(
  apiKey: string,
  spreadsheetId: string,
  targetSheetNames: string[]
): Promise<SheetData[]> {
  const results: SheetData[] = [];

  for (const sheetName of targetSheetNames) {
    try {
      // Google Sheets API v4 を直接呼び出し（D列まで取得）
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        sheetName
      )}!A:D?key=${apiKey}`;

      const response = await fetch(url);

      if (!response.ok) {
        const errorText = await response.text();
        console.error(
          `Sheet "${sheetName}": API error (${response.status}) - ${errorText}`
        );
        continue;
      }

      const data: GoogleSheetsResponse = await response.json();
      const rows = data.values || [];

      if (rows.length <= 1) {
        console.log(`Sheet "${sheetName}": No data found (skipped)`);
        continue;
      }

      // ヘッダー行をスキップ
      const dataRows = rows.slice(1);
      const questions: QuestionRow[] = [];

      for (const row of dataRows) {
        // 3列すべてが存在し、空でないことを確認
        if (row.length >= 3 && row[0] && row[1] && row[2]) {
          const question: QuestionRow = {
            questionText: String(row[0]).trim(),
            answer: String(row[1]).trim(),
            answerReading: String(row[2]).trim(),
          };

          // D列（誤答選択肢）がある場合は追加
          if (row.length >= 4 && row[3] && String(row[3]).trim()) {
            question.wrongAnswers = String(row[3]).trim();
          }

          questions.push(question);
        }
      }

      const questionSetId = getQuestionSetId(sheetName);
      if (questionSetId === null) {
        console.log(
          `Sheet "${sheetName}": Question set ID not found (skipped)`
        );
        continue;
      }

      // データのハッシュ値を計算
      const dataHash = await calculateDataHash(rows);

      results.push({
        sheetName,
        questionSetId,
        questions,
        dataHash,
      });

      console.log(
        `Sheet "${sheetName}": ${
          questions.length
        } questions fetched (hash: ${dataHash.substring(0, 16)}...)`
      );
    } catch (error) {
      console.error(
        `Sheet "${sheetName}": Error - ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  return results;
}

/**
 * D1データベースに同期（洗い替え）
 */
async function syncToD1(
  db: D1Database,
  sheetsData: SheetData[]
): Promise<void> {
  // 今回同期する対象のIDのみを削除
  const targetIds = sheetsData.map((sheet) => sheet.questionSetId);

  if (targetIds.length > 0) {
    // 外部キー制約のため、questions → question_sets の順で削除
    const placeholders = targetIds.map(() => "?").join(",");

    console.log(
      `Deleting questions for question_set_ids: ${targetIds.join(", ")}...`
    );
    await db
      .prepare(
        `DELETE FROM questions WHERE question_set_id IN (${placeholders})`
      )
      .bind(...targetIds)
      .run();

    console.log(`Deleting question_sets for ids: ${targetIds.join(", ")}...`);
    await db
      .prepare(`DELETE FROM question_sets WHERE id IN (${placeholders})`)
      .bind(...targetIds)
      .run();
  }

  // question_setsを再作成（SHEET_MAPPINGから生成）
  console.log("Recreating question_sets...");
  const questionSetIds = new Set<number>();
  const questionSetMap = new Map<number, string>();

  for (const sheet of sheetsData) {
    questionSetIds.add(sheet.questionSetId);
    questionSetMap.set(sheet.questionSetId, sheet.sheetName);
  }

  // question_setsを挿入
  for (const [id, name] of questionSetMap.entries()) {
    await db
      .prepare("INSERT INTO question_sets (id, name) VALUES (?, ?)")
      .bind(id, name)
      .run();
    console.log(`Created question_set: id=${id}, name="${name}"`);
  }

  // questionsを挿入
  for (const sheet of sheetsData) {
    // 新しいデータを挿入（バッチ処理）
    const batchSize = 20;
    for (let i = 0; i < sheet.questions.length; i += batchSize) {
      const batch = sheet.questions.slice(i, i + batchSize);

      // バッチINSERT文を構築
      const placeholders = batch.map(() => "(?, ?, ?, ?, ?)").join(", ");
      const values: (string | number | null)[] = [];

      for (const q of batch) {
        values.push(
          q.questionText,
          q.answer,
          q.answerReading,
          q.wrongAnswers || null,
          sheet.questionSetId
        );
      }

      const sql = `INSERT INTO questions (question_text, answer, answer_reading, wrong_answers, question_set_id) VALUES ${placeholders}`;

      await db
        .prepare(sql)
        .bind(...values)
        .run();
    }

    console.log(
      `Sheet "${sheet.sheetName}": ${sheet.questions.length} questions synced`
    );
  }
}

/**
 * シート同期履歴型
 */
interface SheetSyncHistory {
  sheet_name: string;
  data_hash: string;
  last_synced_at: string;
}

/**
 * シートデータのSHA-256ハッシュ値を計算
 */
async function calculateDataHash(rows: string[][]): Promise<string> {
  // データをJSON文字列化（安定したシリアライゼーション）
  const dataString = JSON.stringify(rows);

  // UTF-8エンコード
  const encoder = new TextEncoder();
  const data = encoder.encode(dataString);

  // SHA-256ハッシュ計算
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);

  // 16進数文字列に変換
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return hashHex;
}

/**
 * 各シートのデータを取得してハッシュ値を計算
 */
async function fetchSheetHashes(
  apiKey: string,
  spreadsheetId: string,
  sheetNames: string[]
): Promise<Map<string, string>> {
  const sheetHashes = new Map<string, string>();

  for (const sheetName of sheetNames) {
    try {
      // シートデータを取得（D列まで取得）
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        sheetName
      )}!A:D?key=${apiKey}`;

      const response = await fetch(url);

      if (!response.ok) {
        console.error(
          `Sheet "${sheetName}": Failed to fetch for hash calculation (${response.status})`
        );
        continue;
      }

      const data: GoogleSheetsResponse = await response.json();
      const rows = data.values || [];

      // データのハッシュ値を計算
      const hash = await calculateDataHash(rows);
      sheetHashes.set(sheetName, hash);

      console.log(
        `Sheet "${sheetName}": Hash calculated - ${hash.substring(0, 16)}...`
      );
    } catch (error) {
      console.error(
        `Sheet "${sheetName}": Error calculating hash - ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  return sheetHashes;
}

/**
 * D1から前回の同期履歴を取得
 */
async function getSyncHistory(
  db: D1Database
): Promise<Map<string, SheetSyncHistory>> {
  const result = await db
    .prepare("SELECT * FROM sheet_sync_history")
    .all<SheetSyncHistory>();

  const history = new Map<string, SheetSyncHistory>();

  for (const row of result.results) {
    history.set(row.sheet_name, row);
  }

  return history;
}

/**
 * 同期が必要なシートを判定（データハッシュベース）
 */
async function determineSheetsToSync(
  db: D1Database,
  apiKey: string,
  spreadsheetId: string
): Promise<string[]> {
  // SHEET_MAPPINGに定義されている全シート名を取得
  const allSheetNames = Object.keys(SHEET_MAPPING);

  // 各シートのデータハッシュを取得
  const sheetHashes = await fetchSheetHashes(
    apiKey,
    spreadsheetId,
    allSheetNames
  );

  // 前回の同期履歴を取得
  const syncHistory = await getSyncHistory(db);

  const sheetsToSync: string[] = [];

  for (const sheetName of allSheetNames) {
    const currentHash = sheetHashes.get(sheetName);

    if (!currentHash) {
      console.log(`Sheet "${sheetName}": Failed to calculate hash (skipped)`);
      continue;
    }

    const history = syncHistory.get(sheetName);

    if (!history) {
      // 初回同期
      console.log(`Sheet "${sheetName}": First sync (will sync)`);
      sheetsToSync.push(sheetName);
    } else {
      // 前回のハッシュ値と比較
      if (currentHash !== history.data_hash) {
        console.log(
          `Sheet "${sheetName}": Data changed (hash mismatch, will sync)`
        );
        sheetsToSync.push(sheetName);
      } else {
        console.log(`Sheet "${sheetName}": No changes detected (skipped)`);
      }
    }
  }

  return sheetsToSync;
}

/**
 * 同期履歴を更新（SheetDataのハッシュ値を使用）
 */
async function updateSyncHistory(
  db: D1Database,
  sheetsData: SheetData[]
): Promise<void> {
  const currentTime = new Date().toISOString();

  for (const sheet of sheetsData) {
    // UPSERT (INSERT OR REPLACE)
    await db
      .prepare(
        `INSERT OR REPLACE INTO sheet_sync_history (sheet_name, data_hash, last_synced_at) VALUES (?, ?, ?)`
      )
      .bind(sheet.sheetName, sheet.dataHash, currentTime)
      .run();

    console.log(
      `Updated sync history for sheet "${
        sheet.sheetName
      }" (hash: ${sheet.dataHash.substring(0, 16)}...)`
    );
  }
}

/**
 * Google SheetsからD1データベースに同期（シート名指定版）
 */
export async function syncSheetsToD1(
  env: Env,
  targetSheetNames: string[]
): Promise<SyncResult> {
  try {
    // 環境変数の検証
    if (!env.GOOGLE_SHEETS_API_KEY || !env.GOOGLE_SPREADSHEET_ID) {
      return {
        success: false,
        message: "Missing required environment variables",
        error: "GOOGLE_SHEETS_API_KEY and GOOGLE_SPREADSHEET_ID must be set",
      };
    }

    console.log("Starting Google Sheets sync...");

    // Google Sheetsからデータ取得
    const sheetsData = await fetchSheetsData(
      env.GOOGLE_SHEETS_API_KEY,
      env.GOOGLE_SPREADSHEET_ID,
      targetSheetNames
    );

    if (sheetsData.length === 0) {
      return {
        success: false,
        message: "No data to sync",
        error: "No valid sheets found with data",
      };
    }

    // D1データベースに同期
    await syncToD1(env.DB, sheetsData);

    // 同期履歴を更新
    await updateSyncHistory(env.DB, sheetsData);

    // 統計情報を作成
    const totalQuestions = sheetsData.reduce(
      (sum, sheet) => sum + sheet.questions.length,
      0
    );

    const details = sheetsData.map((sheet) => ({
      sheetName: sheet.sheetName,
      questionSetId: sheet.questionSetId,
      questionCount: sheet.questions.length,
    }));

    console.log("Sync completed successfully");

    return {
      success: true,
      message: "Successfully synced questions from Google Sheets to D1",
      stats: {
        sheetsProcessed: sheetsData.length,
        totalQuestions,
        details,
      },
    };
  } catch (error) {
    console.error("Sync failed:", error);
    return {
      success: false,
      message: "Sync failed",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Google SheetsからD1データベースに同期（自動差分検出版）
 * 前回の同期から変更があったシートのみを自動的に同期します
 */
export async function syncSheetsToD1Auto(env: Env): Promise<SyncResult> {
  try {
    // 環境変数の検証
    if (!env.GOOGLE_SHEETS_API_KEY || !env.GOOGLE_SPREADSHEET_ID) {
      return {
        success: false,
        message: "Missing required environment variables",
        error: "GOOGLE_SHEETS_API_KEY and GOOGLE_SPREADSHEET_ID must be set",
      };
    }

    console.log("Starting auto-differential Google Sheets sync...");

    // 同期が必要なシートを判定
    const sheetsToSync = await determineSheetsToSync(
      env.DB,
      env.GOOGLE_SHEETS_API_KEY,
      env.GOOGLE_SPREADSHEET_ID
    );

    if (sheetsToSync.length === 0) {
      return {
        success: true,
        message: "No sheets to sync (all sheets are up to date)",
        stats: {
          sheetsProcessed: 0,
          totalQuestions: 0,
          details: [],
        },
      };
    }

    console.log(`Sheets to sync: ${sheetsToSync.join(", ")}`);

    // 指定されたシートを同期
    return await syncSheetsToD1(env, sheetsToSync);
  } catch (error) {
    console.error("Auto-differential sync failed:", error);
    return {
      success: false,
      message: "Auto-differential sync failed",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
