// 로컬 SQLite 버전의 DB 접근 코드 (Node 기본 node:sqlite 사용). 화면 코드는 API만 부릅니다.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
export const dbPath = resolve(root, process.env.DB_PATH || 'todo.db');

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec(readFileSync(resolve(here, 'schema.sql'), 'utf8'));

function tx(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const COLS = 'id, title, memo, due_date, is_done, completed_at, created_at, updated_at';
const q = {
  todos: db.prepare(`SELECT ${COLS} FROM todos ORDER BY is_done, due_date IS NULL, due_date, id DESC`),
  todosByTag: db.prepare(`
    SELECT t.id, t.title, t.memo, t.due_date, t.is_done, t.completed_at, t.created_at, t.updated_at
      FROM todos t JOIN todo_tags x ON x.todo_id = t.id
     WHERE x.tag_id = ?
     ORDER BY t.is_done, t.due_date IS NULL, t.due_date, t.id DESC`),
  todo: db.prepare(`SELECT ${COLS} FROM todos WHERE id = ?`),
  allTodoTags: db.prepare(`
    SELECT x.todo_id, g.id, g.name, g.color
      FROM todo_tags x JOIN tags g ON g.id = x.tag_id ORDER BY g.name`),
  allSubtasks: db.prepare(`SELECT id, todo_id, title, is_done, position FROM subtasks ORDER BY position, id`),
  insertTodo: db.prepare(`INSERT INTO todos (title, memo, due_date) VALUES (?, ?, ?)`),
  deleteTodo: db.prepare(`DELETE FROM todos WHERE id = ?`),
  insertTag: db.prepare(`INSERT INTO tags (name) VALUES (?) ON CONFLICT (name) DO NOTHING`),
  tagByName: db.prepare(`SELECT id FROM tags WHERE name = ?`),
  clearTodoTags: db.prepare(`DELETE FROM todo_tags WHERE todo_id = ?`),
  linkTag: db.prepare(`INSERT OR IGNORE INTO todo_tags (todo_id, tag_id) VALUES (?, ?)`),
  tags: db.prepare(`
    SELECT g.id, g.name, g.color, COUNT(x.todo_id) AS todo_count
      FROM tags g LEFT JOIN todo_tags x ON x.tag_id = g.id
     GROUP BY g.id ORDER BY g.name`),
  deleteTag: db.prepare(`DELETE FROM tags WHERE id = ?`),
  // 어떤 할 일에도 안 붙은 태그 ("#건강 0"처럼 목록에 남지 않게)
  pruneTags: db.prepare(`DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM todo_tags)`),
  nextPosition: db.prepare(`SELECT COALESCE(MAX(position), 0) + 1 AS p FROM subtasks WHERE todo_id = ?`),
  insertSubtask: db.prepare(`INSERT INTO subtasks (todo_id, title, position) VALUES (?, ?, ?)`),
  subtask: db.prepare(`SELECT id, todo_id, title, is_done, position FROM subtasks WHERE id = ?`),
  deleteSubtask: db.prepare(`DELETE FROM subtasks WHERE id = ?`),
};

function attach(rows) {
  const ids = new Set(rows.map((r) => r.id));
  const tags = new Map();
  for (const t of q.allTodoTags.all()) {
    if (!ids.has(t.todo_id)) continue;
    if (!tags.has(t.todo_id)) tags.set(t.todo_id, []);
    tags.get(t.todo_id).push({ id: t.id, name: t.name, color: t.color });
  }
  const subs = new Map();
  for (const s of q.allSubtasks.all()) {
    if (!ids.has(s.todo_id)) continue;
    if (!subs.has(s.todo_id)) subs.set(s.todo_id, []);
    subs.get(s.todo_id).push({ ...s, is_done: !!s.is_done });
  }
  return rows.map((r) => {
    const subtasks = subs.get(r.id) || [];
    return {
      ...r,
      is_done: !!r.is_done,
      tags: tags.get(r.id) || [],
      subtasks,
      progress: { done: subtasks.filter((s) => s.is_done).length, total: subtasks.length },
    };
  });
}

function setTags(todoId, names) {
  q.clearTodoTags.run(todoId);
  for (const name of names) {
    q.insertTag.run(name);
    const { id } = q.tagByName.get(name);
    q.linkTag.run(todoId, id);
  }
  q.pruneTags.run();
}

export function listTodos({ tagId } = {}) {
  return attach(tagId ? q.todosByTag.all(tagId) : q.todos.all());
}

export function getTodo(id) {
  const row = q.todo.get(id);
  return row ? attach([row])[0] : null;
}

export function createTodo({ title, memo = null, due_date = null, tags = [] }) {
  const id = tx(() => {
    const todoId = Number(q.insertTodo.run(title, memo, due_date).lastInsertRowid);
    setTags(todoId, tags);
    return todoId;
  });
  return getTodo(id);
}

export function updateTodo(id, changes) {
  if (!q.todo.get(id)) return null;
  tx(() => {
    const fields = ['title', 'memo', 'due_date', 'is_done'].filter((f) => f in changes);
    if (fields.length) {
      const sql = `UPDATE todos SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`;
      const values = fields.map((f) => (f === 'is_done' ? (changes[f] ? 1 : 0) : changes[f]));
      db.prepare(sql).run(...values, id);
    }
    if ('tags' in changes) setTags(id, changes.tags);
  });
  return getTodo(id);
}

export function deleteTodo(id) {
  return tx(() => {
    const deleted = q.deleteTodo.run(id).changes > 0;
    if (deleted) q.pruneTags.run();
    return deleted;
  });
}
export const listTags = () => q.tags.all();
export const deleteTag = (id) => q.deleteTag.run(id).changes > 0;

export function getSubtask(id) {
  const s = q.subtask.get(id);
  return s ? { ...s, is_done: !!s.is_done } : null;
}

export function addSubtask(todoId, title) {
  if (!q.todo.get(todoId)) return null;
  const { p } = q.nextPosition.get(todoId);
  return getSubtask(Number(q.insertSubtask.run(todoId, title, p).lastInsertRowid));
}

export function updateSubtask(id, changes) {
  if (!q.subtask.get(id)) return null;
  const fields = ['title', 'is_done'].filter((f) => f in changes);
  if (fields.length) {
    const sql = `UPDATE subtasks SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`;
    const values = fields.map((f) => (f === 'is_done' ? (changes[f] ? 1 : 0) : changes[f]));
    db.prepare(sql).run(...values, id);
  }
  return getSubtask(id);
}

export const deleteSubtask = (id) => q.deleteSubtask.run(id).changes > 0;
export const close = () => db.close();
