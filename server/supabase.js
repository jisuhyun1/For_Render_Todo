// Supabase 접속은 이 파일에서만 만듭니다. 화면(public/)은 Supabase를 모릅니다.
//
// * 쓰는 키: publishable(또는 예전 이름 anon) 키뿐. RLS를 우회하는 secret/service_role 키는 받지 않습니다.
// * 요청마다 새 클라이언트를 만들고, 로그인 세션은 httpOnly 쿠키에 둡니다(@supabase/ssr).
//   그래서 DB 요청에는 "그 사용자"의 토큰이 실리고, Postgres RLS가 그대로 적용됩니다.
import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';

const rawUrl = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
// 가입 확인 메일의 링크가 돌아올 주소. 배포하면 공개 주소여야 합니다.
// APP_URL이 없으면 Render가 넣어 주는 RENDER_EXTERNAL_URL(https://…onrender.com)을, 그것도 없으면 localhost를 씁니다.
export const appUrl = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 3000}`)
  .replace(/\/+$/, '');

function fail(message) {
  console.error(`\n[설정 오류] ${message}\n.env.example을 참고해 .env를 채워 주세요.\n`);
  process.exit(1);
}

function isServiceRoleKey(k) {
  if (k.startsWith('sb_secret_')) return true;
  const parts = k.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

if (!rawUrl || !key) fail('SUPABASE_URL과 SUPABASE_PUBLISHABLE_KEY가 필요합니다.');
let url;
try {
  // 'https://xxx.supabase.co/rest/v1/'처럼 뒤에 경로가 붙어 와도 프로젝트 주소만 씁니다.
  url = new URL(rawUrl).origin;
} catch {
  fail('SUPABASE_URL 형식이 잘못되었습니다. 예: https://abcdefgh.supabase.co');
}
if (url.includes('YOUR-PROJECT-REF')) fail('SUPABASE_URL을 내 프로젝트 주소로 바꿔 주세요.');
if (isServiceRoleKey(key)) {
  fail('secret(service_role) 키는 RLS를 우회하므로 쓰지 않습니다. publishable(anon) 키를 넣어 주세요.');
}

const secureCookies = appUrl.startsWith('https://');

export function supabaseFor(req, res) {
  return createServerClient(url, key, {
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/' },
    cookies: {
      getAll() {
        return parseCookieHeader(req.headers.cookie ?? '').map(({ name, value }) => ({ name, value: value ?? '' }));
      },
      setAll(cookiesToSet, headers = {}) {
        if (res.headersSent) return;
        for (const { name, value, options } of cookiesToSet) {
          res.appendHeader('Set-Cookie', serializeCookieHeader(name, value, options));
        }
        for (const [h, v] of Object.entries(headers)) res.setHeader(h, v);
      },
    },
  });
}
