# 🔐 회원 · 📤 공유하기 (담당: 김정우)

`src/auth/`, `src/share/` 폴더의 사용 설명서입니다.

## 화면

| 주소 | 내용 |
|---|---|
| `/auth/` | 회원가입·로그인(아톤 사내 계정 / 카카오) → 닉네임 → 내 정보(닉네임 변경·로그아웃·친구 초대·회원탈퇴) |
| `/auth/?invite=초대코드` | 친구 초대 링크. "○○님이 초대했어요" 안내 후 가입하면 초대한 사람이 기록됨 |
| `/auth/?next=/journey/` | 로그인(+닉네임)이 끝나면 `next` 화면으로 돌아감 |
| `/share/?place=…` | 공유 만들기 (로그인 필요) → 공유 링크 발급 → 카카오톡 공유·링크 복사 |
| `/share/?id=공유ID` | 공유 받은 화면 (로그인 불필요) — 장소 카드 + 네이버 지도 링크 |

## 다른 기능에서 쓰는 법

### 화면(HTML)에서 로그인 사용자 확인

```html
<script src="/auth/client.js"></script>
<script>
  // 로그인 안 했으면 로그인 화면으로 갔다가 이 화면으로 돌아옴
  WhereMeetAuth.requireLogin().then(me => {
    if (me) console.log(me.id, me.nickname);
  });
  // 확인만: const me = await WhereMeetAuth.me();  // 로그인 안 했으면 null
</script>
```

### 서버(routes.js)에서 로그인 사용자 확인

```js
const { requireLogin, getUser } = require('../auth/lib/session');

router.post('/posts', requireLogin, async (req, res) => {
  // req.user = { id, nickname, email, kakao, inviteCode, createdAt }
});
```

- 회원 테이블은 `users` 입니다. 다른 테이블에서 회원을 가리킬 때는 `users(id)`(bigint)를 외래키로 쓰고, **`on delete set null` 또는 `on delete cascade`** 를 꼭 붙여 주세요. (회원탈퇴 시 `users` 행이 삭제됩니다)
- 닉네임은 바뀔 수 있으니 다른 테이블에 복사해 두지 말고 `users.nickname` 을 조인해서 쓰세요.

### 장소가 정해지면 공유 화면으로 보내기

```js
const q = new URLSearchParams({
  place: '삼각지 우동집',     // 필수
  area: '용산',               // 이하 선택
  address: '서울 용산구 …',
  when: '12/20(금) 19:00',
  title: '재무팀 송년회',
  memo: '2번 출구에서 만나요',
  lat: 37.53, lng: 126.97,
  mapUrl: 'https://map.naver.com/…',   // 없으면 장소명+주소로 네이버 지도 검색 링크 자동 생성
});
location.href = '/share/?' + q;
```

## API

| 메서드 · 주소 | 설명 |
|---|---|
| `GET /api/auth/config` | 로그인 방식 사용 가능 여부, 카카오 JS 키 |
| `GET /api/auth/me` | `{ user, needsNickname }` (로그인 안 했으면 `user: null`) |
| `POST /api/auth/email/send` | `{ email }` → @atoncorp.com 으로 인증번호 발송 (10분 유효, 60초 재발송 제한) |
| `POST /api/auth/email/verify` | `{ email, code, invite? }` → 로그인(처음이면 가입) |
| `GET /api/auth/kakao/login` | 카카오 로그인 시작 (`?next=`, `?invite=`) |
| `GET /api/auth/nickname/check?nickname=` | 사용 가능 여부 |
| `GET /api/auth/nickname/random` | 랜덤 닉네임 (꾸밈말 100개 + 동물·직업) |
| `POST /api/auth/nickname` | `{ nickname }` 설정·변경 |
| `GET /api/auth/invite/:code` | 초대한 사람 닉네임 |
| `GET /api/auth/invite-stats` | 내 초대로 가입한 수 |
| `POST /api/auth/logout` | 로그아웃 |
| `DELETE /api/auth/me` | `{ confirm: 닉네임 }` 회원탈퇴 (카카오 회원은 연결 끊기까지) |
| `POST /api/share` | 로그인 필요. 공유 만들기 → `{ id, path }` |
| `GET /api/share/:id` | 공유 내용 |

## 테이블 (서버 시작 시 자동 생성)

- `users` 회원 · `auth_email_codes` 인증번호(해시만 저장) · `auth_sessions` 로그인 세션(해시만 저장) · `shares` 공유

## Railway Variables (권기석 이사님 입력)

| 이름 | 필수 | 값 |
|---|---|---|
| `DATABASE_URL` | ✅ | Railway PostgreSQL 추가 시 자동 |
| `MAIL_PROVIDER` | | `console`(기본: 메일 대신 서버 로그에 인증번호 출력) · `resend` |
| `RESEND_API_KEY`, `MAIL_FROM` | resend 일 때 | 예: `MAIL_FROM=오늘 어디서 만나? <no-reply@보내는도메인>` |
| `AUTH_EMAIL_DOMAINS` | | 가입 허용 도메인, 기본 `atoncorp.com` (쉼표로 여러 개) |
| `AUTH_DEV_SHOW_CODE` | | `1` 이면 인증번호를 화면에 표시 (**팀 내부 테스트 전용**, `MAIL_PROVIDER=console` 일 때만 동작. 켜 두면 누구나 아무 @atoncorp.com 계정으로 로그인 가능하므로 공개 전 반드시 삭제) |
| `KAKAO_REST_API_KEY` | 카카오 로그인 | 카카오 디벨로퍼스 REST API 키 (없으면 카카오 버튼이 '준비 중'으로 표시) |
| `KAKAO_CLIENT_SECRET` | | Client Secret 을 켰을 때만 |
| `KAKAO_ADMIN_KEY` | | 회원탈퇴 시 카카오 연결 끊기 |
| `KAKAO_JS_KEY` | 카카오톡 공유 | JavaScript 키 (화면에 노출되는 공개용 키) |

## 카카오 디벨로퍼스 설정

1. 앱 만들기 → 앱 키에서 **REST API 키, JavaScript 키, Admin 키** 확인
2. **카카오 로그인 활성화**, 리다이렉트 URI 등록: `https://wheremeet-production.up.railway.app/api/auth/kakao/callback`
3. 동의항목: 필수로 받는 개인정보 없음 (회원번호만 사용)
4. 플랫폼(Web) / JavaScript SDK 도메인 · 카카오톡 공유 링크 도메인에 `https://wheremeet-production.up.railway.app` 등록
