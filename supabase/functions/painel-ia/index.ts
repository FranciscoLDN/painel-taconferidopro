// Painel Tá ConferidoPro — Assistente IA (v21).
//
// Mesmo padrão do ContemplaPro: a chave da IA (IA_API_KEY) vive SÓ nos
// Supabase Secrets e é lida aqui no servidor — nunca vai para o navegador.
// Como o Painel e o ContemplaPro usam o MESMO projeto Supabase, a chave e
// o crédito que já existem valem para os dois: não precisa criar outra.
//
// Quem pode chamar: só o dono do painel (mesma trava da função
// painel-empresas): sessão do Supabase Auth conferida aqui e email/UID
// batendo com os Secrets PAINEL_OWNER_EMAIL / PAINEL_OWNER_ID, que já
// existem. Verify JWT: LIGADO.
//
// Limite mensal próprio do painel (padrão 500 análises/mês, ajustável no
// Secret IA_PAINEL_LIMITE_MENSAL), contado na tabela painel_ia_uso_mensal
// criada pelo supabase-painel-ia.sql. Falha do provedor devolve o uso.
//
// Secrets usados:
// - IA_API_KEY   (já existe; pré-paga, por uso)
// - IA_MODELO    (opcional; padrão gpt-6-luna, modelo econômico)
// - IA_API_URL   (opcional; padrão OpenAI, formato chat/completions)
// - IA_MODO=mock (opcional; teste sem custo — apagar para IA de verdade)
// - IA_PAINEL_LIMITE_MENSAL (opcional; padrão 500)
//
// O navegador manda só um retrato resumido (totais, contagens, valores,
// datas e primeiros nomes). Telefone, email, senha provisória e documento
// NUNCA são enviados para a IA. Nada é enviado/cobrado sozinho: a resposta
// é apoio à decisão, para o Francisco conferir antes de agir.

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
        message: "Entre no painel com email para usar a IA.",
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
    headers: { apikey: publishableKey, Authorization: authorization },
  });
  if (!resp.ok) {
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
        message: "Este usuário não tem permissão para usar a IA do painel.",
      }),
    };
  }
  return { user };
}

/* RPC com a chave secreta (service_role): só roda depois do requireOwner. */
async function rpc(nome, corpo) {
  const supabaseUrl = env("SUPABASE_URL").replace(/\/$/, "");
  const secretKey = supabaseSecretKey();
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${nome}`, {
    method: "POST",
    headers: {
      apikey: secretKey,
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(corpo || {}),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = null;
  }
  if (!response.ok) {
    const err = new Error(data?.message || `rpc ${nome} falhou (${response.status})`);
    err.status = resp.status;
    err.code = data?.code || "";
    throw err;
  }
  return data;
}

function limiteMensal() {
  const n = parseInt(env("IA_PAINEL_LIMITE_MENSAL"), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 100000) : 500;
}

/* ---------- retrato: lista branca, sem dado pessoal completo ---------- */
function numero(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function inteiro(v) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.max(0, Math.min(n, 1000000)) : 0;
}
function texto(v, max) {
  return String(v || "").replace(/\s+/g, " ").trim().slice(0, max || 80);
}
function primeiroNome(v) {
  return texto(v, 40).split(" ")[0] || "";
}
function listaItens(v, montar) {
  return (Array.isArray(v) ? v : []).slice(0, 15).map(montar).filter(Boolean);
}

function retratoLimpo(r) {
  const o = r && typeof r === "object" ? r : {};
  const itemVenda = (s) =>
    s && typeof s === "object"
      ? {
          cliente: primeiroNome(s.cliente),
          produto: texto(s.produto, 40),
          valor: numero(s.valor),
          vencimento: texto(s.vencimento, 10),
          dias: inteiro(Math.abs(Number(s.dias) || 0)) * (Number(s.dias) < 0 ? -1 : 1),
        }
      : null;
  const itemConta = (c) =>
    c && typeof c === "object"
      ? {
          quem: primeiroNome(c.quem),
          descricao: texto(c.descricao, 60),
          valor: numero(c.valor),
          vencimento: texto(c.vencimento, 10),
          dias: inteiro(Math.abs(Number(c.dias) || 0)) * (Number(c.dias) < 0 ? -1 : 1),
        }
      : null;
  return {
    hoje: texto(o.hoje, 10),
    vendas: {
      total: inteiro(o.vendas?.total),
      pagas: inteiro(o.vendas?.pagas),
      pendentes: inteiro(o.vendas?.pendentes),
      canceladas: inteiro(o.vendas?.canceladas),
      recebidoMes: numero(o.vendas?.recebidoMes),
      aReceberVencido: numero(o.vendas?.aReceberVencido),
      aReceber7Dias: numero(o.vendas?.aReceber7Dias),
      porProduto: listaItens(o.vendas?.porProduto, (p) =>
        p && typeof p === "object"
          ? { produto: texto(p.produto, 40), quantidade: inteiro(p.quantidade), valor: numero(p.valor) }
          : null),
      vencidas: listaItens(o.vendas?.vencidas, itemVenda),
      vencendo7Dias: listaItens(o.vendas?.vencendo7Dias, itemVenda),
    },
    liberacoes: {
      total: inteiro(o.liberacoes?.total),
      liberadas: inteiro(o.liberacoes?.liberadas),
      bloqueadas: inteiro(o.liberacoes?.bloqueadas),
      vencendo7Dias: listaItens(o.liberacoes?.vencendo7Dias, (l) =>
        l && typeof l === "object"
          ? { empresa: primeiroNome(l.empresa), produto: texto(l.produto, 40), validade: texto(l.validade, 10) }
          : null),
    },
    financeiro: {
      saldoBancos: numero(o.financeiro?.saldoBancos),
      pagarVencido: numero(o.financeiro?.pagarVencido),
      pagar7Dias: numero(o.financeiro?.pagar7Dias),
      receberVencido: numero(o.financeiro?.receberVencido),
      receber7Dias: numero(o.financeiro?.receber7Dias),
      naoConciliados: inteiro(o.financeiro?.naoConciliados),
      contasVencidas: listaItens(o.financeiro?.contasVencidas, itemConta),
      contas7Dias: listaItens(o.financeiro?.contas7Dias, itemConta),
    },
    lembretes: {
      vencidos: inteiro(o.lembretes?.vencidos),
      hoje: inteiro(o.lembretes?.hoje),
      proximos7Dias: inteiro(o.lembretes?.proximos7Dias),
    },
  };
}

const FOCOS = {
  resumo: "Resumo do dia do painel inteiro",
  vendas: "Vendas e liberações (quem cobrar, quem liberar/bloquear)",
  financeiro: "Financeiro (contas a pagar/receber, saldo e conciliação)",
  cobranca: "Cobrança sugerida para quem está vencido ou vencendo",
};

function promptSistema() {
  return [
    "Você é o assistente IA do Painel Tá ConferidoPro, usado pelo dono da empresa (Francisco) para acompanhar vendas, liberações de acesso e financeiro dos sistemas que ele vende (ContemplaPro, Gestão Essencial, Gestão Pro, ImobPro Imobiliária).",
    "Responda em português do Brasil, direto e prático, como um gerente financeiro experiente.",
    "Use SOMENTE os números do retrato enviado. Não invente cliente, valor, data nem resultado. Se faltar dado, diga que falta.",
    "Priorize: dinheiro vencido a receber, vencimentos dos próximos 7 dias, liberações vencendo/bloqueadas, contas a pagar vencidas e lembretes vencidos.",
    "Nunca prometa resultado de venda nem garanta pagamento. Nada é enviado sozinho: a cobrança é texto para o dono conferir e enviar um a um.",
    "Responda SOMENTE com JSON válido, sem markdown, neste formato:",
    '{"resumo":"2 a 4 frases","alertas":["..."],"acoes":["o que fazer agora, em ordem"],"lembretes":["..."],"cobranca":"mensagem curta e educada de cobrança pronta para copiar, ou vazio se não houver quem cobrar"}',
    "alertas, acoes e lembretes: no máximo 5 itens cada, frases curtas com valores e datas quando existirem.",
  ].join("\n");
}

function respostaExemplo(retrato, foco) {
  const v = retrato.vendas, f = retrato.financeiro, l = retrato.liberacoes;
  const alertas = [];
  if (v.aReceberVencido > 0) alertas.push(`Vendas vencidas a receber: R$ ${v.aReceberVencido.toFixed(2)}.`);
  if (f.pagarVencido > 0) alertas.push(`Contas a pagar vencidas: R$ ${f.pagarVencido.toFixed(2)}.`);
  if (l.bloqueadas > 0) alertas.push(`${l.bloqueadas} liberação(ões) bloqueada(s).`);
  if (retrato.lembretes.vencidos > 0) alertas.push(`${retrato.lembretes.vencidos} lembrete(s) vencido(s).`);
  if (!alertas.length) alertas.push("Nada vencido pedindo atenção agora.");
  const primeira = v.vencidas[0];
  return {
    resumo: `Exemplo (sem IA de verdade): ${v.pendentes} venda(s) pendente(s), ` +
      `R$ ${v.recebidoMes.toFixed(2)} recebido no mês e saldo em bancos de R$ ${f.saldoBancos.toFixed(2)}. ` +
      `Foco pedido: ${FOCOS[foco] || FOCOS.resumo}.`,
    alertas,
    acoes: [
      v.aReceberVencido > 0 ? "Cobrar primeiro quem está vencido há mais tempo." : "Conferir os vencimentos dos próximos 7 dias.",
      l.vencendo7Dias.length ? "Renovar ou bloquear as liberações que vencem esta semana." : "Manter liberações em dia com as vendas pagas.",
    ],
    lembretes: retrato.lembretes.hoje
      ? [`${retrato.lembretes.hoje} lembrete(s) para hoje.`]
      : ["Nenhum lembrete para hoje."],
    cobranca: primeira
      ? `Olá, ${primeira.cliente || "tudo bem"}! Passando para lembrar do vencimento de R$ ${primeira.valor.toFixed(2)} (${primeira.produto || "sistema"}). Qualquer dúvida me chama aqui. Obrigado!`
      : "",
  };
}

function limparResposta(dados) {
  const lista = (v) =>
    (Array.isArray(v) ? v : []).slice(0, 6).map((x) => texto(x, 300)).filter(Boolean);
  return {
    resumo: texto(dados?.resumo, 900),
    alertas: lista(dados?.alertas),
    acoes: lista(dados?.acoes),
    lembretes: lista(dados?.lembretes),
    cobranca: texto(dados?.cobranca, 600),
  };
}

/** Remove zeros/vazios do retrato: menos tokens, resposta mais rápida. */
function compactar(valor) {
  if (Array.isArray(valor)) return valor.map(compactar);
  if (valor && typeof valor === "object") {
    const saida = {};
    for (const [k, v] of Object.entries(valor)) {
      if (v === 0 || v === "" || v === null || v === undefined) continue;
      saida[k] = compactar(v);
    }
    return saida;
  }
  return valor;
}

async function chamarIA(retrato, foco, pergunta) {
  const chave = env("IA_API_KEY");
  const modelo = env("IA_MODELO") || "gpt-6-luna";
  const url = env("IA_API_URL") || "https://api.openai.com/v1/chat/completions";
  const usuario = [
    `Foco: ${FOCOS[foco] || FOCOS.resumo}.`,
    pergunta ? `Pergunta do dono: ${pergunta}` : "Sem pergunta livre: faça a análise do foco.",
    "Retrato do painel (JSON):",
    JSON.stringify(compactar(retrato)),
  ].join("\n");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${chave}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: modelo,
      messages: [
        { role: "system", content: promptSistema() },
        { role: "user", content: usuario },
      ],
      // Modelos atuais rejeitam max_tokens/temperature (lição da v80 do
      // ContemplaPro): max_completion_tokens com folga p/ raciocínio + JSON.
      max_completion_tokens: 1400,
      reasoning_effort: "low",
      verbosity: "low",
      response_format: { type: "json_object" },
    }),
  });
  let resp = response;
  if (resp.status === 400) {
    const detalhe = await resp.clone().text().catch(() => "");
    if (/reasoning_effort|verbosity|unknown|unsupported|unrecognized/i.test(detalhe)) {
      // Provedor recusou parâmetro opcional de velocidade: repete sem ele.
      resp = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${chave}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelo,
          messages: [
            { role: "system", content: promptSistema() },
            { role: "user", content: usuario },
          ],
          max_completion_tokens: 1400,
          response_format: { type: "json_object" },
        }),
      });
    }
  }
  const data = await resp.json().catch(() => null);
  if (!response.ok) {
    console.error("[painel-ia] provedor respondeu", resp.status,
      texto(data?.error?.message, 300));
    const err = new Error("provedor");
    err.status = response.status;
    throw err;
  }
  const conteudo = data?.choices?.[0]?.message?.content || "";
  let parsed = null;
  try {
    parsed = JSON.parse(conteudo);
  } catch (_) {
    const inicio = conteudo.indexOf("{"), fim = conteudo.lastIndexOf("}");
    if (inicio >= 0 && fim > inicio) {
      try { parsed = JSON.parse(conteudo.slice(inicio, fim + 1)); } catch (_) { parsed = null; }
    }
  }
  if (!parsed || typeof parsed !== "object") throw new Error("resposta_invalida");
  return {
    analise: limparResposta(parsed),
    tokensEntrada: inteiro(data?.usage?.prompt_tokens),
    tokensSaida: inteiro(data?.usage?.completion_tokens),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, 405, { ok: false, code: "method", message: "Método não suportado." });
  }

  const dono = await requireOwner(req);
  if (dono.error) return dono.error;

  let corpo = {};
  try {
    const textoCorpo = await req.text();
    if (textoCorpo.trim()) corpo = JSON.parse(textoCorpo);
  } catch (_) {
    return json(req, 400, { ok: false, code: "invalid", message: "Dados inválidos." });
  }
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
    return json(req, 400, { ok: false, code: "invalid", message: "Dados inválidos." });
  }

  const foco = FOCOS[corpo.foco] ? corpo.foco : "resumo";
  const pergunta = texto(corpo.pergunta, 400);
  const retrato = retratoLimpo(corpo.retrato);
  const limite = limiteMensal();

  // Modo exemplo: teste sem chave/custo, sempre rotulado na tela.
  if (env("IA_MODO").toLowerCase() === "mock") {
    return json(req, 200, {
      ok: true,
      exemplo: true,
      analise: respostaExemplo(retrato, foco),
      uso: { usadas: 0, limite, restantes: limite },
    });
  }
  if (!env("IA_API_KEY")) {
    return json(req, 503, {
      ok: false,
      code: "ia_sem_chave",
      message: "A IA ainda não está ligada: falta a chave IA_API_KEY nos Secrets do Supabase.",
    });
  }

  // Consome 1 análise do limite mensal do painel (atômico no banco).
  let consumo;
  try {
    const linhas = await rpc("painel_ia_consumir_analise", { p_limite: limite });
    consumo = Array.isArray(linhas) ? linhas[0] : linhas;
  } catch (e) {
    console.error("[painel-ia] consumir falhou", e.message);
    return json(req, 503, {
      ok: false,
      code: "ia_sem_sql",
      message:
        "Falta rodar o arquivo supabase-painel-ia.sql no SQL Editor do Supabase (contador/limite da IA do painel).",
    });
  }
  if (!consumo || consumo.permitido !== true) {
    return json(req, 429, {
      ok: false,
      code: "ia_limite",
      message: `Limite de ${limite} análises de IA do painel neste mês atingido.`,
      uso: {
        usadas: inteiro(consumo?.usadas),
        limite,
        restantes: 0,
      },
    });
  }
  const uso = {
    usadas: inteiro(consumo.usadas),
    limite: inteiro(consumo.limite) || limite,
    restantes: inteiro(consumo.restantes),
  };

  try {
    const resultado = await chamarIA(retrato, foco, pergunta);
    try {
      await rpc("painel_ia_registrar_tokens", {
        p_tokens_entrada: resultado.tokensEntrada,
        p_tokens_saida: resultado.tokensSaida,
      });
    } catch (e) {
      console.error("[painel-ia] registrar tokens falhou", e.message);
    }
    return json(req, 200, { ok: true, exemplo: false, analise: resultado.analise, uso });
  } catch (e) {
    // Falha do provedor não conta no limite: devolve o uso.
    try {
      await rpc("painel_ia_devolver_analise", {});
    } catch (erroDevolver) {
      console.error("[painel-ia] devolver uso falhou", erroDevolver.message);
    }
    const status = e.status || 0;
    return json(req, 502, {
      ok: false,
      code: "ia_provedor",
      message:
        status === 401
          ? "A chave da IA foi recusada pelo provedor. Confira a IA_API_KEY nos Secrets."
          : status === 429
            ? "A IA está sem crédito ou no limite do provedor agora. Confira o saldo na conta da IA."
            : "A IA não respondeu agora. Tente de novo em alguns instantes — esta tentativa não contou no limite.",
    });
  }
});
