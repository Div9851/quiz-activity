-- 早押しクイズ - データベーススキーマ

-- 問題テーブル
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_text TEXT NOT NULL,       -- 問題文
  answer TEXT NOT NULL,               -- 正解
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
