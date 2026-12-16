// 할 일·태그·하위 할 일 데이터 접근. 모든 함수는 "로그인한 사용자 토큰이 실린" Supabase 클라이언트(sb)를 받습니다.
// 소유자 확인은 Postgres RLS가 합니다: 남의 행은 아예 보이지 않으므로 "없음(404)"으로 처리됩니다.

export class DbError extends Error {
  constructor(error) {
    super(error.message);
    this.code = error.code;
    this.details = error.details;
  }
}

function check({ data, error }) {
  if (error) throw new DbError(error);
  return data;
}

const TODO_COLUMNS = `
  id, title, memo, due_date, is_done, completed_at, created_at, updated_at,
  subtasks ( id, todo_id, title, is_done, position ),
  todo_tags ( tags ( id, name, color ) )`;

function shape(row) {
  const subtasks = [...row.subtasks].sort((a, b) => a.position - b.position || a.id - b.id);
  const tags = row.todo_tags.map((x) => x.tags).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const { todo_tags, ...rest } = row;
  return {
    ...rest,
    tags,
    subtasks,
    progress: { done: subtasks.filter((s) => s.is_done).length, total: subtasks.length },
  };
}

export async function listTodos(sb, { tagId } = {}) {
  let query = sb
    .from('todos')
    .select(TODO_COLUMNS)
    .order('is_done')
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('id', { ascending: false });

  if (tagId) {
    const links = check(await sb.from('todo_tags').select('todo_id').eq('tag_id', tagId));
    if (!links.length) return [];
    query = query.in('id', links.map((l) => l.todo_id));
  }
  return check(await query).map(shape);
}

export async function getTodo(sb, id) {
  const row = check(await sb.from('todos').select(TODO_COLUMNS).eq('id', id).maybeSingle());
  return row ? shape(row) : null;
}

async function setTags(sb, todoId, names) {
  check(await sb.rpc('set_todo_tags', { p_todo_id: todoId, p_names: names }));
}

// 어떤 할 일에도 안 붙은 내 태그를 지웁니다 ("#건강 0"처럼 목록에 남지 않게).
// 뒷정리라서 실패해도 요청 자체는 성공으로 둡니다.
async function pruneTags(sb) {
  try {
    const rows = check(await sb.from('tags').select('id, todo_tags ( todo_id )'));
    const empty = rows.filter((t) => !t.todo_tags.length).map((t) => t.id);
    if (empty.length) check(await sb.from('tags').delete().in('id', empty));
  } catch (err) {
    console.error('빈 태그 정리 실패:', err.message);
  }
}

export async function createTodo(sb, { title, memo = null, due_date = null, tags = [] }) {
  // user_id는 넣지 않습니다. DB 기본값 auth.uid()가 토큰의 사용자로 채웁니다.
  const { id } = check(await sb.from('todos').insert({ title, memo, due_date }).select('id').single());
  if (tags.length) {
    try {
      await setTags(sb, id, tags);
    } catch (err) {
      await sb.from('todos').delete().eq('id', id); // 반쯤 만들어진 할 일을 남기지 않음
      await pruneTags(sb);
      throw err;
    }
  }
  return getTodo(sb, id);
}

export async function updateTodo(sb, id, changes) {
  const fields = {};
  for (const f of ['title', 'memo', 'due_date', 'is_done']) if (f in changes) fields[f] = changes[f];

  const keys = Object.keys(fields);

  // 고치기 전 값을 기억해 둡니다. 태그 바꾸기가 실패하면 제목 등을 이 값으로 되돌려서
  // "제목만 바뀐 채 오류"가 나지 않게 합니다 (createTodo가 실패하면 지우는 것과 같은 방식).
  const before = check(await sb.from('todos').select('id, title, memo, due_date, is_done').eq('id', id).maybeSingle());
  if (!before) return null;
  if (keys.length && !check(await sb.from('todos').update(fields).eq('id', id).select('id').maybeSingle())) return null;

  if ('tags' in changes) {
    try {
      await setTags(sb, id, changes.tags);
    } catch (err) {
      if (keys.length) {
        const restore = Object.fromEntries(keys.map((k) => [k, before[k]]));
        const { error } = await sb.from('todos').update(restore).eq('id', id);
        if (error) console.error('수정 되돌리기 실패:', error.message);
      }
      throw err;
    }
    await pruneTags(sb);
  }
  return getTodo(sb, id);
}

export async function deleteTodo(sb, id) {
  const deleted = check(await sb.from('todos').delete().eq('id', id).select('id')).length > 0;
  if (deleted) await pruneTags(sb);
  return deleted;
}

export async function listTags(sb) {
  const rows = check(await sb.from('tags').select('id, name, color, todo_tags ( todo_id )').order('name'));
  return rows.map(({ todo_tags, ...t }) => ({ ...t, todo_count: todo_tags.length }));
}

export async function deleteTag(sb, id) {
  return check(await sb.from('tags').delete().eq('id', id).select('id')).length > 0;
}

export async function addSubtask(sb, todoId, title) {
  const todo = check(await sb.from('todos').select('id').eq('id', todoId).maybeSingle());
  if (!todo) return null;
  const last = check(
    await sb.from('subtasks').select('position').eq('todo_id', todoId).order('position', { ascending: false }).limit(1),
  );
  const position = (last[0]?.position ?? 0) + 1;
  return check(
    await sb.from('subtasks').insert({ todo_id: todoId, title, position })
      .select('id, todo_id, title, is_done, position').single(),
  );
}

export async function updateSubtask(sb, id, changes) {
  const fields = {};
  for (const f of ['title', 'is_done']) if (f in changes) fields[f] = changes[f];
  const columns = 'id, todo_id, title, is_done, position';
  const query = Object.keys(fields).length
    ? sb.from('subtasks').update(fields).eq('id', id).select(columns)
    : sb.from('subtasks').select(columns).eq('id', id);
  return check(await query.maybeSingle());
}

export async function deleteSubtask(sb, id) {
  return check(await sb.from('subtasks').delete().eq('id', id).select('id')).length > 0;
}
