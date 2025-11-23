-- 早押しクイズ - データベーススキーマ

-- 問題セットテーブル
CREATE TABLE IF NOT EXISTS question_sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 問題セットを追加
INSERT OR IGNORE INTO question_sets (id, name) VALUES (1, 'みんはやALL');
INSERT OR IGNORE INTO question_sets (id, name) VALUES (2, '理系');
INSERT OR IGNORE INTO question_sets (id, name) VALUES (3, '言葉');
INSERT OR IGNORE INTO question_sets (id, name) VALUES (4, '情報');

-- 問題テーブル
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_text TEXT NOT NULL,       -- 問題文
  answer TEXT NOT NULL,               -- 正解（表示用）
  answer_reading TEXT NOT NULL,       -- 正解の読み（カタカナ、ひらがな等）
  question_set_id INTEGER NOT NULL DEFAULT 1,  -- 問題セットID
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (question_set_id) REFERENCES question_sets(id)
);
