import { cookies } from "next/headers";
import { createClientServer } from "@/lib/supabase";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getAdminDashboard } from "./actions";
import AdminDashboard from "@/components/AdminDashboard";
import { hojeBrasilia } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function AdminPage(props: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") redirect("/");

  const today = hojeBrasilia();
  const from = searchParams.from || today;
  const to = searchParams.to || today;
  const token = (await cookies()).get("faturapp_session")?.value;
  const [data, {data: security}] = await Promise.all([
    getAdminDashboard(from, to),
    createClientServer().rpc("fatur_security_summary", {p_token: token})
  ]);

  return <>
    <section className="mx-auto my-4 max-w-6xl rounded-2xl bg-slate-900 p-5 text-white" aria-label="Segurança">
      <h2 className="text-lg font-bold">Segurança do acesso</h2>
      {security ? <>
        <p className={security.enabled ? "text-emerald-300" : "text-amber-300"}>
          {security.enabled ? "Autenticador ativo" : "Aguardando ativação do autenticador no Supabase"}
        </p>
        <p className="mt-2 text-sm">Hora atual e 23 horas anteriores</p>
        <p>Falhas de login {security.failed} · Códigos recusados {security.otp} · Tentativas bloqueadas {security.limited}</p>
        {security.limited > 0 && <p className="mt-2 font-bold text-amber-300">Limite de tentativas atingido. Confira a atividade de acesso.</p>}
      </> : <p>Resumo de segurança indisponível.</p>}
    </section>
    <AdminDashboard data={data} />
  </>;
}
