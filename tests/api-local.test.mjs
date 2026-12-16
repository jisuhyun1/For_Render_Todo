// 로컬 SQLite 버전 API 테스트: 임시 DB로 서버를 직접 띄워서 CRUD·태그·하위 할 일·입력 검사를 확인합니다.
// 실행: npm run test:api   (내 todo.db는 건드리지 않습니다)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'todo-test-'));
const port = 3900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['local-sqlite/server.js'], {
  cwd: new URL('..', import.meta.url),
  env: { ...process.env, PORT: String(port), DB_PATH: join(dir, 'test.db') },
  stdio: 'ignore',
});

let fails = 0;
async function call(method, path, body) {
  const r = await fetch(base + path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name} ${cond ? '' : extra}`);
  if (!cond) fails++;
}

for (let i = 0; i < 30; i++) {
  try { await fetch(base + '/api/tags'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
}

let r = await call('POST', '/api/todos', { title: '  이사 준비 ', due_date: '2026-12-20', tags: ['집', 'work', 'WORK'] });
check('create 201', r.status === 201, JSON.stringify(r));
const todo = r.body;
check('title trimmed', todo.title === '이사 준비');
check('tags dedup', todo.tags.length === 2, JSON.stringify(todo.tags));

r = await call('POST', `/api/todos/${todo.id}/subtasks`, { title: '박스 사기' });
check('subtask 201', r.status === 201);
const sub = r.body;
await call('POST', `/api/todos/${todo.id}/subtasks`, { title: '전입신고' });
r = await call('PATCH', `/api/subtasks/${sub.id}`, { is_done: true });
check('subtask done', r.body.is_done === true);

r = await call('GET', `/api/todos/${todo.id}`);
check('progress 1/2', r.body.progress.done === 1 && r.body.progress.total === 2, JSON.stringify(r.body.progress));

r = await call('POST', '/api/todos', { title: '보고서' });
const t2 = r.body;
check('no due/tags ok', r.status === 201 && t2.due_date === null && t2.tags.length === 0);

r = await call('PATCH', `/api/todos/${todo.id}`, { is_done: true });
check('done + completed_at', r.body.is_done === true && r.body.completed_at);
r = await call('PATCH', `/api/todos/${todo.id}`, { is_done: false });
check('undone clears completed_at', r.body.completed_at === null);

r = await call('GET', '/api/tags');
const work = r.body.find((g) => g.name.toLowerCase() === 'work');
r = await call('GET', `/api/todos?tag=${work.id}`);
check('filter by tag', r.body.length === 1 && r.body[0].id === todo.id);

r = await call('PATCH', `/api/todos/${t2.id}`, { tags: ['work'], due_date: '2026-12-01' });
check('patch tags/due', r.body.tags.length === 1 && r.body.due_date === '2026-12-01');
r = await call('GET', '/api/todos');
check('list order by due', r.body[0].id === t2.id, JSON.stringify(r.body.map((x) => x.id)));

for (const [name, method, path, body, code] of [
  ['empty title', 'POST', '/api/todos', { title: '   ' }, 400],
  ['bad date', 'POST', '/api/todos', { title: 'x', due_date: '2026-02-30' }, 400],
  ['bad date fmt', 'POST', '/api/todos', { title: 'x', due_date: '12/20' }, 400],
  ['tags not array', 'POST', '/api/todos', { title: 'x', tags: 'a' }, 400],
  ['is_done string', 'PATCH', `/api/todos/${todo.id}`, { is_done: 'yes' }, 400],
  ['bad json', 'POST', '/api/todos', '{oops', 400],
  ['bad id', 'GET', '/api/todos/abc', undefined, 400],
  ['missing todo', 'PATCH', '/api/todos/9999', { title: 'x' }, 404],
  ['subtask missing todo', 'POST', '/api/todos/9999/subtasks', { title: 'x' }, 404],
  ['unknown api', 'GET', '/api/nope', undefined, 404],
]) {
  r = await call(method, path, body);
  check(`${name} -> ${code}`, r.status === code, `got ${r.status} ${JSON.stringify(r.body)}`);
}

r = await call('DELETE', `/api/todos/${todo.id}`);
check('delete 204', r.status === 204);
r = await call('GET', `/api/todos/${todo.id}`);
check('deleted 404', r.status === 404);
r = await call('DELETE', `/api/subtasks/${sub.id}`);
check('subtask cascaded', r.status === 404);

r = await fetch(base + '/');
check('static served', r.status === 200);

// ---- 리뷰 반영 확인 ----
// 빈 태그 정리: 할 일을 지우거나 태그를 바꾸면 아무 할 일에도 안 붙은 태그가 사라짐
r = await call('POST', '/api/todos', { title: '물 마시기', tags: ['건강'] });
const t3 = r.body;
await call('PATCH', `/api/todos/${t3.id}`, { tags: ['운동'] });
r = await call('GET', '/api/tags');
check('tag change prunes empty tag', !r.body.some((g) => g.name === '건강'), JSON.stringify(r.body));
await call('DELETE', `/api/todos/${t3.id}`);
r = await call('GET', '/api/tags');
check('todo delete prunes empty tag', !r.body.some((g) => g.name === '운동') && r.body.every((g) => g.todo_count > 0), JSON.stringify(r.body));

// 조사: 받침에 맞게
r = await call('GET', '/api/todos/9999');
check('josa: 할 일을', r.body.error === '할 일을 찾을 수 없습니다.', r.body.error);
r = await call('PATCH', '/api/subtasks/9999', { is_done: true });
check('josa: 하위 할 일을', r.body.error === '하위 할 일을 찾을 수 없습니다.', r.body.error);
r = await call('POST', '/api/todos', { title: 'x', memo: 'm'.repeat(2001) });
check('josa: 메모는', r.body.error === '메모는 2000자 이하로 입력하세요.', r.body.error);
r = await call('POST', '/api/todos', { title: '' });
check('josa: 제목을', r.body.error === '제목을 입력하세요.', r.body.error);

// 다른 사이트에서 보낸 쓰기 요청 차단 (Supabase 버전과 같은 규칙)
r = await fetch(base + '/api/todos', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{"title":"x"}' });
check('cross-origin POST -> 403', r.status === 403);
check('no-store header', r.headers.get('cache-control') === 'no-store');

server.kill();
await new Promise((res) => server.once('exit', res));
rmSync(dir, { recursive: true, force: true });
console.log(fails ? `API: ${fails} FAILED` : 'API: ALL PASSED');
process.exit(fails ? 1 : 0);
