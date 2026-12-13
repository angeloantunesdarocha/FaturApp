// Gerado a cada build. Nenhuma variável privada vai para o navegador.
export const dynamic = "force-static";

export function GET() {
  const version = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now());
  return new Response("self.faturRelease = " + JSON.stringify(version) + ";", {
    headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" }
  });
}
