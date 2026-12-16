// 입력 검사와 공통 미들웨어. 로컬 SQLite 버전(local-sqlite/server.js)과 Supabase 버전(server/index.js)이 같이 씁니다.
// 한 곳에만 두어서 두 버전의 규칙이 어긋나지 않게 합니다.

export class BadRequest extends Error {}

// 받침 유무로 조사를 고릅니다: josa('제목', '을', '를') → '제목을', josa('메모', '을', '를') → '메모를'
export function josa(word, withFinal, withoutFinal) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const hasFinal = code >= 0 && code <= 11171 && code % 28 !== 0;
  return word + (hasFinal ? withFinal : withoutFinal);
}

export const notFoundMessage = (what) => `${josa(what, '을', '를')} 찾을 수 없습니다.`;

export function id(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw new BadRequest('잘못된 번호입니다.');
  return n;
}

export function text(value, name, { max, required = false }) {
  if (value === null || value === undefined || value === '') {
    if (required) throw new BadRequest(`${josa(name, '을', '를')} 입력하세요.`);
    return null;
  }
  if (typeof value !== 'string') throw new BadRequest(`${josa(name, '은', '는')} 글자여야 합니다.`);
  const v = value.trim();
  if (required && !v) throw new BadRequest(`${josa(name, '을', '를')} 입력하세요.`);
  if (v.length > max) throw new BadRequest(`${josa(name, '은', '는')} ${max}자 이하로 입력하세요.`);
  return v || null;
}

export function date(value) {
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

export function bool(value, name) {
  if (typeof value !== 'boolean') throw new BadRequest(`${josa(name, '은', '는')} true 또는 false여야 합니다.`);
  return value;
}

export function tagNames(value) {
  if (!Array.isArray(value)) throw new BadRequest('태그는 목록이어야 합니다.');
  if (value.length > 20) throw new BadRequest('태그는 20개까지 붙일 수 있습니다.');
  const seen = new Map();
  for (const raw of value) {
    const name = text(raw, '태그', { max: 30 });
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()];
}

export function todoInput(body, { partial }) {
  if (!body || typeof body !== 'object') throw new BadRequest('요청 내용이 없습니다.');
  const out = {};
  if (!partial || 'title' in body) out.title = text(body.title, '제목', { max: 200, required: true });
  if (!partial || 'memo' in body) out.memo = text(body.memo, '메모', { max: 2000 });
  if (!partial || 'due_date' in body) out.due_date = date(body.due_date);
  if (!partial || 'tags' in body) out.tags = body.tags === undefined ? [] : tagNames(body.tags);
  if (partial && 'is_done' in body) out.is_done = bool(body.is_done, '완료 여부');
  return out;
}

export const subtaskTitle = (body) => text(body?.title, '하위 할 일', { max: 200, required: true });

export function subtaskChanges(body = {}) {
  const changes = {};
  if ('title' in body) changes.title = subtaskTitle(body);
  if ('is_done' in body) changes.is_done = bool(body.is_done, '완료 여부');
  return changes;
}

export function credentials(body) {
  const email = text(body?.email, '이메일', { max: 254, required: true });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequest('이메일 형식이 잘못되었습니다.');
  const password = body?.password;
  if (typeof password !== 'string' || password.length < 8) throw new BadRequest('비밀번호는 8자 이상이어야 합니다.');
  if (password.length > 72) throw new BadRequest('비밀번호는 72자 이하로 입력하세요.');
  return { email, password };
}

// /api 앞에 붙이는 미들웨어: API 응답은 캐시하지 않고, 다른 사이트에서 보낸 쓰기 요청은 막습니다.
export function apiGuard(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.headers.origin) {
    let host;
    try { host = new URL(req.headers.origin).host; } catch { host = null; }
    if (host !== req.headers.host) return res.status(403).json({ error: '허용되지 않은 요청입니다.' });
  }
  next();
}

// 공통 오류 응답. 처리했으면 true.
export function sendCommonError(err, res) {
  if (err instanceof BadRequest) return res.status(400).json({ error: err.message }), true;
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON 형식이 잘못되었습니다.' }), true;
  if (err.type === 'entity.too.large') return res.status(413).json({ error: '요청이 너무 큽니다.' }), true;
  return false;
}
