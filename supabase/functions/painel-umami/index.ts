// Painel Tá ConferidoPro — números do Umami sem expor segredo no navegador.
//
// Secrets esperados no Supabase (Edge Functions → Secrets):
// - PAINEL_OWNER_EMAIL: email do Francisco que pode ver os números (obrigatório)
// - UMAMI_API_KEY: chave oficial do Umami Cloud (plano Pro ou superior), OU
// - UMAMI_SHARE_SLUG: slug do Share URL do site (alternativa do plano Hobby;
//   o link continua público para quem tiver o slug, por isso ele fica só aqui)
// - UMAMI_WEBSITE_ID: opcional; sem ele usa o site já instalado no site oficial
//
// Nunca coloque UMAMI_API_KEY ou UMAMI_SHARE_SLUG no config.js, no GitHub
// nem no chat. O navegador só chama esta função com a sessão do Supabase Auth.

const DEFAULT_WEBSITE_ID = "edcd4a9d-54f7-4445-bad4-718b1d083bc0";
const PERIODS = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  "90d": 90 * 24 * 60 * 60 * 1000,
};

function env(name) {
  return String(Deno.env.get(name) || "").trim();
}

function allowedOrigin(req) {
  const origin = req.headers.get("origin") || "";
  const configured = env("PAINEL_ALLOWED_ORIGINS")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const allowed = configured.length
    ? configured
    : [
        "https://painel-taconferidopro.vercel.app",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
      ];
  return allowed.includes(origin) ? origin : allowed[0];
}

function corsHeaders(req) {
  return {
    "Access-Control-Allow-Origin": allowedOrigin(req),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin",
  };
}

function json(req, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, max-age=60",
    },
  });
}

function supabasePublishableKey() {
  const legacy = env("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    return String(keys.default || Object.values(keys)[0] || "");
  } catch (_) {
    return "";
  }
}

async function requireOwner(req) {
  const ownerEmail = env("PAINEL_OWNER_EMAIL").toLowerCase();
  if (!ownerEmail) {
    return {
      error: json(req, 503, {
        ok: false,
        code: "not_configured",
        message:
          "Falta cadastrar PAINEL_OWNER_EMAIL nos Secrets da Edge Function.",
      }),
    };
  }

  const authorization = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/i.test(authorization)) {
    return {
      error: json(req, 401, {
        ok: false,
        code: "unauthorized",
        message: "Entre no painel com email para ver o tráfego.",
      }),
    };
  }

  const supabaseUrl = env("SUPABASE_URL").replace(/\/$/, "");
  const publishableKey = supabasePublishableKey();
  if (!supabaseUrl || !publishableKey) {
    return {
      error: json(req, 503, {
        ok: false,
        code: "not_configured",
        message: "A Edge Function não recebeu a configuração do Supabase.",
      }),
    };
  }

  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: publishableKey,
      Authorization: authorization,
    },
  });
  if (!response.ok) {
    return {
      error: json(req, 401, {
        ok: false,
        code: "unauthorized",
        message: "Sessão expirada. Entre no painel de novo.",
      }),
    };
  }

  const user = await response.json().catch(() => null);
  const email = String(user?.email || "").toLowerCase();
  if (!email || email !== ownerEmail) {
    return {
      error: json(req, 403, {
        ok: false,
        code: "forbidden",
        message: "Este usuário não tem permissão para ver o tráfego.",
      }),
    };
  }
  return { user };
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(options.headers || {}),
      },
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(`Umami respondeu ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function extractShareSlug(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const match = text.match(/\/share\/([A-Za-z0-9_-]{8,100})(?:[/?#]|$)/);
  const slug = match ? match[1] : text;
  return /^[A-Za-z0-9_-]{8,100}$/.test(slug) ? slug : "";
}

async function umamiClient(websiteId) {
  const apiKey = env("UMAMI_API_KEY");
  if (apiKey) {
    return {
      source: "api-key",
      base: `https://api.umami.is/v1/websites/${encodeURIComponent(websiteId)}`,
      headers: { Authorization: `Bearer ${apiKey}` },
    };
  }

  const slug = extractShareSlug(env("UMAMI_SHARE_SLUG"));
  if (!slug) return null;

  const share = await fetchJson(
    `https://cloud.umami.is/api/share/${encodeURIComponent(slug)}`,
  );
  const token = share?.token || share?.share?.token || share?.data?.token;
  const sharedWebsiteId =
    share?.websiteId || share?.entityId || share?.share?.entityId ||
    share?.data?.websiteId || share?.data?.entityId;
  if (!token) throw new Error("O Share URL do Umami não devolveu o token.");
  if (sharedWebsiteId && sharedWebsiteId !== websiteId) {
    throw new Error("O Share URL cadastrado é de outro site do Umami.");
  }
  return {
    source: "share",
    base: `https://cloud.umami.is/api/websites/${encodeURIComponent(websiteId)}`,
    headers: {
      "x-umami-share-token": token,
      "x-umami-share-context": "1",
    },
  };
}

function numberValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value === "object") {
    return numberValue(value.value ?? value.total ?? value.count ?? value.y);
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function rowsFrom(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.rows)) return data.rows;
  return [];
}

function eventTotals(metrics) {
  const totals = { demo: 0, whatsapp: 0, gratis: 0, instagram: 0, outros: 0 };
  for (const row of rowsFrom(metrics)) {
    const name = String(row?.x ?? row?.name ?? row?.event ?? "").trim();
    const total = numberValue(row?.y ?? row?.total ?? row?.count);
    if (Object.prototype.hasOwnProperty.call(totals, name)) totals[name] += total;
    else if (name) totals.outros += total;
  }
  totals.total = totals.demo + totals.whatsapp + totals.gratis +
    totals.instagram + totals.outros;
  return totals;
}

function productRows(data) {
  return rowsFrom(data)
    .map((row) => ({
      produto: String(row?.value ?? row?.x ?? row?.name ?? "").trim(),
      total: numberValue(row?.total ?? row?.count ?? row?.y),
    }))
    .filter((row) => row.produto && row.total > 0)
    .sort((a, b) => b.total - a.total);
}

export async function handleRequest(req) {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "GET") {
    return json(req, 405, {
      ok: false,
      code: "method_not_allowed",
      message: "Método não permitido.",
    });
  }

  const auth = await requireOwner(req);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const period = PERIODS[url.searchParams.get("period")]
    ? url.searchParams.get("period")
    : "7d";
  const endAt = Date.now();
  const startAt = endAt - PERIODS[period];
  const websiteId = env("UMAMI_WEBSITE_ID") || DEFAULT_WEBSITE_ID;

  let client;
  try {
    client = await umamiClient(websiteId);
  } catch (error) {
    return json(req, 502, {
      ok: false,
      code: "umami_error",
      message:
        "Não consegui abrir o Share URL do Umami. Confira se ele continua ativo.",
    });
  }
  if (!client) {
    return json(req, 503, {
      ok: false,
      code: "not_configured",
      message:
        "Falta cadastrar UMAMI_API_KEY (Pro) ou UMAMI_SHARE_SLUG (Hobby) nos Secrets.",
    });
  }

  const range = `startAt=${startAt}&endAt=${endAt}`;
  try {
    const [stats, metrics, demoProducts, gratisProducts] = await Promise.all([
      fetchJson(`${client.base}/stats?${range}`, { headers: client.headers }),
      fetchJson(`${client.base}/metrics?type=event&limit=100&${range}`, {
        headers: client.headers,
      }),
      fetchJson(
        `${client.base}/event-data/values?propertyName=produto&eventName=demo&${range}`,
        { headers: client.headers },
      ).catch(() => []),
      fetchJson(
        `${client.base}/event-data/values?propertyName=produto&eventName=gratis&${range}`,
        { headers: client.headers },
      ).catch(() => []),
    ]);

    return json(req, 200, {
      ok: true,
      source: client.source,
      period,
      startAt,
      endAt,
      updatedAt: new Date(endAt).toISOString(),
      stats: {
        visitors: numberValue(stats?.visitors),
        pageviews: numberValue(stats?.pageviews),
        visits: numberValue(stats?.visits),
        bounces: numberValue(stats?.bounces),
        totalTime: numberValue(stats?.totaltime ?? stats?.totalTime),
      },
      events: eventTotals(metrics),
      demoByProduct: productRows(demoProducts),
      gratisByProduct: productRows(gratisProducts),
    });
  } catch (error) {
    const status = error?.status === 401 || error?.status === 403 ? 502 : 502;
    return json(req, status, {
      ok: false,
      code: "umami_error",
      message: client.source === "api-key"
        ? "O Umami recusou a leitura. Confira se a API key continua ativa e se o plano inclui API."
        : "O Umami recusou a leitura pelo Share URL. Confira se o compartilhamento continua ativo.",
    });
  }
}

if (typeof Deno !== "undefined" && Deno.serve) {
  Deno.serve(handleRequest);
}
