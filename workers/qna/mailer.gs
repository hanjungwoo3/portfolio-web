// 게시판 메일 발송기 — hanjungwoo@gmail.com 의 Google Apps Script 에 붙여 넣는다
//   게시판 서버(workers/qna)가 이 주소로 {secret, to, subject, body} 를 보내면 Gmail 로 보낸다.
//   도메인 없이 메일을 보내려고 쓰는 방식. 무료 Gmail 은 하루 수신자 100명까지(MailApp 한도).
//
// 설치
//   1) https://script.google.com → 새 프로젝트 → 이 파일 내용을 그대로 붙여 넣기
//   2) 왼쪽 ⚙️ 프로젝트 설정 → 스크립트 속성 → 속성 추가: 이름 MAIL_SECRET, 값 = 아무도 모를 긴 글자(직접 정함)
//   3) 배포 → 새 배포 → 유형 "웹 앱" → 실행 사용자 "나", 액세스 권한 "모든 사용자" → 배포 → 권한 허용
//   4) 나온 웹 앱 URL 과 2)의 비밀값을 게시판 서버 비밀값으로 넣는다(터미널):
//        npx wrangler secret put MAIL_URL      (웹 앱 URL)
//        npx wrangler secret put MAIL_SECRET   (2)의 값)
//
// 받는 사람이 보는 보낸 사람 = 이 Gmail 주소(이름은 "포트폴리오 게시판")

// 주소를 한 번 열면(소유자) 메일 보내기 권한을 허용하는 창이 뜬다 — 설치 확인용
function doGet() {
  return ContentService.createTextOutput("게시판 메일 발송기 OK — 남은 하루 발송 " + MailApp.getRemainingDailyQuota());
}

function doPost(e) {
  var out = function (o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); };
  try {
    var secret = PropertiesService.getScriptProperties().getProperty("MAIL_SECRET") || (typeof MAIL_SECRET_CONST !== "undefined" ? MAIL_SECRET_CONST : "");
    var d = JSON.parse(e.postData.contents);
    if (!secret || d.secret !== secret) return out({ ok: false, error: "secret" });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(d.to || ""))) return out({ ok: false, error: "to" });
    if (MailApp.getRemainingDailyQuota() < 1) return out({ ok: false, error: "quota" });
    MailApp.sendEmail({
      to: String(d.to),
      subject: String(d.subject || "[게시판]").slice(0, 120),
      body: String(d.body || "").slice(0, 4000),
      name: "포트폴리오 게시판",
    });
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}
