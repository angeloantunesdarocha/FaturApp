import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClientServer } from "@/lib/supabase";
import { calculateDaysFromEntries } from "@/lib/day-calculation";

const reply = (body: unknown, status = 200) => NextResponse.json(body, {status, headers: {"Cache-Control":"private, no-store"}});
export async function POST(request: Request) {
  if (request.headers.get("x-faturapp") !== "painel" || request.headers.get("sec-fetch-site") === "cross-site") return reply({},403);
  const user = await getCurrentUser();
  const token = (await cookies()).get("faturapp_session")?.value;
  if (!user || !token) return reply({},401);
  const input = await request.json().catch(()=>null);
  if (!input || (input.owner && input.owner !== user.user_id)) return reply({},409);
  const db = createClientServer();
  const {data, error} = await db.rpc("fatur_sync_painel", {p_token: token, p_owner: user.user_id, p_items: input.owner ? input.items : {}});
  if (error) return reply({},503);
  let history;
  if (!input.owner || input.history) {
    const old = await db.rpc("app_get_entries",{p_token:token,p_from:"2000-01-01",p_to:"2100-12-31"});
    if (old.error) return reply({},503);
    history = calculateDaysFromEntries(old.data ?? []).map(d=>({
      date:d.date, gross:d.revenueGross, profit:d.profit, hours:d.hours, km:d.km,
      fuel:d.fuelCostForProfit, service:d.maintenance
    }));
  }
  const response = reply({owner:user.user_id, admin:user.role === 'admin', items:data, history});
  response.cookies.set("fatur_device",user.user_id,{path:"/",sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:86400});
  return response;
}
