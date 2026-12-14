import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { trustedAppOrigin } from "@/lib/auth-redirect";
import { createClientServer } from "@/lib/supabase";
import { setSessionCookie } from "@/lib/auth";
import { allowBurst } from "@/lib/access-limit";

const protection = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "Content-Type": "text/html; charset=utf-8",
};
function form(error = false) {
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Verificação em duas etapas | FaturApp</title>
<style>*{box-sizing:border-box}body{margin:0;padding:6vh 18px;background:#08192a;color:#eef7ff;font:17px/1.55 system-ui}main{max-width:420px;margin:auto;background:#112c44;padding:26px;border-radius:22px}b,a{color:#75e9c0}h1{font-size:26px;line-height:1.25}input,button{width:100%;padding:14px;font:inherit;border:0;border-radius:12px;margin:10px 0 18px}input{letter-spacing:.22em;font-size:24px}button{background:#71e5bc;color:#082236;font-weight:bold;cursor:pointer}[role=alert]{color:#ffcd87}</style>
<main><b>FaturApp · Administração</b><h1>Confirme seu acesso</h1>
<p>Abra o autenticador no celular. Você tem 5 minutos após o login para confirmar.</p>
${error ? '<p role="alert">Não foi possível confirmar. Confira o código. Após cinco tentativas, aguarde 15 minutos e entre novamente.</p>' : ''}
<form method="post" action="/verificar"><label for="code">Código de 6 dígitos</label>
<input id="code" name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" autofocus>
<button>Verificar e entrar</button></form><a href="/login">Voltar ao login</a></main></html>`,
    { status: error ? 400 : 200, headers: protection });
}
export async function GET(request: Request) {
  const token = (await cookies()).get("faturapp_session")?.value;
  if (token && (await createClientServer().rpc("fatur_pending", { p_token: token })).data === true) return form();
  return NextResponse.redirect(new URL("/login", trustedAppOrigin(request.url)));
}
export async function POST(request: Request) {
  const origin = trustedAppOrigin(request.url);
  if (request.headers.get("origin") !== origin ||
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded" ||
      Number(request.headers.get("content-length")) > 128) return new Response(null,{status:403});
  const token = (await cookies()).get("faturapp_session")?.value;
  if (!token || !await allowBurst("otp")) return form(true);
  const reader = request.body?.getReader();
  if (!reader) return form(true);
  const bytes = new Uint8Array(128);
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > bytes.length) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    bytes.set(value, length);
    length += value.length;
  }
  const code = new URLSearchParams(new TextDecoder().decode(bytes.subarray(0,length))).get("code");
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return form(true);
  const { data, error } = await createClientServer().rpc("fatur_verify", { p_token: token, p_code: code });
  if (error || !data) return form(true);
  await setSessionCookie(data);
  return NextResponse.redirect(new URL("/",origin),303);
}
