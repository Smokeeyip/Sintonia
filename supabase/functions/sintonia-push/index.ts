import { createClient } from "npm:@supabase/supabase-js@2.89.0";
// @deno-types="npm:@types/web-push@3.6.4"
import webpush from "npm:web-push@3.6.7";

const copy = {
  daily: { body: "Como você está hoje?", tab: "today" },
  summary: { body: "Seu resumo de hoje está disponível.", tab: "duo", summary: true },
  date: { body: "Um lembrete para o date da semana.", tab: "duo" },
  anniversary: { body: "Hoje é uma data especial para vocês. 💛", tab: "duo" },
  question: { body: "A pergunta da semana já está no app.", tab: "duo" },
  signal: { body: "Você recebeu um sinal.", tab: "duo" },
} as const;

type Job = {
  id: string;
  lease_token: string;
  kind: keyof typeof copy;
  endpoint: string;
  public_key: string;
  auth_key: string;
};

function allowedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
  return url.hostname === "fcm.googleapis.com" || [
    ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com", ".wns.windows.com",
  ].some((suffix) => url.hostname.endsWith(suffix));
}

async function matchesSecret(expected: string, supplied: string): Promise<boolean> {
  if (expected.length < 32 || supplied.length !== expected.length) return false;
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", bytes.encode(expected), {
    name: "HMAC", hash: "SHA-256",
  }, false, ["sign", "verify"]);
  const signed = await crypto.subtle.sign("HMAC", key, bytes.encode(expected));
  return crypto.subtle.verify("HMAC", key, signed, bytes.encode(supplied));
}

async function deliver(job: Job): Promise<string> {
  if (!allowedEndpoint(job.endpoint) || !Object.hasOwn(copy, job.kind)) return "discarded";
  try {
    await webpush.sendNotification({
      endpoint: job.endpoint,
      keys: { p256dh: job.public_key, auth: job.auth_key },
    }, JSON.stringify({ ...copy[job.kind], id: job.id }), {
      TTL: job.kind === "signal" ? 180 : 900,
      timeout: 8000,
      urgency: job.kind === "signal" ? "normal" : "low",
    });
    return "delivered";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    if (status === 400 || status === 401 || status === 403 || status === 413) return "discarded";
    return "retry";
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  try {
    const token = Deno.env.get("SINTONIA_CRON_TOKEN") ?? "";
    if (!(await matchesSecret(token, request.headers.get("x-sintonia-cron") ?? ""))) {
      return new Response(null, { status: 401 });
    }

    const managedKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const serviceKey = managedKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const client = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT")!,
      Deno.env.get("VAPID_PUBLIC_KEY")!,
      Deno.env.get("VAPID_PRIVATE_KEY")!,
    );

    const tick = await client.rpc("sintonia_push_tick");
    if (tick.error) throw new Error("queue_unavailable");

    const { data, error } = await client.rpc("sintonia_push_claim");
    if (error) throw new Error("queue_unavailable");

    const jobs = (data ?? []) as Job[];
    const results = await Promise.all(jobs.map(async (job) => {
      const outcome = await deliver(job);
      const finished = await client.rpc("sintonia_push_finish", {
        p_id: job.id, p_lease: job.lease_token, p_outcome: outcome,
      });
      if (finished.error) throw new Error("queue_unavailable");
      return outcome;
    }));
    const counts = Object.fromEntries(["delivered", "gone", "retry", "discarded"]
      .map((outcome) => [outcome, results.filter((value) => value === outcome).length]));
    return Response.json({ ok: true, ...counts });
  } catch {
    console.error("Sintonia push worker: configuração ou fila indisponível.");
    return Response.json({ ok: false }, { status: 500 });
  }
});
