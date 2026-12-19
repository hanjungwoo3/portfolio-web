-- 게시판 — 페이지별로 누구나 남기는 글·댓글
CREATE TABLE IF NOT EXISTS posts (
  id         TEXT PRIMARY KEY,
  page       TEXT NOT NULL,          -- 페이지 키(탭 키 등)
  page_label TEXT NOT NULL,          -- 보이는 이름("업종별 › 반도체")
  title      TEXT NOT NULL DEFAULT '', -- 제목(글만, 댓글은 빈 값) — 목록엔 제목만
  text       TEXT NOT NULL,
  nick       TEXT NOT NULL,
  kind       TEXT NOT NULL,          -- 'g' 구글 로그인 / 'p' 비밀번호
  uid        TEXT,                   -- 구글: sha256(permissionId) — 이메일은 저장 안 함
  pw_hash    TEXT,                   -- 비밀번호: PBKDF2
  pw_salt    TEXT,
  tok_hash   TEXT,                   -- 쓴 브라우저가 들고 있는 수정 표(sha256)
  is_admin   INTEGER NOT NULL DEFAULT 0,
  created    INTEGER NOT NULL,
  updated    INTEGER NOT NULL,
  parent     TEXT,                   -- 있으면 그 글의 댓글
  images     TEXT,                   -- imgs 표 키 JSON 배열
  need_reply INTEGER NOT NULL DEFAULT 0, -- 답변 필요(쓸 때 체크, 기본 끔)
  notify_email TEXT                  -- '댓글 오면 메일 받기' 켠 구글 로그인 글쓴이 이메일(글 지우면 같이)
);
CREATE INDEX IF NOT EXISTS posts_page_created ON posts(page, created DESC);
CREATE INDEX IF NOT EXISTS posts_created ON posts(created DESC);
CREATE INDEX IF NOT EXISTS posts_parent ON posts(parent, created);

-- 도배 방지 — IP 는 하루 바뀌는 소금으로 해시만, 1일 지나면 지움
CREATE TABLE IF NOT EXISTS rl (
  k  TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rl_k_ts ON rl(k, ts);

-- 첨부 이미지 — R2 대신 D1(카드 등록 없이). 글을 지우면 같이 지운다
CREATE TABLE IF NOT EXISTS imgs (
  k       TEXT PRIMARY KEY,          -- "<글id>/<n>.<ext>"
  type    TEXT NOT NULL,
  data    BLOB NOT NULL,
  created INTEGER NOT NULL
);
