// Painel Tá ConferidoPro — números do Umami sem expor segredo no navegador.
//
// Secrets esperados no Supabase (Edge Functions → Secrets):
// - PAINEL_OWNER_EMAIL: email do Francisco que pode ver os números (obrigatório)
// - UMAMI_API_KEY: chave oficial do Umami Cloud (plano Pro ou superior), OU
// - UMAMI_SHARE_SLUG: slug do Share URL do site (alternativa do plano Hobby;
//   o link continua público para quem tiver o slug, por isso ele fica só aqui).
//   Aceita o slug puro ou a URL completa do Share — a função extrai o slug.
// - UMAMI_WEBSITE_ID: opcional; sem ele usa o site já instalado no site oficial
// - UMAMI_REGION: opcional ("eu" ou "us"); sem ele a região é descoberta pelo
//   redirecionamento da página pública do Share.
//
// Formato real do Umami Cloud (conferido em 2026-12-18 com o share público de
// demonstração do próprio Umami): os dados ficam em caminho regional,
// https://cloud.umami.is/analytics/<eu|us>/api/... — o caminho sem região
// (cloud.umami.is/api/share/<slug>) devolve a página HTML, não JSON, e a
// região errada devolve zeros em vez de erro.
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

class UmamiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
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
    const text = await response.text().catch(() => "");
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {
      data = null;
    }
    if (!response.ok) {
      throw new UmamiError(
        "umami_http",
        `Umami respondeu ${response.status}.`,
        response.status,
      );
    }
    if (data === null) {
      // Ex.: caminho sem região no Cloud devolve a página HTML do app.
      throw new UmamiError(
        "umami_not_json",
        "O Umami respondeu uma página em vez de dados.",
        response.status,
      );
    }
    return data;
  } catch (error) {
    if (error instanceof UmamiError) throw error;
    throw new UmamiError(
      "umami_network",
      "Não consegui falar com o Umami agora (rede ou tempo esgotado).",
    );
  } finally {
    clearTimeout(timer);
  }
}

export function extractShareSlug(value) {
  // Aceita slug puro, URL completa (com ou sem domínio depois do slug),
  // aspas e espaços colados junto no Secret.
  const text = String(value || "").trim().replace(/^["']|["']$/g, "").trim();
  if (!text) return "";
  const match = text.match(/\/share\/([A-Za-z0-9_-]{8,100})(?:[/?#\s]|$)/);
  const slug = match ? match[1] : text;
  return /^[A-Za-z0-9_-]{8,100}$/.test(slug) ? slug : "";
}

async function discoverRegion(slug) {
  const configured = env("UMAMI_REGION").toLowerCase();
  if (configured === "eu" || configured === "us") return configured;
  // A página pública do Share redireciona para a região da conta:
  // /share/<slug> -> /analytics/<eu|us>/share/<slug>
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(
        `https://cloud.umami.is/share/${encodeURIComponent(slug)}`,
        { redirect: "manual", signal: controller.signal },
      );
      const location = response.headers.get("location") || "";
      const match = location.match(/\/analytics\/(eu|us)\/share\//);
      if (match) return match[1];
      if (response.status === 307 && location === "/") {
        throw new UmamiError(
          "share_not_found",
          "O Umami não encontrou esse Share URL. Confira o valor de UMAMI_SHARE_SLUG nos Secrets e se o compartilhamento continua ativo no Umami.",
          404,
        );
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    if (error instanceof UmamiError) throw error;
    // Sem redirecionamento legível, tenta as regiões no passo seguinte.
  }
  return "";
}

async function resolveShare(slug, websiteId) {
  const region = await discoverRegion(slug);
  const regions = region ? [region] : ["eu", "us"];
  let lastError = null;
  for (const candidate of regions) {
    try {
      const share = await fetchJson(
        `https://cloud.umami.is/analytics/${candidate}/api/share/${
          encodeURIComponent(slug)
        }`,
      );
      const token = share?.token || share?.share?.token || share?.data?.token;
      const sharedWebsiteId =
        share?.websiteId || share?.entityId || share?.share?.entityId ||
        share?.data?.websiteId || share?.data?.entityId;
      if (!token) {
        throw new UmamiError(
          "share_no_token",
          "O Share URL do Umami abriu, mas não devolveu o token de leitura. Apague e recrie o Share URL no Umami e atualize o Secret.",
        );
      }
      if (sharedWebsiteId && sharedWebsiteId !== websiteId) {
        throw new UmamiError(
          "share_wrong_website",
          "O Share URL cadastrado nos Secrets é de outro site do Umami, não do taconferidopro.com.br.",
        );
      }
      const parameters = share?.parameters || {};
      if (parameters.overview === false || parameters.events === false) {
        throw new UmamiError(
          "share_missing_pages",
          "O Share URL está sem Overview ou sem Events marcados. No Umami, edite o compartilhamento e marque Traffic → Overview e Traffic → Events.",
        );
      }
      return { region: candidate, token };
    } catch (error) {
      lastError = error;
      if (
        error?.code === "share_wrong_website" ||
        error?.code === "share_missing_pages" ||
        error?.code === "share_no_token"
      ) throw error;
    }
  }
  if (lastError?.status === 404) {
    throw new UmamiError(
      "share_not_found",
      "O Umami não encontrou esse Share URL (404). Confira o valor de UMAMI_SHARE_SLUG nos Secrets — slug puro ou URL completa — e se o compartilhamento continua ativo.",
      404,
    );
  }
  throw lastError ||
    new UmamiError("umami_error", "Não consegui abrir o Share URL do Umami.");
}

async function umamiClient(websiteId) {
  const apiKey = env("UMAMI_API_KEY");
  if (apiKey) {
    return {
      source: "api-key",
      base: `https://api.umami.is/v1/websites/${encodeURIComponent(websiteId)}`,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "x-umami-api-key": apiKey,
      },
    };
  }

  const rawSlug = env("UMAMI_SHARE_SLUG");
  if (!rawSlug) return null;
  const slug = extractShareSlug(rawSlug);
  if (!slug) {
    throw new UmamiError(
      "share_slug_format",
      "O valor de UMAMI_SHARE_SLUG não parece um slug nem uma URL de Share do Umami. Cole só o código depois de /share/ ou a URL completa, sem texto junto.",
    );
  }

  const { region, token } = await resolveShare(slug, websiteId);
  return {
    source: "share",
    region,
    base:
      `https://cloud.umami.is/analytics/${region}/api/websites/${
        encodeURIComponent(websiteId)
      }`,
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
      code: error?.code || "umami_error",
      message: error?.message ||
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
      region: client.region || null,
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
    const refused = error?.status === 401 || error?.status === 403;
    return json(req, 502, {
      ok: false,
      code: error?.code || "umami_error",
      message: client.source === "api-key"
        ? "O Umami recusou a leitura. Confira se a API key continua ativa e se o plano inclui API."
        : refused
        ? "O Share URL abriu, mas o Umami recusou ler os números. Confira se Overview e Events continuam marcados no compartilhamento; se persistir, recrie o Share URL e atualize o Secret."
        : `O Umami não devolveu os números${
          error?.status ? ` (resposta ${error.status})` : ""
        }. Toque em Atualizar em alguns minutos; se persistir, recrie o Share URL e atualize o Secret.`,
    });
  }
}

if (typeof Deno !== "undefined" && Deno.serve) {
  Deno.serve(handleRequest);
}
