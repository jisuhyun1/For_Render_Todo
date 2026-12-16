// 로컬 SQLite 버전 서버 (1단계). 실행: npm run start:local
// 화면(public/)은 Supabase 버전과 같은 것을 씁니다. 로그인이 없는 대신 /api/auth/me가 "로컬 모드"를 알려 줍니다.
import express from 'express';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as db from './db.js';
import { listenLocal } from '../server/listen.js';
import { id, todoInput, subtaskTitle, subtaskChanges, apiGuard, sendCommonError, notFoundMessage } from '../server/validate.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000; // 내 컴퓨터(localhost)에서만 접속

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public')));

app.use('/api', apiGuard); // Supabase 버전과 같은 규칙: 캐시 안 함, 다른 사이트의 쓰기 요청 차단

const notFound = (res, what) => res.status(404).json({ error: notFoundMessage(what) });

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
  const title = subtaskTitle(req.body);
  const sub = db.addSubtask(id(req.params.id), title);
  sub ? res.status(201).json(sub) : notFound(res, '할 일');
});
app.patch('/api/subtasks/:id', (req, res) => {
  const sub = db.updateSubtask(id(req.params.id), subtaskChanges(req.body || {}));
  sub ? res.json(sub) : notFound(res, '하위 할 일');
});
app.delete('/api/subtasks/:id', (req, res) => {
  db.deleteSubtask(id(req.params.id)) ? res.status(204).end() : notFound(res, '하위 할 일');
});

app.use('/api', (req, res) => res.status(404).json({ error: '없는 API입니다.' }));

app.use((err, req, res, next) => {
  if (sendCommonError(err, res)) return;
  console.error(err);
  res.status(500).json({ error: '서버 오류가 났습니다.' });
});

await listenLocal(app, PORT, { label: `Todo 앱 (로컬 모드, DB: ${db.dbPath})`, onClose: db.close });
