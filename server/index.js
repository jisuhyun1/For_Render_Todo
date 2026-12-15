import express from 'express';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { supabaseFor, appUrl } from './supabase.js';
import * as db from './todos.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1'; // 내 컴퓨터에서만 접속

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public')));

// API 응답은 캐시하지 않고(로그인 쿠키가 실림), 다른 사이트에서 보낸 쓰기 요청은 막습니다.
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.headers.origin) {
    let host;
    try { host = new URL(req.headers.origin).host; } catch { host = null; }
    if (host !== req.headers.host) return res.status(403).json({ error: '허용되지 않은 요청입니다.' });
  }
  next();
});

// ---------- 입력 검사 ----------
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
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new BadRequest('없는 날짜입니다.');
  }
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

function credentials(body) {
  const email = text(body?.email, '이메일', { max: 254, required: true });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequest('이메일 형식이 잘못되었습니다.');
  const password = body?.password;
  if (typeof password !== 'string' || password.length < 8) throw new BadRequest('비밀번호는 8자 이상이어야 합니다.');
  if (password.length > 72) throw new BadRequest('비밀번호는 72자 이하로 입력하세요.');
  return { email, password };
}

// ---------- 로그인 (Supabase Auth) ----------
const AUTH_MESSAGES = {
  invalid_credentials: [401, '이메일 또는 비밀번호가 틀렸습니다.'],
  email_not_confirmed: [403, '이메일 인증을 먼저 마쳐 주세요. 받은 메일의 링크를 눌러 주세요.'],
  user_already_exists: [409, '이미 가입된 이메일입니다.'],
  email_exists: [409, '이미 가입된 이메일입니다.'],
  weak_password: [400, '비밀번호가 너무 약합니다.'],
  email_address_invalid: [400, '사용할 수 없는 이메일 주소입니다.'],
  signup_disabled: [403, '지금은 가입할 수 없습니다.'],
  over_email_send_rate_limit: [429, '메일 발송 한도를 넘었습니다. 잠시 뒤 다시 해 주세요.'],
  over_request_rate_limit: [429, '요청이 너무 많습니다. 잠시 뒤 다시 해 주세요.'],
};

function authError(res, error) {
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) {
    console.error('auth fetch error:', error.message);
    return res.status(502).json({ error: '로그인 서버(Supabase)에 연결할 수 없습니다.' });
  }
  const [status, message] = AUTH_MESSAGES[error.code] ?? [400, '로그인 처리 중 문제가 생겼습니다.'];
  if (!AUTH_MESSAGES[error.code]) console.error('auth error:', error.code, error.message);
  return res.status(status).json({ error: message });
}

app.post('/api/auth/signup', async (req, res) => {
  const { email, password } = credentials(req.body);
  const sb = supabaseFor(req, res);
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${appUrl}/auth/callback` },
  });
  if (error) return authError(res, error);
  if (data.session) return res.status(201).json({ user: { email: data.user.email } });
  res.status(201).json({ needsConfirmation: true });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = credentials(req.body);
  const sb = supabaseFor(req, res);
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return authError(res, error);
  res.json({ user: { email: data.user.email } });
});

app.post('/api/auth/logout', async (req, res) => {
  await supabaseFor(req, res).auth.signOut();
  res.status(204).end();
});

app.get('/api/auth/me', async (req, res) => {
  const { data } = await supabaseFor(req, res).auth.getUser();
  if (!data.user) return res.status(401).json({ error: '로그인이 필요합니다.' });
  res.json({ user: { email: data.user.email } });
});

// 가입 확인 메일의 링크가 돌아오는 곳
app.get('/auth/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : null;
  if (code) {
    const { error } = await supabaseFor(req, res).auth.exchangeCodeForSession(code);
    if (!error) return res.redirect(303, '/');
    console.error('auth callback error:', error.code, error.message);
  }
  res.redirect(303, '/?auth_error=1');
});

// 여기부터는 로그인한 사용자만. 토큰을 서버에서 확인하고, 그 사용자 토큰이 실린 클라이언트를 붙입니다.
async function requireUser(req, res, next) {
  const sb = supabaseFor(req, res);
  const { data } = await sb.auth.getUser();
  if (!data.user) return res.status(401).json({ error: '로그인이 필요합니다.' });
  req.sb = sb;
  next();
}

// ---------- 할 일 ----------
app.get('/api/todos', requireUser, async (req, res) => {
  const tagId = req.query.tag ? id(req.query.tag) : undefined;
  res.json(await db.listTodos(req.sb, { tagId }));
});

app.get('/api/todos/:id', requireUser, async (req, res) => {
  const todo = await db.getTodo(req.sb, id(req.params.id));
  if (!todo) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.json(todo);
});

app.post('/api/todos', requireUser, async (req, res) => {
  res.status(201).json(await db.createTodo(req.sb, todoInput(req.body, { partial: false })));
});

app.patch('/api/todos/:id', requireUser, async (req, res) => {
  const todo = await db.updateTodo(req.sb, id(req.params.id), todoInput(req.body, { partial: true }));
  if (!todo) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.json(todo);
});

app.delete('/api/todos/:id', requireUser, async (req, res) => {
  if (!(await db.deleteTodo(req.sb, id(req.params.id)))) {
    return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  }
  res.status(204).end();
});

// ---------- 태그 ----------
app.get('/api/tags', requireUser, async (req, res) => {
  res.json(await db.listTags(req.sb));
});

app.delete('/api/tags/:id', requireUser, async (req, res) => {
  if (!(await db.deleteTag(req.sb, id(req.params.id)))) {
    return res.status(404).json({ error: '태그를 찾을 수 없습니다.' });
  }
  res.status(204).end();
});

// ---------- 하위 할 일 ----------
app.post('/api/todos/:id/subtasks', requireUser, async (req, res) => {
  const title = text(req.body?.title, '하위 할 일', { max: 200, required: true });
  const sub = await db.addSubtask(req.sb, id(req.params.id), title);
  if (!sub) return res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
  res.status(201).json(sub);
});

app.patch('/api/subtasks/:id', requireUser, async (req, res) => {
  const body = req.body || {};
  const changes = {};
  if ('title' in body) changes.title = text(body.title, '하위 할 일', { max: 200, required: true });
  if ('is_done' in body) changes.is_done = bool(body.is_done, '완료 여부');
  const sub = await db.updateSubtask(req.sb, id(req.params.id), changes);
  if (!sub) return res.status(404).json({ error: '하위 할 일을 찾을 수 없습니다.' });
  res.json(sub);
});

app.delete('/api/subtasks/:id', requireUser, async (req, res) => {
  if (!(await db.deleteSubtask(req.sb, id(req.params.id)))) {
    return res.status(404).json({ error: '하위 할 일을 찾을 수 없습니다.' });
  }
  res.status(204).end();
});

// ---------- 오류 처리 ----------
app.use('/api', (req, res) => res.status(404).json({ error: '없는 API입니다.' }));

const DB_ERRORS = {
  '23514': [400, '입력값이 규칙에 맞지 않습니다.'],      // check 제약
  '22P02': [400, '입력값 형식이 잘못되었습니다.'],
  '22007': [400, '날짜 형식이 잘못되었습니다.'],
  '22008': [400, '없는 날짜입니다.'],
  '23503': [404, '연결할 대상을 찾을 수 없습니다.'],     // 남의 할 일에 붙이려 한 경우 포함
  '23505': [409, '이미 있는 항목입니다.'],
  'P0002': [404, '할 일을 찾을 수 없습니다.'],
  '42501': [403, '권한이 없습니다.'],                   // RLS 거부
};

app.use((err, req, res, next) => {
  if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON 형식이 잘못되었습니다.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: '요청이 너무 큽니다.' });
  if (err instanceof db.DbError && DB_ERRORS[err.code]) {
    const [status, message] = DB_ERRORS[err.code];
    return res.status(status).json({ error: message });
  }
  console.error(err);
  if (err instanceof db.DbError && /fetch failed/i.test(err.message)) {
    return res.status(502).json({ error: '데이터베이스(Supabase)에 연결할 수 없습니다.' });
  }
  res.status(500).json({ error: '서버 오류가 났습니다.' });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Todo 앱: http://localhost:${PORT}  (DB: Supabase)`);
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[실행 오류] ${PORT}번 포트를 다른 프로그램이 쓰고 있습니다. 이미 켜 둔 서버를 끄거나 .env의 PORT를 바꿔 주세요.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
