import { headers } from "next/headers";
import { createHash } from "node:crypto";

// Supplemental per-instance burst limit. Account and OTP limits live in PostgreSQL.
const requests = new Map<string, { until: number; count: number }>();
export async function allowBurst(action: "login" | "signup" | "recovery" | "otp") {
  const ip = (await headers()).get("x-vercel-forwarded-for")?.split(",")[0].trim();
  if (!process.env.VERCEL || !ip) return true;
  const key = createHash("sha256").update(action + ":" + ip).digest("hex");
  const now = Date.now();
  let state = requests.get(key);
  if (!state || state.until <= now) {
    if (requests.size >= 10000) {
      for (const [id, item] of requests) if (item.until <= now) requests.delete(id);
      if (requests.size >= 10000) return false;
    }
    state = { count: 0, until: now + 60000 };
    requests.set(key, state);
  }
  const max = { login: 30, recovery: 5, signup: 8, otp: 10 }[action];
  if (++state.count === max + 1) console.warn("security.burst", action);
  return state.count <= max;
}
