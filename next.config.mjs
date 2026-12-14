for (const name of Object.keys(process.env)) {
  if (/^NEXT_PUBLIC_.*(SERVICE_ROLE|SECRET|PRIVATE_KEY|PASSWORD|DATABASE_URL|ACCESS_TOKEN)/i.test(name) && process.env[name])
    throw new Error("Credencial privada em variável pública. Revise as configurações do projeto.");
}
const browserKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (browserKey) {
  if (browserKey.trim().startsWith("sb_secret_")) throw new Error("Use uma chave pública do Supabase.");
  if (browserKey.trim().startsWith("eyJ")) {
    const payload = JSON.parse(Buffer.from(browserKey.split(".")[1], "base64url").toString());
    if (payload.role !== "anon") throw new Error("Chave pública do Supabase inválida.");
  }
}
/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "microphone=(), camera=()" },
    ] }];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
};
export default nextConfig;
