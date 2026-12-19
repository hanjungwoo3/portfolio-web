-- 게시판 댓글 + 이미지 + 답변 필요 (2026-12-19)
--   parent: 있으면 그 글의 댓글 / images: R2 키 JSON 배열 / need_reply: 쓴 사람이 답변을 원함(기본 1)
ALTER TABLE posts ADD COLUMN parent TEXT;
ALTER TABLE posts ADD COLUMN images TEXT;
ALTER TABLE posts ADD COLUMN need_reply INTEGER NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS posts_parent ON posts(parent, created);
