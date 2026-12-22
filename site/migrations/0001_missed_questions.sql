CREATE TABLE IF NOT EXISTS missed_questions (
  day TEXT NOT NULL,
  question_hash TEXT NOT NULL,
  question TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  last_asked_at INTEGER NOT NULL,
  PRIMARY KEY (day, question_hash)
);

CREATE INDEX IF NOT EXISTS idx_missed_questions_day ON missed_questions (day);
