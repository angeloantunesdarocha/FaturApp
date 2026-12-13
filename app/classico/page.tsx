import EntryForm from "@/components/EntryForm";
import { getMonthProfit } from "@/app/actions";
import { hojeBrasilia } from "@/lib/utils";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/comece");
  const today = hojeBrasilia(); const monthProfit = await getMonthProfit(today);
  return <div className="space-y-4"><div className="min-w-0"><h1 className="text-2xl font-bold text-slate-900">Lançamento clássico</h1><p className="text-sm text-slate-600 break-safe">Olá, {user.login}. Seus registros clássicos aparecem no painel. Evite lançar a mesma corrida duas vezes.</p></div><a href="/painel/index.html" className="block rounded-xl bg-emerald-800 p-4 text-center font-semibold text-white">Voltar ao painel de corridas →</a><EntryForm initialDate={today} initialMonthProfit={monthProfit} userId={user.user_id} /></div>;
}
