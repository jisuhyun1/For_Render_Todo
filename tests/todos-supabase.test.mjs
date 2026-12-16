// Supabase 버전 데이터 코드(server/todos.js) 테스트: 진짜 Supabase 대신 메모리에 표를 둔 가짜 클라이언트를 씁니다.
// 확인하는 것: 태그 바꾸기가 실패하면 제목 등도 원래대로 돌아가는지, 빈 태그가 정리되는지.
// 실행: npm run test:supabase
import * as db from '../server/todos.js';

let fails = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name} ${cond ? '' : extra}`);
  if (!cond) fails++;
};

// ---- 가짜 Supabase 클라이언트 (이 테스트에 필요한 만큼만) ----
function fakeSupabase() {
  const tables = { todos: [], tags: [], todo_tags: [], subtasks: [] };
  const seq = { todos: 0, tags: 0, subtasks: 0 };
  const state = { rpcFails: false };

  function embed(table, row, select) {
    const out = { ...row };
    if (table === 'tags' && select.includes('todo_tags')) out.todo_tags = tables.todo_tags.filter((x) => x.tag_id === row.id);
    if (table === 'todos' && select.includes('subtasks')) {
      out.subtasks = tables.subtasks.filter((s) => s.todo_id === row.id);
      out.todo_tags = tables.todo_tags.filter((x) => x.todo_id === row.id)
        .map((x) => ({ tags: tables.tags.find((t) => t.id === x.tag_id) }));
    }
    return out;
  }

  function from(table) {
    const q = { op: 'select', filters: [], select: '*', single: null, values: null };
    const b = {
      select(cols = '*') { q.select = cols; return b; },
      insert(v) { q.op = 'insert'; q.values = v; return b; },
      update(v) { q.op = 'update'; q.values = v; return b; },
      delete() { q.op = 'delete'; return b; },
      eq(col, v) { q.filters.push((r) => r[col] === v); return b; },
      in(col, vs) { q.filters.push((r) => vs.includes(r[col])); return b; },
      order() { return b; },
      limit() { return b; },
      maybeSingle() { q.single = 'maybe'; return b; },
      single() { q.single = 'one'; return b; },
      then(resolve) { resolve(exec()); },
    };
    function exec() {
      const rows = tables[table];
      const match = rows.filter((r) => q.filters.every((f) => f(r)));
      let data;
      if (q.op === 'insert') {
        const row = { id: ++seq[table], is_done: false, memo: null, due_date: null, ...q.values };
        rows.push(row);
        data = [row];
      } else if (q.op === 'update') {
        match.forEach((r) => Object.assign(r, q.values));
        data = match;
      } else if (q.op === 'delete') {
        tables[table] = rows.filter((r) => !match.includes(r));
        if (table === 'todos') tables.todo_tags = tables.todo_tags.filter((x) => !match.some((m) => m.id === x.todo_id));
        if (table === 'tags') tables.todo_tags = tables.todo_tags.filter((x) => !match.some((m) => m.id === x.tag_id));
        data = match;
      } else data = match;
      data = data.map((r) => embed(table, r, q.select));
      if (q.single) data = data[0] ?? null;
      return { data, error: null };
    }
    return b;
  }

  async function rpc(name, { p_todo_id, p_names }) {
    if (state.rpcFails) return { data: null, error: { message: 'boom', code: 'XX000' } };
    tables.todo_tags = tables.todo_tags.filter((x) => x.todo_id !== p_todo_id);
    for (const n of p_names) {
      let tag = tables.tags.find((t) => t.name.toLowerCase() === n.toLowerCase());
      if (!tag) tables.tags.push((tag = { id: ++seq.tags, name: n, color: null }));
      tables.todo_tags.push({ todo_id: p_todo_id, tag_id: tag.id });
    }
    return { data: null, error: null };
  }

  return { from, rpc, tables, state };
}

// ---- 테스트 ----
const sb = fakeSupabase();
const todo = await db.createTodo(sb, { title: '원래 제목', tags: ['건강'] });
check('create with tag', todo.title === '원래 제목' && todo.tags.length === 1);

// 1) 태그 바꾸기가 실패하면 제목·마감일도 원래대로
sb.state.rpcFails = true;
let error = null;
try {
  await db.updateTodo(sb, todo.id, { title: '바뀐 제목', due_date: '2026-12-31', tags: ['운동'] });
} catch (err) { error = err; }
sb.state.rpcFails = false;
const after = await db.getTodo(sb, todo.id);
check('update fails -> error thrown', error instanceof db.DbError);
check('update fails -> title rolled back', after.title === '원래 제목', after.title);
check('update fails -> due_date rolled back', after.due_date === null, after.due_date);
check('update fails -> tags unchanged', after.tags.map((t) => t.name).join() === '건강');

// 2) 성공하면 그대로 반영되고, 빈 태그(건강)는 정리됨
const ok = await db.updateTodo(sb, todo.id, { title: '바뀐 제목', tags: ['운동'] });
check('update ok', ok.title === '바뀐 제목' && ok.tags.map((t) => t.name).join() === '운동');
check('empty tag pruned after update', !sb.tables.tags.some((t) => t.name === '건강'));

// 3) 할 일을 지우면 그 할 일에만 붙어 있던 태그도 정리됨
await db.deleteTodo(sb, todo.id);
check('empty tag pruned after delete', sb.tables.tags.length === 0, JSON.stringify(sb.tables.tags));

// 4) 없는 할 일 수정 -> null (404)
check('missing todo -> null', (await db.updateTodo(sb, 999, { title: 'x' })) === null);

console.log(fails ? `SUPABASE: ${fails} FAILED` : 'SUPABASE: ALL PASSED');
process.exit(fails ? 1 : 0);
