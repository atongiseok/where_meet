// 인증번호 메일 발송 — 발송 방식은 Railway Variables 의 MAIL_PROVIDER 로 선택
//   console (기본) : 메일을 보내지 않고 서버 로그에 인증번호 출력 (개발·테스트용)
//   resend         : Resend(https://resend.com) API — RESEND_API_KEY, MAIL_FROM 필요
// 다른 서비스(Gmail·두레이 SMTP 등)를 쓰기로 하면 아래 PROVIDERS 에 하나 추가하면 됩니다.
const PROVIDERS = {
  async console({ to, code }) {
    console.log(`[auth] 인증번호 (MAIL_PROVIDER=console) ${to} → ${code}`);
  },

  async resend({ to, subject, text, html }) {
    const key = process.env.RESEND_API_KEY;
    const from = process.env.MAIL_FROM;
    if (!key || !from) throw new Error('RESEND_API_KEY / MAIL_FROM 이 설정되지 않았어요.');
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, text, html }),
    });
    if (!r.ok) throw new Error(`메일 발송 실패 (${r.status}) ${await r.text()}`);
  },
};

function mailProvider() {
  return (process.env.MAIL_PROVIDER || 'console').toLowerCase();
}

async function sendLoginCode(to, code) {
  const send = PROVIDERS[mailProvider()];
  if (!send) throw new Error(`알 수 없는 MAIL_PROVIDER: ${mailProvider()}`);
  const subject = `[오늘 어디서 만나?] 인증번호 ${code}`;
  const text = `인증번호: ${code}\n10분 안에 입력해 주세요.\n본인이 요청하지 않았다면 이 메일을 무시해 주세요.`;
  const html = `<div style="font-family:sans-serif;line-height:1.6">
    <p>오늘 어디서 만나? 로그인 인증번호예요.</p>
    <p style="font-size:28px;font-weight:700;letter-spacing:6px;color:#e85d2a">${code}</p>
    <p style="color:#777">10분 안에 입력해 주세요. 본인이 요청하지 않았다면 이 메일을 무시해 주세요.</p></div>`;
  await send({ to, code, subject, text, html });
}

module.exports = { sendLoginCode, mailProvider };
