// 회원 관련 테이블 (서버 시작 시 자동 생성 — 이미 있으면 그대로 둠)
// 다른 기능에서 회원을 참조할 때: users.id (bigint) 를 외래키로 쓰세요.
const SCHEMA = `
create table if not exists users (
  id            bigint generated always as identity primary key,
  email         text unique,                 -- 아톤 계정 로그인 (소문자 저장)
  kakao_id      text unique,                 -- 카카오 로그인
  nickname      text,                        -- 2~10자, 대소문자 무시 유일
  invite_code   text not null unique,        -- 내 초대 링크 코드
  invited_by    bigint references users(id) on delete set null,
  created_at    timestamptz not null default now(),
  last_login_at timestamptz,
  constraint users_login_method check (email is not null or kakao_id is not null)
);
create unique index if not exists users_nickname_unique on users (lower(nickname));

create table if not exists auth_email_codes (
  email      text primary key,
  code_hash  text not null,
  expires_at timestamptz not null,
  attempts   int not null default 0,
  sent_at    timestamptz not null default now()
);

create table if not exists auth_sessions (
  token_hash text primary key,
  user_id    bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists auth_sessions_user on auth_sessions (user_id);
`;

const readyByPool = new WeakMap();

// 테이블 준비가 끝날 때까지 기다림 (여러 번 불러도 한 번만 실행)
function ensureAuthSchema(db) {
  if (!db) return Promise.reject(Object.assign(new Error('DB가 연결되지 않았어요.'), { status: 503, code: 'db_off' }));
  if (!readyByPool.has(db)) {
    const p = db.query(SCHEMA).catch(err => { readyByPool.delete(db); throw err; });
    readyByPool.set(db, p);
  }
  return readyByPool.get(db);
}

module.exports = { ensureAuthSchema };
