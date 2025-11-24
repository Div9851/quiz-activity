/**
 * Google Sheets のシート名と問題セットIDのマッピング
 *
 * 新しいシートを追加する場合は、ここに追加してください。
 */
export const SHEET_MAPPING: Record<string, number> = {
  // みんはやALL: 1, // 同期対象としない
  理系: 2,
  言葉: 3,
  情報: 4,
  クソ問: 9999,
};

/**
 * シート名から問題セットIDを取得
 */
export function getQuestionSetId(sheetName: string): number | null {
  return SHEET_MAPPING[sheetName] ?? null;
}

/**
 * すべての対象シート名を取得
 */
export function getAllSheetNames(): string[] {
  return Object.keys(SHEET_MAPPING);
}
