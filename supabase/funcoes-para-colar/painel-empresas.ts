// Painel Tá ConferidoPro — empresas do ContemplaPro dentro do painel.
//
// Por que uma Edge Function: no ContemplaPro, quem lista todas as empresas
// é a matriz (RLS companies_matriz/profiles_matriz) e bloquear/reativar
// nunca é direto do navegador — o autenticado só pode atualizar a coluna
// logo; o status muda pela função administrativa no servidor
// (admin-set-company-status, service_role). Esta função faz o mesmo papel
// para o painel, com as mesmas regras da matriz:
// - companies.status ativa/bloqueada + updated_at;
// - bloqueio também no Auth (ban) do gerente e dos vendedores; ao reativar,
//   só desbana quem não está bloqueado individualmente (access_status);
// - evento em company_events (bloqueada/reativada).
//
// Quem pode chamar: só o dono do painel. A sessão do Supabase Auth é
// conferida aqui e o email/UID precisa bater com os Secrets que já existem
// (os mesmos do tráfego e do checkout):
// - PAINEL_OWNER_EMAIL: email do Francisco que entra no painel
// - PAINEL_OWNER_ID: UID do mesmo usuário (alternativa/complemento)
// Basta um dos dois cadastrado; se os dois existirem, basta um bater.
// Verify JWT: LIGADO (como painel-umami).
//
// A chave secreta (service_role) é a automática do Supabase e nunca sai
// daqui. A resposta traz só o necessário para gerenciar: empresa, contato,
// status, gerente e vendedores (nome/email/status do acesso). Nada de
// simulações, clientes ou dados internos das empresas.
//
// Ações (POST JSON):
// - { acao: "listar" }
// - { acao: "status", companyId: "<uuid>", status: "ativa" | "bloqueada" }
// - { acao: "ia", companyId: "<uuid>", ativa: boolean, limite: 200 | 500 }
// - { acao: "ia-email", email: "...", ativa: boolean, limite: 200 | 500 }
//   (liberação junto com a venda: encontra a empresa pelo contact_email)

const BANIMENTO_LONGO = "876000h";
const LIMITE_EMPRESAS = 500;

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
        "https://taconferidopro.com.br",
        "https://www.taconferidopro.com.br",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
      ];
  if (allowed.includes(origin)) return origin;
  // Endereços de prévia do próprio painel na Vercel
  // (painel-taconferidopro-<hash>-....vercel.app): sem isto o navegador
  // bloqueia a resposta e o painel mostrava "Failed to fetch".
  if (/^https:\/\/painel-taconferidopro(-[a-z0-9-]+)?\.vercel\.app$/i.test(origin)) {
    return origin;
  }
  return allowed[0];
}

function corsHeaders(req) {
  return {
    "Access-Control-Allow-Origin": allowedOrigin(req),
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(req, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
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

function supabaseSecretKey() {
  const legacy = env("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}");
    return String(keys.default || Object.values(keys)[0] || "");
  } catch (_) {
    return "";
  }
}

async function requireOwner(req) {
  const ownerEmail = env("PAINEL_OWNER_EMAIL").toLowerCase();
  const ownerId = env("PAINEL_OWNER_ID");
  if (!ownerEmail && !ownerId) {
    return {
      error: json(req, 503, {
        ok: false,
        code: "not_configured",
        message:
          "Falta cadastrar PAINEL_OWNER_EMAIL (ou PAINEL_OWNER_ID) nos Secrets da Edge Function.",
      }),
    };
  }

  const authorization = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/i.test(authorization)) {
    return {
      error: json(req, 401, {
        ok: false,
        code: "unauthorized",
        message: "Entre no painel com email para ver as empresas.",
      }),
    };
  }

  const supabaseUrl = env("SUPABASE_URL").replace(/\/$/, "");
  const publishableKey = supabasePublishableKey();
  if (!supabaseUrl || !publishableKey || !supabaseSecretKey()) {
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
  const id = String(user?.id || "");
  const donoPorEmail = ownerEmail && email && email === ownerEmail;
  const donoPorId = ownerId && id && id === ownerId;
  if (!donoPorEmail && !donoPorId) {
    return {
      error: json(req, 403, {
        ok: false,
        code: "forbidden",
        message: "Este usuário não tem permissão para ver as empresas.",
      }),
    };
  }
  return { user };
}

/* REST com a chave secreta (service_role): ignora RLS, por isso só roda
   depois do requireOwner acima. Erro vira exceção com detalhe só no log. */
async function rest(path, options = {}) {
  const supabaseUrl = env("SUPABASE_URL").replace(/\/$/, "");
  const secretKey = supabaseSecretKey();
  const response = await fetch(`${supabaseUrl}${path}`, {
    ...options,
    headers: {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = null;
  }
  if (!response.ok) {
    console.error("[painel-empresas] REST falhou", {
      path: path.split("?")[0],
      status: response.status,
      mensagem: data?.message || data?.msg || text.slice(0, 200),
    });
    const err = new Error("rest_error");
    err.status = response.status;
    throw err;
  }
  return data;
}

function ehUuid(valor) {
  return (
    typeof valor === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(valor)
  );
}

async function listarEmpresas(req) {
  let companies;
  try {
    companies = await rest(
      "/rest/v1/companies?select=id,name,contact_name,contact_email,sale_value,status,created_at,ia_ativa,ia_limite_mensal" +
        `&order=created_at.desc&limit=${LIMITE_EMPRESAS}`,
    );
  } catch (_) {
    // SQL da IA ainda não rodado: lista sem os campos de IA.
    companies = await rest(
      "/rest/v1/companies?select=id,name,contact_name,contact_email,sale_value,status,created_at" +
        `&order=created_at.desc&limit=${LIMITE_EMPRESAS}`,
    );
  }
  const anoMes = new Date().toISOString().slice(0, 7);
  let usoPorEmpresa = new Map();
  try {
    const usos = await rest(
      `/rest/v1/ia_uso_mensal?select=company_id,quantidade&ano_mes=eq.${anoMes}&limit=5000`,
    );
    for (const u of usos || []) usoPorEmpresa.set(u.company_id, Number(u.quantidade) || 0);
  } catch (_) { /* tabela de uso ainda não existe */ }
  const [, profiles] = await Promise.all([
    Promise.resolve(companies),
    rest(
      "/rest/v1/profiles?select=id,role,company_id,display_name,email,access_status,must_change_password" +
        "&role=in.(empresa,vendedor)&limit=5000",
    ),
  ]);

  const porEmpresa = new Map();
  for (const p of profiles || []) {
    if (!p.company_id) continue;
    if (!porEmpresa.has(p.company_id)) {
      porEmpresa.set(p.company_id, { gerente: null, vendedores: [] });
    }
    const grupo = porEmpresa.get(p.company_id);
    const pessoa = {
      nome: p.display_name || "",
      email: p.email || "",
      acesso: p.access_status || "ativa",
      senhaProvisoria: Boolean(p.must_change_password),
    };
    if (p.role === "empresa") grupo.gerente = pessoa;
    else grupo.vendedores.push(pessoa);
  }

  const empresas = (companies || []).map((c) => {
    const grupo = porEmpresa.get(c.id) || { gerente: null, vendedores: [] };
    return {
      id: c.id,
      nome: c.name || "",
      contato: c.contact_name || "",
      emailContato: c.contact_email || "",
      valorVenda: c.sale_value,
      status: c.status === "bloqueada" ? "bloqueada" : "ativa",
      iaAtiva: c.ia_ativa === true,
      iaLimite: [200, 500].includes(Number(c.ia_limite_mensal)) ? Number(c.ia_limite_mensal) : 200,
      iaUsoMes: usoPorEmpresa.get(c.id) || 0,
      criadaEm: c.created_at,
      gerente: grupo.gerente,
      vendedores: grupo.vendedores,
    };
  });

  return json(req, 200, {
    ok: true,
    empresas,
    atualizadoEm: new Date().toISOString(),
  });
}

async function mudarStatus(req, user, corpo) {
  const companyId = corpo.companyId;
  const status = corpo.status;
  if (!ehUuid(companyId) || (status !== "ativa" && status !== "bloqueada")) {
    return json(req, 400, {
      ok: false,
      code: "invalid",
      message: "Informe a empresa e o novo status.",
    });
  }

  const atualizadas = await rest(
    `/rest/v1/companies?id=eq.${companyId}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status, updated_at: new Date().toISOString() }),
    },
  );
  if (!atualizadas || atualizadas.length === 0) {
    return json(req, 404, {
      ok: false,
      code: "not_found",
      message: "Empresa não encontrada.",
    });
  }

  // Mesma regra da matriz (admin-set-company-status): bloqueio também no
  // Auth; ao reativar, só desbana quem não está bloqueado individualmente.
  let falhas = 0;
  try {
    const usuarios = await rest(
      `/rest/v1/profiles?select=id,role,access_status&company_id=eq.${companyId}`,
    );
    for (const u of usuarios || []) {
      const banido = status === "bloqueada" || u.access_status === "bloqueada";
      try {
        await rest(`/auth/v1/admin/users/${u.id}`, {
          method: "PUT",
          body: JSON.stringify({
            ban_duration: banido ? BANIMENTO_LONGO : "none",
          }),
        });
      } catch (e) {
        console.error("[painel-empresas] banimento falhou", {
          userId: u.id,
          mensagem: e.message,
        });
        falhas++;
      }
    }
  } catch (e) {
    console.error("[painel-empresas] listar usuários falhou", e.message);
    falhas++;
  }

  let avisoHistorico = false;
  try {
    await rest("/rest/v1/company_events", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        company_id: companyId,
        actor_id: user.id,
        event_type: status === "bloqueada" ? "bloqueada" : "reativada",
        detail:
          status === "bloqueada"
            ? "Acesso bloqueado pelo Painel Tá ConferidoPro"
            : "Acesso reativado pelo Painel Tá ConferidoPro",
      }),
    });
  } catch (e) {
    console.error("[painel-empresas] histórico falhou", e.message);
    avisoHistorico = true;
  }

  if (falhas > 0) {
    return json(req, 502, {
      ok: false,
      code: "partial",
      parcial: true,
      message:
        status === "bloqueada"
          ? "Empresa bloqueada no sistema, mas o bloqueio de login falhou para alguns usuários. Repita o bloqueio."
          : "Empresa reativada, mas a liberação de login falhou para alguns usuários. Repita a reativação.",
    });
  }
  return json(req, 200, {
    ok: true,
    status,
    ...(avisoHistorico
      ? { aviso: "Status atualizado, mas o histórico não foi registrado." }
      : {}),
  });
}

async function mudarIa(req, user, corpo) {
  const ativa = corpo.ativa === true;
  const limite = Number(corpo.limite);
  if (ativa && ![200, 500].includes(limite)) {
    return json(req, 400, { ok: false, code: "invalid",
      message: "Escolha o limite da IA: 200 ou 500 análises/mês." });
  }
  let companyId = corpo.companyId;
  if (corpo.acao === "ia-email") {
    const email = String(corpo.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return json(req, 400, { ok: false, code: "invalid",
        message: "Informe o email da empresa para ativar a IA." });
    }
    const achadas = await rest(
      `/rest/v1/companies?select=id,name,contact_email&contact_email=ilike.${encodeURIComponent(email)}&limit=2`,
    );
    if (!achadas || achadas.length === 0) {
      return json(req, 404, { ok: false, code: "company_not_found",
        message: "Empresa ainda não encontrada no ContemplaPro com esse email. Crie/libere a empresa e aplique a IA em Empresas." });
    }
    if (achadas.length > 1) {
      return json(req, 409, { ok: false, code: "company_ambiguous",
        message: "Há mais de uma empresa com esse email. Aplique a IA na aba Empresas, na empresa certa." });
    }
    companyId = achadas[0].id;
  }
  if (!ehUuid(companyId)) {
    return json(req, 400, { ok: false, code: "invalid", message: "Informe a empresa." });
  }
  let atualizadas;
  try {
    atualizadas = await rest(`/rest/v1/companies?id=eq.${companyId}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        ia_ativa: ativa,
        ia_limite_mensal: ativa ? limite : 200,
        updated_at: new Date().toISOString(),
      }),
    });
  } catch (e) {
    return json(req, 503, { ok: false, code: "ia_not_configured",
      message: "Falta rodar o SQL da IA (adicionar-analise-ia.sql) no Supabase." });
  }
  if (!atualizadas || atualizadas.length === 0) {
    return json(req, 404, { ok: false, code: "not_found", message: "Empresa não encontrada." });
  }
  try {
    await rest("/rest/v1/company_events", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        company_id: companyId, actor_id: user.id,
        event_type: ativa ? "ia_ativada" : "ia_desligada",
        detail: ativa
          ? `Adicional de IA ativado pelo Painel: ${limite} análises/mês`
          : "Adicional de IA desligado pelo Painel",
      }),
    });
  } catch (_) { /* histórico é secundário */ }
  return json(req, 200, { ok: true, companyId, iaAtiva: ativa, iaLimite: ativa ? limite : 200 });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, 405, {
      ok: false,
      code: "method",
      message: "Método não suportado.",
    });
  }

  const dono = await requireOwner(req);
  if (dono.error) return dono.error;

  let corpo = {};
  try {
    const texto = await req.text();
    if (texto.trim()) corpo = JSON.parse(texto);
  } catch (_) {
    return json(req, 400, {
      ok: false,
      code: "invalid",
      message: "Dados inválidos.",
    });
  }
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
    return json(req, 400, {
      ok: false,
      code: "invalid",
      message: "Dados inválidos.",
    });
  }

  try {
    if (corpo.acao === "listar") return await listarEmpresas(req);
    if (corpo.acao === "status") return await mudarStatus(req, dono.user, corpo);
    if (corpo.acao === "ia" || corpo.acao === "ia-email") return await mudarIa(req, dono.user, corpo);
    return json(req, 400, {
      ok: false,
      code: "invalid",
      message: "Ação desconhecida.",
    });
  } catch (e) {
    console.error("[painel-empresas] erro", e.message);
    return json(req, 500, {
      ok: false,
      code: "server_error",
      message: "Não consegui falar com o ContemplaPro agora. Tente de novo.",
    });
  }
});
