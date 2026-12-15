# Todo 앱 — 로컬 SQLite에서 Supabase로

할 일을 추가·완료·수정·삭제하고, **마감일**, **태그**(N:M), **하위 할 일 체크리스트**(1:N)를 관리하는 Todo 앱입니다.
처음에는 내 컴퓨터의 SQLite 파일(`todo.db`)에 저장했고, 이후 무료 클라우드 DB인 **Supabase**로 전환했습니다.
Supabase 버전은 로그인(Supabase Auth)과 RLS(행 수준 보안)로 자기 할 일만 다룰 수 있습니다.

- 기획서: [PRD.md](PRD.md)
- 화면: 아래 [작동 화면](#작동-화면)
- 확인 기록: 아래 [확인 기록](#확인-기록)

## 기능

| 기능 | 내용 |
|---|---|
| CRUD | 할 일 추가, 목록, 완료 표시와 되돌리기, 수정(제목·메모·마감일·태그), 삭제 |
| 마감일 | "D-2", "오늘", "1일 지남"으로 표시하고, 마감이 가까운 순으로 정렬 |
| 태그 | 할 일 하나에 태그 여러 개. 태그를 누르면 그 태그의 할 일만 보기 |
| 하위 할 일 | 할 일 아래 체크리스트, "1/3 완료" 진행도 표시 |
| 로그인 (Supabase) | 이메일과 비밀번호로 가입·로그인·로그아웃. 가입 확인 메일 지원 |

## 작동 화면

### 1단계: 로컬 SQLite (`npm run start:local`)

| 목록 | 추가 | 완료·삭제 | 서버를 껐다 켠 뒤 |
|---|---|---|---|
| <img src="screenshots/local-1-list.jpg" width="190" alt="로컬 목록"> | <img src="screenshots/local-2-create.jpg" width="190" alt="로컬 추가"> | <img src="screenshots/local-3-complete-delete.jpg" width="190" alt="로컬 완료와 삭제"> | <img src="screenshots/local-4-after-restart.jpg" width="190" alt="로컬 재시작 후"> |
| 할 일 2개 | "장보기" 추가 (마감·태그) | "러닝하기" 완료, "장보기" 삭제 | 완료와 삭제가 그대로 남음 |

### 2단계: Supabase (`npm start`)

| 목록 (로그인 후) | 추가 | 완료·삭제 | 서버를 껐다 켠 뒤 |
|---|---|---|---|
| <img src="screenshots/supabase-1-list.jpg" width="190" alt="Supabase 목록"> | <img src="screenshots/supabase-2-create.jpg" width="190" alt="Supabase 추가"> | <img src="screenshots/supabase-3-complete-delete.jpg" width="190" alt="Supabase 완료와 삭제"> | <img src="screenshots/supabase-4-after-restart.jpg" width="190" alt="Supabase 재시작 후"> |
| 할 일 1개 | 2개 추가 | "물 2L 마시기" 완료, "장보기" 삭제 | 완료와 삭제가 그대로 남음 |

캡처를 찍기 전에 화면의 로그인 이메일만 "(이메일 가림)"으로 바꿔 가렸습니다.

### Supabase 대시보드

| Table Editor: `todos` 행과 소유자 | Table Editor: 제목 | Policies: RLS와 정책 |
|---|---|---|
| <img src="screenshots/supabase-5-table-owner.png" width="250" alt="todos 표 user_id"> | <img src="screenshots/supabase-6-table-title.png" width="250" alt="todos 표 title"> | <img src="screenshots/supabase-7-rls-policies.jpg" width="190" alt="todos RLS 정책"> |
| 앱에서 넣은 행이 쌓이고 `user_id`가 기록됨. "4 RLS policies" 표시 | 같은 행의 제목 (러닝하기, 물 2L 마시기) | `todos`에 "Disable RLS" 버튼(= RLS 켜짐)과 정책 4개 |

## 확인 기록

- **로컬 저장**: 2026-12-16, 로컬 SQLite 모드에서 할 일 추가, 완료, 삭제를 했고, 서버를 끈 뒤(접속 거부 확인) 다시 켜도 그대로 남았습니다. 위 캡처 1단계.
- **Supabase 저장**: 2026-12-16, Supabase 모드에서 로그인 후 할 일 추가, 완료, 삭제를 했고, 서버를 끈 뒤 다시 켜도 그대로 남았습니다. 위 캡처 2단계.
- **클라우드 전환**: 2026-12-16, 저장소를 SQLite에서 Supabase(Postgres)로 바꾸고, 대시보드 Table Editor의 `todos` 표에 앱에서 넣은 행이 쌓이며 `user_id`가 가입 계정 UID와 같은 것을 확인했습니다.
- **RLS 확인**: 2026-12-16, 대시보드 Policies에서 `todos`·`tags`·`todo_tags`·`subtasks` 모두 RLS가 켜져 있고 `authenticated`용 정책 4개(select·insert·update·delete)가 있는 것을 확인했습니다. 로그인하지 않은 요청은 실제 Supabase에서 `permission denied`로 거부됐습니다.
- **RLS 테스트**: 사용자 2명을 흉내 낸 Postgres(PGlite) 테스트 27개가 통과했습니다. 남의 할 일 조회·수정·삭제, 남의 할 일에 하위 할 일 붙이기, 소유자 바꾸기가 모두 막혔습니다. RLS를 끄면 9개가 실패하는 것도 확인했습니다.

## 구조

```
브라우저 (public/) ──/api/...──▶ 백엔드 (Express) ──▶ 1단계: SQLite 파일 (todo.db)
                                                 └─▶ 2단계: Supabase (사용자 토큰으로 호출 → RLS 적용)
```

| 경로 | 역할 |
|---|---|
| `public/` | 화면 (HTML/CSS/JS). 백엔드 API만 부르고, DB나 키를 모름 |
| `server/` | 2단계 Supabase 백엔드: API, 로그인, 입력 검사 (`index.js`), Supabase 접속 (`supabase.js`), 데이터 접근 (`todos.js`) |
| `supabase/schema.sql` | Supabase 표 4개, RLS 정책, 트리거, 태그 함수 |
| `local-sqlite/` | 1단계 로컬 SQLite 백엔드 (`server.js`, `db.js`, `schema.sql`) |
| `PRD.md` | 기획서 |

보안 설계(Supabase 버전):
- 접속 키는 `.env`에만 있고 백엔드에서만 씁니다. publishable(anon) 키만 받고, RLS를 우회하는 secret/service_role 키를 넣으면 서버가 켜지지 않습니다.
- 로그인 세션은 `HttpOnly` 쿠키로 백엔드가 관리합니다. 화면 JS는 토큰을 읽을 수 없습니다.
- 백엔드는 요청마다 로그인한 사용자의 토큰으로 Supabase를 부릅니다. 그래서 RLS가 그 사용자 기준으로 적용됩니다.
- `user_id`의 기본값은 `auth.uid()`입니다. 하위 할 일과 태그 연결은 `(todo_id, user_id)` 복합 외래키로 남의 할 일에 붙지 않습니다.

## 실행 방법

준비물: Node.js 22.13 이상 (무료)

```
npm install
```

### 1단계: 로컬 SQLite

```
npm run start:local
```

http://localhost:3000 을 열면 됩니다. 데이터는 프로젝트 폴더의 `todo.db`에 저장됩니다. 로그인은 없습니다.

### 2단계: Supabase

1. [supabase.com](https://supabase.com)에서 무료 프로젝트를 만듭니다.
2. 대시보드 **SQL Editor**에 `supabase/schema.sql`을 붙여 넣고 **Run**을 누릅니다.
3. **Authentication > URL Configuration**에서 다음을 설정합니다.
   - Site URL: `http://localhost:3000`
   - Redirect URLs에 `http://localhost:3000/auth/callback` 추가
4. `.env.example`을 `.env`로 복사하고 다음 두 값을 채웁니다. 둘 다 **Project Settings > API Keys / Data API**에 있습니다.
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`)
5. 실행합니다.
   ```
   npm start
   ```
   http://localhost:3000 에서 가입하고 확인 메일의 링크를 누른 뒤 로그인합니다.

`.env`와 `todo.db`는 `.gitignore`에 있어서 저장소에 올라가지 않습니다.
