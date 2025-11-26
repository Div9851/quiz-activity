/**
 * Google Sheets のシート名と問題セットIDのマッピング
 *
 * 新しいシートを追加する場合は、ここに追加してください。
 */
export const SHEET_MAPPING: Record<string, number> = {
  理系学問: 1,
  文系学問: 2,
  社会: 3,
  ライフスタイル: 4,
  "アニメ&ゲーム": 5,
  スポーツ: 6,
  芸能: 7,
  クソ問: 9999,
};

/**
 * シート名から問題セットIDを取得
 */
export function getQuestionSetId(sheetName: string): number | null {
  return SHEET_MAPPING[sheetName] ?? null;
}
