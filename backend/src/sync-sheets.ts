/**
 * Google Sheets同期処理
 * Cloudflare Workers環境でGoogle SheetsからD1データベースに同期します
 */

import type { Env } from "./types";
import { getQuestionSetId } from "./sheets-mapping";

interface QuestionRow {
  questionText: string;
  answer: string;
  answerReading: string;
}

interface SheetData {
  sheetName: string;
  questionSetId: number;
  questions: QuestionRow[];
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
      // Google Sheets API v4 を直接呼び出し
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        sheetName
      )}!A:C?key=${apiKey}`;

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
          questions.push({
            questionText: String(row[0]).trim(),
            answer: String(row[1]).trim(),
            answerReading: String(row[2]).trim(),
          });
        }
      }

      const questionSetId = getQuestionSetId(sheetName);
      if (questionSetId === null) {
        console.log(
          `Sheet "${sheetName}": Question set ID not found (skipped)`
        );
        continue;
      }

      results.push({
        sheetName,
        questionSetId,
        questions,
      });

      console.log(
        `Sheet "${sheetName}": ${questions.length} questions fetched`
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
    const batchSize = 25;
    for (let i = 0; i < sheet.questions.length; i += batchSize) {
      const batch = sheet.questions.slice(i, i + batchSize);

      // バッチINSERT文を構築
      const placeholders = batch.map(() => "(?, ?, ?, ?)").join(", ");
      const values: (string | number)[] = [];

      for (const q of batch) {
        values.push(
          q.questionText,
          q.answer,
          q.answerReading,
          sheet.questionSetId
        );
      }

      const sql = `INSERT INTO questions (question_text, answer, answer_reading, question_set_id) VALUES ${placeholders}`;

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
 * Google SheetsからD1データベースに同期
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
