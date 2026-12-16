// 화면 코드: DB(Supabase)에 직접 접근하지 않고 백엔드 API(/api/...)만 부릅니다.
// 로그인 세션은 서버가 httpOnly 쿠키로 관리하므로, 이 코드는 토큰을 보거나 다루지 않습니다.

const state = { todos: [], tags: [], tagFilter: null, open: new Set() };

const $ = (sel, root = document) => root.querySelector(sel);
const X_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const xIcon = () => { const t = document.createElement('template'); t.innerHTML = X_ICON; return t.content.firstChild; };
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// ---------- API ----------
async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error || `요청 실패 (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function showError(message, box = $('#error')) {
  box.textContent = message;
  box.hidden = !message;
}

async function run(fn) {
  try {
    showError('');
    await fn();
  } catch (err) {
    if (err.status === 401 && !$('#app-view').hidden) {
      showAuth('로그인이 끝났어요. 다시 로그인해 주세요.');
      return;
    }
    showError(err.message);
  }
}

// 폼 제출 중에는 버튼을 막고 입력칸을 잠급니다.
// Enter를 빠르게 두 번 눌러 같은 할 일이 두 번 들어가거나, 응답을 기다리는 사이 새로 친 글자가 지워지는 것을 막습니다.
async function submitOnce(form, fn) {
  if (form.dataset.busy) return;
  form.dataset.busy = '1';
  const controls = [...form.elements];
  const before = controls.map((c) => [c.disabled, c.readOnly]);
  controls.forEach((c) => (c.type === 'submit' ? (c.disabled = true) : (c.readOnly = true)));
  try {
    await run(fn);
  } finally {
    controls.forEach((c, i) => { [c.disabled, c.readOnly] = before[i]; });
    delete form.dataset.busy;
  }
}

async function load() {
  const query = state.tagFilter ? `?tag=${state.tagFilter}` : '';
  const [todos, tags] = await Promise.all([api('GET', `/todos${query}`), api('GET', '/tags')]);
  state.todos = todos;
  state.tags = tags;
  if (state.tagFilter && !tags.some((t) => t.id === state.tagFilter)) {
    state.tagFilter = null;
    return load();
  }
  render();
}

// ---------- 도우미 ----------
const parseTags = (s) => s.split(',').map((t) => t.trim()).filter(Boolean);

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const WEEKDAYS = '일월화수목금토';

// 마감일 열: 위에 날짜, 아래에 "오늘"·"N일 지남"·"D-N". 오늘과 지난 마감에만 형광펜을 칠합니다.
// D-표시는 3일 이내만 (PRD 기준), 완료한 할 일은 날짜만.
function dueColumn(due, done) {
  const box = el('span', { className: 'due' });
  if (!due) return box;
  const days = Math.round((Date.parse(due) - Date.parse(todayStr())) / 86400000);
  const [, m, d] = due.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(due + 'T00:00:00').getDay()];
  box.append(el('span', { className: 'due-date', textContent: m + '/' + d + ' ' + weekday }));
  box.setAttribute('aria-label', '마감 ' + m + '월 ' + d + '일');
  let when = null;
  if (!done) {
    if (days < 0) { when = -days + '일 지남'; box.classList.add('marked', 'overdue'); }
    else if (days === 0) { when = '오늘'; box.classList.add('marked'); }
    else if (days <= 3) { when = 'D-' + days; box.classList.add('soon'); }
  }
  if (when) box.append(el('span', { className: 'due-when', textContent: when }));
  return box;
}

// ---------- 그리기 ----------
function render() {
  const left = state.todos.filter((t) => !t.is_done).length;
  const done = state.todos.length - left;
  $('#summary').textContent = state.todos.length ? `남은 일 ${left} · 완료 ${done}` : '';

  renderTagFilter();

  const list = $('#list');
  list.replaceChildren(...state.todos.map(renderTodo));
  $('#empty').hidden = state.todos.length > 0;
}

function renderTagFilter() {
  const nav = $('#tag-filter');
  if (!state.tags.length) return nav.replaceChildren();
  const all = el('button', { type: 'button', className: 'chip', textContent: '전체' });
  all.setAttribute('aria-pressed', String(state.tagFilter === null));
  all.onclick = () => run(() => { state.tagFilter = null; return load(); });

  const chips = state.tags.map((tag) => {
    const chip = el('button', { type: 'button', className: 'chip' },
      `#${tag.name}`, el('span', { className: 'count', textContent: tag.todo_count }));
    chip.setAttribute('aria-pressed', String(state.tagFilter === tag.id));
    chip.onclick = () => run(() => { state.tagFilter = tag.id; return load(); });

    const x = el('span', { className: 'x', title: '태그 삭제' }, xIcon());
    x.setAttribute('role', 'button');
    x.setAttribute('aria-label', `${tag.name} 태그 삭제`);
    x.onclick = (e) => {
      e.stopPropagation();
      if (!confirm(`"${tag.name}" 태그를 지울까요? 할 일은 지워지지 않아요.`)) return;
      run(async () => { await api('DELETE', `/tags/${tag.id}`); await load(); });
    };
    chip.append(x);
    return chip;
  });
  nav.replaceChildren(all, ...chips);
}

function renderTodo(todo) {
  const li = $('#todo-tpl').content.firstElementChild.cloneNode(true);
  li.classList.toggle('done', todo.is_done);

  const check = $('.todo-check', li);
  check.checked = todo.is_done;
  check.onchange = () => run(async () => {
    await api('PATCH', `/todos/${todo.id}`, { is_done: check.checked });
    await load();
  });

  $('.todo-title', li).textContent = todo.title;
  $('.due', li).replaceWith(dueColumn(todo.due_date, todo.is_done));

  const { done, total } = todo.progress;
  if (total) {
    const p = $('.progress', li);
    p.classList.toggle('all-done', done === total);
    p.textContent = '하위 ' + done + '/' + total;
  } else $('.progress', li).remove();

  const tagBox = $('.meta-tags', li);
  if (todo.tags.length) tagBox.replaceChildren(...todo.tags.map((t) => el('span', { textContent: '#' + t.name })));
  else tagBox.remove();

  const detail = $('.todo-detail', li);
  const titleBtn = $('.todo-title-btn', li);
  detail.hidden = !state.open.has(todo.id);
  titleBtn.setAttribute('aria-expanded', String(!detail.hidden));
  titleBtn.onclick = () => {
    if (state.open.has(todo.id)) state.open.delete(todo.id); else state.open.add(todo.id);
    detail.hidden = !state.open.has(todo.id);
    titleBtn.setAttribute('aria-expanded', String(!detail.hidden));
  };

  $('.todo-delete', li).onclick = () => {
    if (!confirm(`"${todo.title}" 할 일을 지울까요? 하위 할 일도 함께 지워져요.`)) return;
    run(async () => {
      await api('DELETE', `/todos/${todo.id}`);
      state.open.delete(todo.id);
      await load();
    });
  };

  // 수정
  const form = $('.edit-form', li);
  form.elements.namedItem('title').value = todo.title;
  form.elements.namedItem('memo').value = todo.memo ?? '';
  form.elements.namedItem('due_date').value = todo.due_date ?? '';
  form.elements.namedItem('tags').value = todo.tags.map((t) => t.name).join(', ');
  form.onsubmit = (e) => {
    e.preventDefault();
    submitOnce(form, async () => {
      await api('PATCH', `/todos/${todo.id}`, {
        title: form.elements.namedItem('title').value,
        memo: form.elements.namedItem('memo').value,
        due_date: form.elements.namedItem('due_date').value || null,
        tags: parseTags(form.elements.namedItem('tags').value),
      });
      await load();
    });
  };

  // 하위 할 일
  $('.sub-list', li).replaceChildren(...todo.subtasks.map((s) => {
    const box = el('input', { type: 'checkbox', className: 'sub-check', checked: s.is_done });
    box.setAttribute('aria-label', `${s.title} 완료`);
    box.onchange = () => run(async () => {
      await api('PATCH', `/subtasks/${s.id}`, { is_done: box.checked });
      await load();
    });
    const del = el('button', { type: 'button', className: 'icon-btn' }, xIcon());
    del.setAttribute('aria-label', `${s.title} 삭제`);
    del.onclick = () => run(async () => { await api('DELETE', `/subtasks/${s.id}`); await load(); });
    return el('li', { className: `sub-item${s.is_done ? ' done' : ''}` }, box, el('span', { textContent: s.title }), del);
  }));

  const subForm = $('.sub-form', li);
  subForm.onsubmit = (e) => {
    e.preventDefault();
    submitOnce(subForm, async () => {
      await api('POST', `/todos/${todo.id}/subtasks`, { title: subForm.elements.namedItem('title').value });
      await load();
      document.querySelector(`[data-id="${todo.id}"] .sub-form input`)?.focus();
    });
  };

  li.dataset.id = todo.id;
  return li;
}

// ---------- 추가 ----------
$('#add-form').onsubmit = (e) => {
  e.preventDefault();
  submitOnce(e.target, async () => {
    const title = $('#add-title');
    await api('POST', '/todos', {
      title: title.value,
      due_date: $('#add-due').value || null,
      tags: parseTags($('#add-tags').value),
    });
    e.target.reset();
    title.focus();
    await load();
  });
};

// ---------- 로그인 ----------
let signupMode = false;

function setAuthMode(signup) {
  signupMode = signup;
  $('#auth-title').textContent = signup ? '가입하기' : '로그인';
  $('#auth-submit').textContent = signup ? '가입하기' : '로그인';
  $('#auth-switch-text').textContent = signup ? '이미 계정이 있나요?' : '계정이 없나요?';
  $('#auth-switch').textContent = signup ? '로그인' : '가입하기';
  $('#auth-password').autocomplete = signup ? 'new-password' : 'current-password';
  showError('', $('#auth-error'));
}

function showAuth(info = '') {
  $('#app-view').hidden = true;
  $('#account').hidden = true;
  $('#auth-view').hidden = false;
  showError('', $('#auth-error'));
  $('#auth-info').textContent = info;
  $('#auth-info').hidden = !info;
  state.todos = [];
  state.tags = [];
  state.tagFilter = null;
  state.open.clear();
  $('#auth-email').focus();
}

async function showApp(user, { local = false } = {}) {
  $('#auth-view').hidden = true;
  $('#app-view').hidden = false;
  $('#account').hidden = false;
  $('#logout').hidden = local; // 로컬 SQLite 모드에는 로그인이 없음
  $('#user-email').textContent = local ? '이 컴퓨터에 저장 (todo.db)' : user.email;
  await run(load);
}

$('#auth-switch').onclick = () => setAuthMode(!signupMode);

$('#auth-form').onsubmit = async (e) => {
  e.preventDefault();
  const errBox = $('#auth-error');
  const submit = $('#auth-submit');
  showError('', errBox);
  $('#auth-info').hidden = true;
  submit.disabled = true;
  try {
    const body = { email: $('#auth-email').value, password: $('#auth-password').value };
    const data = await api('POST', signupMode ? '/auth/signup' : '/auth/login', body);
    $('#auth-password').value = '';
    if (data.needsConfirmation) {
      setAuthMode(false);
      $('#auth-info').textContent = '확인 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.';
      $('#auth-info').hidden = false;
      return;
    }
    await showApp(data.user);
  } catch (err) {
    showError(err.message, errBox);
  } finally {
    submit.disabled = false;
  }
};

$('#logout').onclick = async () => {
  try {
    await api('POST', '/auth/logout');
  } finally {
    showAuth();
  }
};

(async () => {
  const params = new URLSearchParams(location.search);
  if (params.has('auth_error')) history.replaceState(null, '', '/');
  try {
    const { user, mode } = await api('GET', '/auth/me');
    await showApp(user, { local: mode === 'local' });
  } catch (err) {
    showAuth(params.has('auth_error') ? '메일 인증 링크가 만료되었거나 잘못되었어요. 다시 로그인하거나 가입해 주세요.' : '');
    if (err.status !== 401) showError(err.message, $('#auth-error'));
  }
})();
