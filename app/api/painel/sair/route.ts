import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { clearSessionCookie } from "@/lib/auth";
import { createClientServer } from "@/lib/supabase";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null,{status:403});
  const token = (await cookies()).get("faturapp_session")?.value;
  if (token) await createClientServer().rpc("app_logout", { p_token: token });
  await clearSessionCookie();
  return NextResponse.redirect(new URL("/login", request.url),303);
}
