// RLS 테스트: supabase/schema.sql을 PGlite(브라우저·Node에서 도는 Postgres)에 올리고,
// 사용자 A·B와 로그인 안 한 요청(anon)으로 서로의 데이터에 손댈 수 있는지 확인합니다.
// 실행: npm run test:rls
// RLS를 끈 상태로 돌리면(npm run test:rls-off) 실패가 나와야 정상입니다. 테스트가 RLS를 실제로 잡아내는지 확인하는 용도입니다.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const rlsOff = process.argv.includes('--no-rls');
const db = new PGlite();

// Supabase 흉내: auth 스키마, auth.uid(), anon/authenticated 역할과 기본 권한
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`);
await db.exec(schema);
await db.exec(schema); // 두 번 실행해도 되는지
if (rlsOff) {
  for (const t of ['todos', 'tags', 'todo_tags', 'subtasks']) await db.exec(`alter table public.${t} disable row level security`);
  console.log('(RLS 끈 상태로 실행: 실패가 나와야 정상)');
}

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
await db.query('insert into auth.users values ($1), ($2)', [A, B]);

let fails = 0;
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${cond ? '' : ' ' + extra}`);
  if (!cond) fails++;
};

// role: 'authenticated' + uid, 또는 'anon'
async function as(uid, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    return tx.query(sql, params);
  });
}
async function fails_(uid, sql, params) {
  try { await as(uid, sql, params); return null; } catch (e) { return e.message; }
}

try {
  // A가 할 일 만들기 (user_id 안 넣어도 자동 기록)
  const t = (await as(A, `insert into todos (title, due_date) values ('A의 이사 준비', '2026-12-20') returning *`)).rows[0];
  ok('A insert: user_id auto = A', t.user_id === A);
  await as(A, `insert into subtasks (todo_id, title, position) values ($1, '박스 사기', 1), ($1, '전입신고', 2)`, [t.id]);
  await as(A, `select public.set_todo_tags($1, array['work','Work','집'])`, [t.id]);
  ok('A tags dedup (case-insensitive)', (await as(A, 'select * from tags')).rows.length === 2);
  ok('A sees link rows', (await as(A, 'select * from todo_tags')).rows.length === 2);

  const u1 = (await as(A, `update todos set is_done = true where id = $1 returning completed_at, updated_at, created_at`, [t.id])).rows[0];
  ok('done sets completed_at', u1.completed_at !== null);
  const u2 = (await as(A, `update todos set is_done = false where id = $1 returning completed_at`, [t.id])).rows[0];
  ok('undone clears completed_at', u2.completed_at === null);

  // B는 A의 데이터에 손댈 수 없음
  ok('B select todos -> 0', (await as(B, 'select * from todos')).rows.length === 0);
  ok('B select subtasks -> 0', (await as(B, 'select * from subtasks')).rows.length === 0);
  ok('B select tags -> 0', (await as(B, 'select * from tags')).rows.length === 0);
  ok('B select todo_tags -> 0', (await as(B, 'select * from todo_tags')).rows.length === 0);
  ok('B update A todo -> 0 rows', (await as(B, `update todos set title = 'hacked' where id = $1`, [t.id])).affectedRows === 0);
  ok('B delete A todo -> 0 rows', (await as(B, `delete from todos where id = $1`, [t.id])).affectedRows === 0);
  ok('B delete A subtasks -> 0 rows', (await as(B, `delete from subtasks where todo_id = $1`, [t.id])).affectedRows === 0);
  let e = await fails_(B, `insert into todos (title, user_id) values ('x', $1)`, [A]);
  ok('B insert todo as A -> denied', e && /row-level security/.test(e), e);
  e = await fails_(B, `insert into subtasks (todo_id, title) values ($1, 'x')`, [t.id]);
  ok('B add subtask to A todo -> denied (FK)', e && /foreign key/.test(e), e);
  e = await fails_(B, `insert into subtasks (todo_id, title, user_id) values ($1, 'x', $2)`, [t.id, A]);
  ok('B add subtask as A -> denied (RLS)', e && /row-level security/.test(e), e);
  e = await fails_(B, `select public.set_todo_tags($1, array['x'])`, [t.id]);
  ok('B tag A todo via function -> denied', e && /todo not found/.test(e), e);
  const bt = (await as(B, `insert into todos (title) values ('B 것') returning id`)).rows[0];
  e = await fails_(B, `update todos set user_id = $1 where id = $2`, [A, bt.id]);
  ok('B give own todo to A -> denied', e && /row-level security/.test(e), e);
  await as(B, `select public.set_todo_tags($1, array['work'])`, [bt.id]);
  ok('B can have own "work" tag', (await as(B, 'select * from tags')).rows.length === 1);
  ok('A still sees only own', (await as(A, 'select * from todos')).rows.length === 1);
  ok('A title unchanged', (await as(A, 'select title from todos')).rows[0].title === 'A의 이사 준비');

  // 로그인 안 한 요청(anon)
  e = await fails_(null, 'select * from todos');
  ok('anon select -> permission denied', e && /permission denied/.test(e), e);
  e = await fails_(null, `insert into todos (title) values ('x')`);
  ok('anon insert -> permission denied', e && /permission denied/.test(e), e);
  e = await fails_(null, `select public.set_todo_tags(1, array['x'])`);
  ok('anon rpc -> permission denied', e && /permission denied/.test(e), e);

  // 검사 제약
  e = await fails_(A, `insert into todos (title) values ('   ')`);
  ok('blank title -> check', e && /check constraint/.test(e), e);

  // 연쇄 삭제
  await as(A, `delete from todos where id = $1`, [t.id]);
  ok('cascade subtasks', (await as(A, 'select * from subtasks')).rows.length === 0);
  ok('cascade todo_tags', (await as(A, 'select * from todo_tags')).rows.length === 0);
  ok('tags kept (DB keeps them; the app prunes empty tags)', (await as(A, 'select * from tags')).rows.length === 2);

} catch (err) {
  // RLS가 꺼져 있으면 막혀야 할 요청이 통과해서 뒤 단계가 깨질 수 있습니다. 그것도 실패로 셉니다.
  fails++;
  console.log(`FAIL (중단) ${err.message}`);
}

console.log(fails ? `RLS: ${fails} FAILED` : `RLS: ALL PASSED`);
process.exit(fails ? 1 : 0);
