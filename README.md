# Todo 앱 — 로컬 SQLite에서 Supabase로

할 일을 추가·완료·수정·삭제하고, **마감일**, **태그**(N:M), **하위 할 일 체크리스트**(1:N)를 관리하는 Todo 앱입니다.
처음에는 내 컴퓨터의 SQLite 파일(`todo.db`)에 저장했고, 이후 무료 클라우드 DB인 **Supabase**로 전환했습니다.
Supabase 버전은 로그인(Supabase Auth)과 RLS(행 수준 보안)로 자기 할 일만 다룰 수 있습니다.

- 기획서: [PRD.md](PRD.md)
- 화면: 아래 [작동 화면](#작동-화면)
- 확인 기록: 아래 [확인 기록](#확인-기록), [문제 해결 기록](#문제-해결-기록)

## 기능

| 기능 | 내용 |
|---|---|
| CRUD | 할 일 추가, 목록, 완료 표시와 되돌리기, 수정(제목·메모·마감일·태그), 삭제 |
| 마감일 | "D-2", "오늘", "1일 지남"으로 표시하고, 마감이 가까운 순으로 정렬 |
| 태그 | 할 일 하나에 태그 여러 개. 태그를 누르면 그 태그의 할 일만 보기. 아무 할 일에도 안 붙은 태그는 자동으로 정리 |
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

- **로컬 저장** (12/16): 추가·완료·삭제 해 보고 서버 껐다 켰는데 그대로 남아 있음.
- **Supabase 저장** (12/16): 로그인해서 추가·완료·삭제 해 보고 서버 껐다 켰는데 그대로 남아 있음.
- **클라우드 전환** (12/16): SQLite → Supabase로 바꿈. Table Editor `todos` 표에 앱에서 넣은 할 일이 쌓이고 `user_id`도 내 계정으로 찍힘.
- **RLS 확인** (12/16): 표 4개 다 RLS 켜져 있고 정책 4개씩(select·insert·update·delete) 있음. 로그인 안 하고 접근하면 `permission denied`로 막힘.
- **RLS 테스트** (12/16): 사용자 2명 흉내 낸 테스트 27개 통과. 남의 할 일 보기·고치기·지우기, 남의 할 일에 하위 할 일 붙이기, 소유자 바꾸기 다 막힘. RLS 끄고 돌리면 10개 실패(중간에 멈춤 포함)해서 테스트가 RLS를 진짜로 잡는 것도 확인. → `npm run test:rls`, `npm run test:rls-off`

## 문제 해결 기록

만들면서 겪은 문제를 "증상 → 원인 → 해결"로 적음.

| 증상 | 원인 | 해결 |
|---|---|---|
| 크롬·엣지에서 `localhost:3000`이 안 열림 (앱 안 브라우저에서만 열림) | Windows 브라우저는 localhost를 IPv6(`::1`)로 먼저 찾는데 서버는 `127.0.0.1`만 열고 있었음 | `127.0.0.1`과 `::1` 둘 다 열게 함 (`server/listen.js`). 바깥 기기에서 들어오는 `0.0.0.0`은 일부러 안 씀 |
| Supabase에 연결이 안 됨 | 대시보드에서 복사한 `SUPABASE_URL` 뒤에 `/rest/v1/`이 붙어 있었음 | 주소에서 `https://…supabase.co` 부분만 쓰게 함 (`server/supabase.js`) |
| 서버가 "3000번 포트 사용 중"으로 안 켜짐 | 전에 켠 서버가 백그라운드에 남아서 포트를 잡고 있었음 | 남은 서버를 끄고, 포트가 겹치면 뭘 하면 되는지 안내 문구를 띄우게 함 |
| 가입 확인 메일 링크를 눌렀는데 로그인이 안 됨 | 링크가 만료됐거나 이미 쓴 링크였음 | 실패하면 "링크가 만료되었거나 잘못되었어요" 안내를 보여 줌 |
| `2026-02-30` 같은 없는 날짜가 저장됨 (SQLite) | `CHECK (x = date(x))`는 `date()`가 NULL을 주면 그냥 통과함 | `CHECK (x IS date(x))`로 바꾸고, 서버에서도 날짜를 한 번 더 검사 |
| 로그인 전에 숨겨야 할 화면이 보임 | CSS `display: grid`가 `hidden` 속성을 덮어씀 | `[hidden] { display: none !important }` 추가 |
| 수정 폼에서 제목 칸 값을 못 읽을 수 있음 | `form.title`이 폼 자체의 `title` 속성과 이름이 겹침 | `form.elements.namedItem('title')`로 읽음 |
| Enter를 빨리 두 번 누르면 같은 할 일이 두 번 들어감 (리뷰) | 요청 중에도 폼을 또 보낼 수 있었음 | 요청 중엔 버튼을 막고 입력칸을 잠금 (`public/app.js`) |
| 할 일을 지워도 `#건강 0` 같은 빈 태그가 남음 (리뷰) | 태그는 할 일과 따로 저장돼서 연결이 없어져도 남음 | 태그를 바꾸거나 할 일을 지우면 빈 태그를 같이 지움 |
| 수정할 때 태그 저장이 실패하면 제목만 바뀐 채 오류 (리뷰, Supabase) | 제목 고치기와 태그 바꾸기가 따로 따로 요청됨 | 태그가 실패하면 제목 등을 원래 값으로 되돌림 (`server/todos.js`) |

## 구조

```
브라우저 (public/) ──/api/...──▶ 백엔드 (Express) ──▶ 1단계: SQLite 파일 (todo.db)
                                                 └─▶ 2단계: Supabase (사용자 토큰으로 호출 → RLS 적용)
```

| 경로 | 역할 |
|---|---|
| `public/` | 화면 (HTML/CSS/JS). 백엔드 API만 부르고, DB나 키를 모름 |
| `server/` | 2단계 Supabase 백엔드: API와 로그인 (`index.js`), Supabase 접속 (`supabase.js`), 데이터 접근 (`todos.js`). 두 버전이 같이 쓰는 입력 검사 (`validate.js`)와 서버 띄우기 (`listen.js`) |
| `supabase/schema.sql` | Supabase 표 4개, RLS 정책, 트리거, 태그 함수 |
| `local-sqlite/` | 1단계 로컬 SQLite 백엔드 (`server.js`, `db.js`, `schema.sql`) |
| `tests/` | 테스트: 로컬 API (`api-local`), Supabase 데이터 코드 (`todos-supabase`), RLS (`rls`) |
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

### 테스트

```
npm test
```

- `test:api`: 로컬 SQLite 서버를 임시 DB로 띄워서 CRUD, 태그, 하위 할 일, 입력 검사 확인 (내 `todo.db`는 안 건드림)
- `test:supabase`: 가짜 Supabase로 수정 실패 시 되돌리기, 빈 태그 정리 확인
- `test:rls`: `supabase/schema.sql`을 PGlite(Node에서 도는 Postgres)에 올려서 사용자끼리 데이터가 막히는지 확인. `test:rls-off`는 RLS를 끄고 돌려서 실패가 나오는지 확인

### 배포: Render 무료 웹 서비스 1개

화면 파일(`public/`)도 백엔드(Express)가 함께 보내므로 서비스 하나로 됩니다. 배포하는 것은 2단계 Supabase 버전이에요(로컬 SQLite 파일은 Render 무료 디스크에서 재시작하면 사라짐).

| 항목 | 값 |
|---|---|
| Build Command | `npm ci` |
| Start Command | `npm start` |
| 환경변수 | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `APP_URL` (공개 주소) |

- 서버는 Render에서 자동으로 `0.0.0.0`과 Render가 주는 `PORT`로 받습니다. 내 컴퓨터에서는 지금처럼 localhost에서만 받아요 (`server/listen.js`).
- 배포 뒤 Supabase 대시보드 **Authentication > URL Configuration**에서 Site URL과 Redirect URLs를 공개 주소(`https://…onrender.com`, `…/auth/callback`)로 바꿔야 가입 확인 메일 링크가 돌아옵니다.
