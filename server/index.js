import express from 'express';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { supabaseFor, appUrl } from './supabase.js';
import * as db from './todos.js';
import { startServer } from './listen.js';
import {
  id, todoInput, subtaskTitle, subtaskChanges, credentials, apiGuard, sendCommonError, notFoundMessage,
} from './validate.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000; // 내 컴퓨터(localhost)에서만 접속: listen.js

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public')));

app.use('/api', apiGuard);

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
  if (!todo) return res.status(404).json({ error: notFoundMessage('할 일') });
  res.json(todo);
});

app.post('/api/todos', requireUser, async (req, res) => {
  res.status(201).json(await db.createTodo(req.sb, todoInput(req.body, { partial: false })));
});

app.patch('/api/todos/:id', requireUser, async (req, res) => {
  const todo = await db.updateTodo(req.sb, id(req.params.id), todoInput(req.body, { partial: true }));
  if (!todo) return res.status(404).json({ error: notFoundMessage('할 일') });
  res.json(todo);
});

app.delete('/api/todos/:id', requireUser, async (req, res) => {
  if (!(await db.deleteTodo(req.sb, id(req.params.id)))) {
    return res.status(404).json({ error: notFoundMessage('할 일') });
  }
  res.status(204).end();
});

// ---------- 태그 ----------
app.get('/api/tags', requireUser, async (req, res) => {
  res.json(await db.listTags(req.sb));
});

app.delete('/api/tags/:id', requireUser, async (req, res) => {
  if (!(await db.deleteTag(req.sb, id(req.params.id)))) {
    return res.status(404).json({ error: notFoundMessage('태그') });
  }
  res.status(204).end();
});

// ---------- 하위 할 일 ----------
app.post('/api/todos/:id/subtasks', requireUser, async (req, res) => {
  const title = subtaskTitle(req.body);
  const sub = await db.addSubtask(req.sb, id(req.params.id), title);
  if (!sub) return res.status(404).json({ error: notFoundMessage('할 일') });
  res.status(201).json(sub);
});

app.patch('/api/subtasks/:id', requireUser, async (req, res) => {
  const sub = await db.updateSubtask(req.sb, id(req.params.id), subtaskChanges(req.body || {}));
  if (!sub) return res.status(404).json({ error: notFoundMessage('하위 할 일') });
  res.json(sub);
});

app.delete('/api/subtasks/:id', requireUser, async (req, res) => {
  if (!(await db.deleteSubtask(req.sb, id(req.params.id)))) {
    return res.status(404).json({ error: notFoundMessage('하위 할 일') });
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
  if (sendCommonError(err, res)) return;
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

await startServer(app, PORT, { label: 'Todo 앱 (DB: Supabase)' });
