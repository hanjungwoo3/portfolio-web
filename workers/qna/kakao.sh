#!/bin/sh
# 게시판 워커(kakao Cloudflare 계정) 전용 wrangler — 평소 로그인(gmail, 프록시들)은 그대로 두고
# kakao 쪽은 맥 키체인의 API 토큰(cf-kakao-qna)으로만 부른다(사용자 2026-12-19 "둘다 유지").
#   예) sh workers/qna/kakao.sh deploy
#       sh workers/qna/kakao.sh d1 execute portfolio-qna --remote --command "SELECT COUNT(*) FROM posts"
#   npm run deploy:qna = 이 스크립트 + deploy
# 토큰 값은 출력하지 않는다. 토큰 권한: Workers Scripts Edit + D1 Edit(+ whoami 용 User Details/Memberships Read).
set -e
cd "$(dirname "$0")"
T=$(security find-generic-password -s cf-kakao-qna -w 2>/dev/null) || {
  echo "키체인에 cf-kakao-qna 토큰이 없습니다 — security add-generic-password -a \"\$USER\" -s cf-kakao-qna -w" >&2; exit 1; }
# wrangler.toml 의 account_id(kakao)가 고정돼 있어, 다른 계정 토큰이면 올리지 못하고 멈춘다
CLOUDFLARE_API_TOKEN="$T" CLOUDFLARE_ACCOUNT_ID=07a19f78ae1ae5effef87b459cd75d49 exec npx wrangler "$@"
