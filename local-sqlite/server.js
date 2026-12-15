// 로컬 SQLite 버전 서버 (1단계). 실행: npm run start:local
// 화면(public/)은 Supabase 버전과 같은 것을 씁니다. 로그인이 없는 대신 /api/auth/me가 "로컬 모드"를 알려 줍니다.
import express from 'express';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as db from './db.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1';

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public')));

class BadRequest extends Error {}

function id(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw new BadRequest('잘못된 번호입니다.');
  return n;
}

function text(value, name, { max, required = false }) {
  if (value === null || value === undefined || value === '') {
    if (required) throw new BadRequest(`${name}을(를) 입력하세요.`);
    return null;
  }
  if (typeof value !== 'string') throw new BadRequest(`${name}은(는) 글자여야 합니다.`);
  const v = value.trim();
  if (required && !v) throw new BadRequest(`${name}을(를) 입력하세요.`);
  if (v.length > max) throw new BadRequest(`${name}은(는) ${max}자 이하로 입력하세요.`);
  return v || null;
}

function date(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequest('마감일은 YYYY-MM-DD 형식이어야 합니다.');
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequest('없는 날짜입니다.');
  return value;
}

function bool(value, name) {
  if (typeof value !== 'boolean') throw new BadRequest(`${name}은(는) true 또는 false여야 합니다.`);
  return value;
}

function tagNames(value) {
  if (!Array.isArray(value)) throw new BadRequest('태그는 목록이어야 합니다.');
  if (value.length > 20) throw new BadRequest('태그는 20개까지 붙일 수 있습니다.');
  const seen = new Map();
  for (const raw of value) {
    const name = text(raw, '태그', { max: 30 });
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()];
}

function todoInput(body, { partial }) {
  if (!body || typeof body !== 'object') throw new BadRequest('요청 내용이 없습니다.');
  const out = {};
  if (!partial || 'title' in body) out.title = text(body.title, '제목', { max: 200, required: true });
  if (!partial || 'memo' in body) out.memo = text(body.memo, '메모', { max: 2000 });
  if (!partial || 'due_date' in body) out.due_date = date(body.due_date);
  if (!partial || 'tags' in body) out.tags = body.tags === undefined ? [] : tagNames(body.tags);
  if (partial && 'is_done' in body) out.is_done = bool(body.is_done, '완료 여부');
  return out;
}

const notFound = (res, what) => res.status(404).json({ error: `${what}을(를) 찾을 수 없습니다.` });

app.get('/api/auth/me', (req, res) => res.json({ mode: 'local', user: { email: '로컬 SQLite (todo.db)' } }));

app.get('/api/todos', (req, res) => {
  res.json(db.listTodos({ tagId: req.query.tag ? id(req.query.tag) : undefined }));
});
app.get('/api/todos/:id', (req, res) => {
  const todo = db.getTodo(id(req.params.id));
  todo ? res.json(todo) : notFound(res, '할 일');
});
app.post('/api/todos', (req, res) => {
  res.status(201).json(db.createTodo(todoInput(req.body, { partial: false })));
});
app.patch('/api/todos/:id', (req, res) => {
  const todo = db.updateTodo(id(req.params.id), todoInput(req.body, { partial: true }));
  todo ? res.json(todo) : notFound(res, '할 일');
});
app.delete('/api/todos/:id', (req, res) => {
  db.deleteTodo(id(req.params.id)) ? res.status(204).end() : notFound(res, '할 일');
});

app.get('/api/tags', (req, res) => res.json(db.listTags()));
app.delete('/api/tags/:id', (req, res) => {
  db.deleteTag(id(req.params.id)) ? res.status(204).end() : notFound(res, '태그');
});

app.post('/api/todos/:id/subtasks', (req, res) => {
  const title = text(req.body?.title, '하위 할 일', { max: 200, required: true });
  const sub = db.addSubtask(id(req.params.id), title);
  sub ? res.status(201).json(sub) : notFound(res, '할 일');
});
app.patch('/api/subtasks/:id', (req, res) => {
  const body = req.body || {};
  const changes = {};
  if ('title' in body) changes.title = text(body.title, '하위 할 일', { max: 200, required: true });
  if ('is_done' in body) changes.is_done = bool(body.is_done, '완료 여부');
  const sub = db.updateSubtask(id(req.params.id), changes);
  sub ? res.json(sub) : notFound(res, '하위 할 일');
});
app.delete('/api/subtasks/:id', (req, res) => {
  db.deleteSubtask(id(req.params.id)) ? res.status(204).end() : notFound(res, '하위 할 일');
});

app.use('/api', (req, res) => res.status(404).json({ error: '없는 API입니다.' }));

app.use((err, req, res, next) => {
  if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON 형식이 잘못되었습니다.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: '요청이 너무 큽니다.' });
  console.error(err);
  res.status(500).json({ error: '서버 오류가 났습니다.' });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Todo 앱 (로컬 모드): http://localhost:${PORT}  (DB: ${db.dbPath})`);
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[실행 오류] ${PORT}번 포트를 다른 프로그램이 쓰고 있습니다. 켜 둔 서버를 끄거나 PORT를 바꿔 주세요.\n`);
  } else console.error(err);
  process.exit(1);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
