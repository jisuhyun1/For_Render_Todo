-- Todo 앱 로컬 SQLite 스키마 (1단계: 로컬 저장 버전)
-- 연결할 때마다 외래키 검사를 켜야 합니다 (SQLite 기본값은 꺼짐).
PRAGMA foreign_keys = ON;

-- 할 일
CREATE TABLE IF NOT EXISTS todos (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    title         TEXT    NOT NULL CHECK (length(trim(title)) > 0),
    memo          TEXT,
    due_date      TEXT             CHECK (due_date IS NULL OR due_date IS date(due_date)), -- 마감일 (선택)
    is_done       INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
    completed_at  TEXT,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX IF NOT EXISTS idx_todos_due_date ON todos (due_date);

-- 태그
CREATE TABLE IF NOT EXISTS tags (
    id    INTEGER PRIMARY KEY AUTOINCREMENT,
    name  TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
    color TEXT
);

-- 연결 표: 할 일 N : 태그 M
CREATE TABLE IF NOT EXISTS todo_tags (
    todo_id INTEGER NOT NULL REFERENCES todos (id) ON DELETE CASCADE,
    tag_id  INTEGER NOT NULL REFERENCES tags  (id) ON DELETE CASCADE,
    PRIMARY KEY (todo_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_todo_tags_tag ON todo_tags (tag_id);

-- 하위 할 일 (체크리스트): 할 일 1 : 하위 할 일 N
CREATE TABLE IF NOT EXISTS subtasks (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    todo_id   INTEGER NOT NULL REFERENCES todos (id) ON DELETE CASCADE,
    title     TEXT    NOT NULL CHECK (length(trim(title)) > 0),
    is_done   INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
    position  INTEGER NOT NULL DEFAULT 0   -- 보여 줄 순서
);
CREATE INDEX IF NOT EXISTS idx_subtasks_todo ON subtasks (todo_id, position);

-- 수정 시각 자동 갱신, 완료 시각 자동 기록
CREATE TRIGGER IF NOT EXISTS trg_todos_updated
AFTER UPDATE ON todos
BEGIN
    UPDATE todos SET updated_at = datetime('now', 'localtime') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_todos_completed
AFTER UPDATE OF is_done ON todos
WHEN NEW.is_done <> OLD.is_done
BEGIN
    UPDATE todos
       SET completed_at = CASE NEW.is_done WHEN 1 THEN datetime('now', 'localtime') ELSE NULL END
     WHERE id = NEW.id;
END;
