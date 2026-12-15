-- Todo 앱 Supabase(Postgres) 스키마
-- Supabase 대시보드 > SQL Editor에 통째로 붙여 넣고 Run 하세요. 여러 번 실행해도 됩니다.
--
-- 보안 원칙
--   * 모든 표에 RLS를 켭니다. 정책은 로그인한 사용자(authenticated)에게만 주고,
--     자기 user_id 행만 조회·추가·수정·삭제할 수 있습니다.
--   * user_id 기본값은 auth.uid()라서, 백엔드가 사용자 토큰으로 넣으면 자동으로 소유자가 기록됩니다.
--   * 하위 할 일·연결 표는 (todo_id, user_id)로 부모를 가리키는 복합 외래키를 둡니다.
--     그래서 남의 할 일 번호에 내 하위 할 일·태그를 붙일 수 없습니다.

-- ---------- 표 ----------
create table if not exists public.todos (
  id            bigint generated always as identity primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title         text not null check (length(btrim(title)) between 1 and 200),
  memo          text check (memo is null or length(memo) <= 2000),
  due_date      date,
  is_done       boolean not null default false,
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, user_id)
);
create index if not exists todos_user_order_idx on public.todos (user_id, is_done, due_date);

create table if not exists public.tags (
  id       bigint generated always as identity primary key,
  user_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name     text not null check (length(btrim(name)) between 1 and 30),
  color    text,
  unique (id, user_id)
);
create unique index if not exists tags_user_name_key on public.tags (user_id, lower(name));

create table if not exists public.todo_tags (
  todo_id  bigint not null,
  tag_id   bigint not null,
  user_id  uuid   not null default auth.uid(),
  primary key (todo_id, tag_id),
  foreign key (todo_id, user_id) references public.todos (id, user_id) on delete cascade,
  foreign key (tag_id,  user_id) references public.tags  (id, user_id) on delete cascade
);
create index if not exists todo_tags_tag_idx  on public.todo_tags (tag_id);
create index if not exists todo_tags_user_idx on public.todo_tags (user_id);

create table if not exists public.subtasks (
  id        bigint generated always as identity primary key,
  todo_id   bigint  not null,
  user_id   uuid    not null default auth.uid(),
  title     text    not null check (length(btrim(title)) between 1 and 200),
  is_done   boolean not null default false,
  position  integer not null default 0,
  foreign key (todo_id, user_id) references public.todos (id, user_id) on delete cascade
);
create index if not exists subtasks_todo_idx on public.subtasks (todo_id, position);
create index if not exists subtasks_user_idx on public.subtasks (user_id);

-- ---------- 자동 처리: 수정 시각, 완료 시각 ----------
create or replace function public.todos_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.is_done is distinct from old.is_done then
    new.completed_at := case when new.is_done then now() else null end;
  end if;
  return new;
end;
$$;

drop trigger if exists todos_before_update on public.todos;
create trigger todos_before_update
  before update on public.todos
  for each row execute function public.todos_before_update();

-- ---------- RLS ----------
alter table public.todos     enable row level security;
alter table public.tags      enable row level security;
alter table public.todo_tags enable row level security;
alter table public.subtasks  enable row level security;

-- 표마다 "자기 행만" 정책 4개(조회·추가·수정·삭제)를 만듭니다.
do $$
declare
  t text;
begin
  foreach t in array array['todos', 'tags', 'todo_tags', 'subtasks'] loop
    execute format('drop policy if exists "own rows: select" on public.%I', t);
    execute format('drop policy if exists "own rows: insert" on public.%I', t);
    execute format('drop policy if exists "own rows: update" on public.%I', t);
    execute format('drop policy if exists "own rows: delete" on public.%I', t);

    execute format($p$create policy "own rows: select" on public.%I
      for select to authenticated using ((select auth.uid()) = user_id)$p$, t);
    execute format($p$create policy "own rows: insert" on public.%I
      for insert to authenticated with check ((select auth.uid()) = user_id)$p$, t);
    execute format($p$create policy "own rows: update" on public.%I
      for update to authenticated using ((select auth.uid()) = user_id)
                                  with check ((select auth.uid()) = user_id)$p$, t);
    execute format($p$create policy "own rows: delete" on public.%I
      for delete to authenticated using ((select auth.uid()) = user_id)$p$, t);
  end loop;
end;
$$;

-- 로그인하지 않은(anon) 요청은 표에 아예 손대지 못하게 권한도 거둡니다.
revoke all on public.todos, public.tags, public.todo_tags, public.subtasks from anon;
grant select, insert, update, delete on public.todos, public.tags, public.todo_tags, public.subtasks to authenticated;

-- ---------- 태그 붙이기 (한 번에, 사용자 권한으로 실행) ----------
-- security invoker: 호출한 사용자 권한으로 돌아서 RLS가 그대로 적용됩니다.
create or replace function public.set_todo_tags(p_todo_id bigint, p_names text[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_name text;
  v_tag  bigint;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.todos where id = p_todo_id) then
    raise exception 'todo not found' using errcode = 'P0002';
  end if;

  delete from public.todo_tags where todo_id = p_todo_id;

  foreach v_name in array coalesce(p_names, '{}') loop
    v_name := btrim(v_name);
    continue when v_name = '';
    insert into public.tags (user_id, name) values (v_uid, v_name)
      on conflict (user_id, lower(name)) do nothing;
    select id into v_tag from public.tags where user_id = v_uid and lower(name) = lower(v_name);
    insert into public.todo_tags (todo_id, tag_id, user_id) values (p_todo_id, v_tag, v_uid)
      on conflict do nothing;
  end loop;
end;
$$;

revoke all on function public.set_todo_tags(bigint, text[]) from public, anon;
grant execute on function public.set_todo_tags(bigint, text[]) to authenticated;
