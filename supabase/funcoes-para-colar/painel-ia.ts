// Painel Tá ConferidoPro — Analisar IA PRO (v46: foco por regra, tempos no log).
//
// Escopo (decisão do Francisco): o Analisar IA incluído no plano do cliente
// é SÓ sistema — comandos/dados do sistema, sem curiosidade, pergunta
// geral, taxa, rota, atual nem data/hora. O Analisar IA PRO é a versão
// completa: além dos comandos simples do sistema (sem consumir análise),
// aceita pergunta livre de qualquer tema no campo opcional e responde
// direto no cartão "Resposta" (pergunta qualquer/complexa consome 1
// análise do limite). No Painel, o dono usa só o PRO.
// v38 corrige o prompt antigo ("use SOMENTE os números do retrato"), que
// fazia a IA paga recusar pergunta complexa/geral: agora o retrato manda
// só nos dados do painel/empresas; pergunta geral usa conhecimento geral;
// fato atual só com contexto externo buscado aqui no servidor (Banco
// Central, rota Nominatim/OSRM, Google News RSS), citado com fonte/data —
// sem fonte confirmada, a IA diz que não confirmou, sem inventar.
// v46 (mesma arquitetura da ContemplaPro v113): foco sem pergunta
// (Resumo/Vendas/Financeiro/Cobrança) é regra no servidor, instantânea,
// sem modelo e sem consumir análise; data/hora, taxa, clima e rota são
// determinísticos e também não consomem. Modelo só para pergunta livre,
// reasoning none + streaming. Tempos por etapa vão ao log da função
// (ia-tempos) e em campo diagnostico interno — nunca na tela.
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
    err.status = response.status;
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

/* ---------- v38: data/hora, contexto externo e respostas diretas ----------
   Hosts externos FIXOS (sem URL arbitrária vinda da pergunta), tudo com
   encode, timeout e teto de tamanho. O retrato do painel NUNCA é enviado
   às APIs externas: sai só o termo da consulta (taxa é fixa; rota manda
   só origem/destino que o dono escreveu; notícia manda só a pergunta
   resumida). Consulta externa só depois do requireOwner (dono logado). */
const UA_EXTERNO = "TaConferidoPro/1.0 contato@taconferidopro.com.br";

function normalizarTexto(v) {
  return String(v || "").toLowerCase().normalize("NFD")
    .replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ").trim();
}
function textoLongo(v, max) {
  return String(v || "").replace(/\r/g, "")
    .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
    .slice(0, max || 3000);
}

/** Data/hora atual do servidor em America/Sao_Paulo (nunca do aparelho). */
function agoraSaoPaulo(agora) {
  const d = agora instanceof Date ? agora : new Date();
  const tz = "America/Sao_Paulo";
  const partes = {};
  for (const p of new Intl.DateTimeFormat("pt-BR", {
    timeZone: tz, weekday: "long", day: "2-digit", month: "long",
    year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d)) partes[p.type] = p.value;
  const numericas = {};
  for (const p of new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(d)) numericas[p.type] = p.value;
  const iso = `${numericas.year}-${numericas.month}-${numericas.day}`;
  const hora = `${partes.hour}:${partes.minute}`;
  const dataExtenso = `${partes.weekday}, ${partes.day} de ${partes.month} de ${partes.year}`;
  return {
    iso, hora, dataExtenso,
    texto: `Hoje é ${dataExtenso}, e são ${hora} (horário de Brasília).`,
    carimbo: `${iso} ${hora} America/Sao_Paulo`,
  };
}

/** Pergunta pura de data/hora: comando simples, resposta direta certa. */
function ehPerguntaDataHora(pergunta) {
  const t = normalizarTexto(pergunta);
  if (!t || t.split(" ").length > 9) return false;
  if (/\b(venda|conta|liberacao|lembrete|rota|taxa|juros|selic|noticia|vencimento|cobranca|financeiro|empresa|cliente)\b/.test(t)) {
    return false;
  }
  return /\b(que dia|qual dia|que data|qual data|dia da semana|que horas|qual horario|horas sao|data de hoje|dia de hoje|hoje e que dia|data atual|hora atual|horario atual)\b/.test(t) ||
    /^(data|hora|horario|dia)$/.test(t);
}

const cacheExterno = new Map();
async function comCacheExterno(chave, ttlMs, buscar) {
  const guardado = cacheExterno.get(chave);
  if (guardado && Date.now() - guardado.quando < ttlMs) return guardado.valor;
  const valor = await buscar();
  cacheExterno.set(chave, { quando: Date.now(), valor });
  if (cacheExterno.size > 200) cacheExterno.clear();
  return valor;
}

async function fetchExternoTexto(url, timeoutMs, maxBytes) {
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), timeoutMs || 6000);
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": UA_EXTERNO, "Accept": "application/json, text/xml, */*" },
      signal: controle.signal,
    });
    if (!r.ok) throw new Error("externo " + r.status);
    const textoResposta = await r.text();
    if (textoResposta.length > (maxBytes || 262144)) throw new Error("externo grande");
    return textoResposta;
  } finally {
    clearTimeout(timer);
  }
}
async function fetchExternoJson(url, timeoutMs, maxBytes) {
  return JSON.parse(await fetchExternoTexto(url, timeoutMs, maxBytes));
}

/* ----- Banco Central (SGS): Selic meta, CDI, IPCA mensal e 12 meses ----- */
const SERIES_BCB = [
  { id: 432, nome: "Selic meta", unidade: "% ao ano" },
  { id: 4389, nome: "CDI anualizado", unidade: "% ao ano" },
  { id: 433, nome: "IPCA mensal", unidade: "% no mês" },
  { id: 13522, nome: "IPCA acumulado em 12 meses", unidade: "% em 12 meses" },
];
function isoParaBR(iso) {
  const [a, m, d] = String(iso).split("-");
  return `${d}/${m}/${a}`;
}
function brParaIso(br) {
  const m = String(br || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}
function somarDiasIso(iso, dias) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
function fmtPercentual(v) {
  return Number(v).toLocaleString("pt-BR", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }) + "%";
}

async function buscarTaxasBcb(agora) {
  return comCacheExterno("bcb:" + agora.iso, 6 * 60 * 60 * 1000, async () => {
    // Janela de ~80 dias com dataFinal=hoje (SP): a série pode trazer
    // valor futuro em "ultimos", então filtramos o último <= hoje.
    const inicial = isoParaBR(somarDiasIso(agora.iso, -80));
    const final = isoParaBR(agora.iso);
    const resultados = await Promise.all(SERIES_BCB.map(async (serie) => {
      const url = "https://api.bcb.gov.br/dados/serie/bcdata.sgs." + serie.id +
        "/dados?formato=json&dataInicial=" + encodeURIComponent(inicial) +
        "&dataFinal=" + encodeURIComponent(final);
      try {
        const dados = await fetchExternoJson(url, 6000, 131072);
        const validos = (Array.isArray(dados) ? dados : [])
          .map((item) => ({
            dataIso: brParaIso(item && item.data),
            valor: Number(String(item && item.valor).replace(",", ".")),
          }))
          .filter((item) => item.dataIso && item.dataIso <= agora.iso &&
            Number.isFinite(item.valor))
          .sort((a, b) => a.dataIso.localeCompare(b.dataIso));
        const ultimo = validos[validos.length - 1];
        return ultimo ? { ...serie, ...ultimo } : null;
      } catch (_) {
        return null;
      }
    }));
    const itens = resultados.filter(Boolean);
    if (!itens.length) throw new Error("bcb sem dados");
    return itens;
  });
}
function textoTaxasBcb(itens, agora) {
  const linhas = itens.map((item) =>
    `• ${item.nome}: ${fmtPercentual(item.valor)} ${item.unidade.replace("% ", "")} ` +
    `(Banco Central, referência de ${isoParaBR(item.dataIso)}).`);
  return `Taxas do Banco Central (consulta em ${isoParaBR(agora.iso)} às ${agora.hora}, horário de Brasília):\n` +
    linhas.join("\n") +
    "\nCDI e IPCA são a referência mais recente publicada, nem sempre do dia de hoje.";
}
function mencionaTaxa(pergunta) {
  return /\b(selic|cdi|ipca|taxa de juros|juros)\b/.test(normalizarTexto(pergunta));
}
function ehPerguntaTaxaDireta(pergunta) {
  if (!mencionaTaxa(pergunta)) return false;
  const t = normalizarTexto(pergunta);
  // Com análise/estratégia/painel no meio, vai ao modelo com o contexto
  // do Banco Central injetado — não é só "qual é a taxa".
  return !/\b(minha|minhas|meu|meus|painel|venda|vendas|empresa|empresas|consorcio|cliente|clientes|cobranca|afeta|afetam|impacto|estrategia|compare|comparar|vale a pena|devo|explique|explica|diferenca|significa|como funciona|o que e)\b/.test(t);
}


/* ----- Clima: Open-Meteo (geocoding + previsão), hosts fixos -----
   Caso real 2026-12-21: pergunta sem cidade no Painel mencionou São
   Lourenço porque clima caía nas notícias/modelo. Agora é resposta
   determinística do servidor: sem cidade citada, a base é Jundiaí/SP
   (cidade do Francisco, mesma do cartão do Resumo) e isso é dito na
   resposta. Cidade citada é geocodificada; ambígua pede a UF e
   inexistente/falha responde honesto — nunca inventa cidade/valor.
   Para fora sai só o nome da cidade consultada, nunca o retrato. */
const CIDADE_BASE_PAINEL = {
  nome: "Jundiaí", uf: "SP", estado: "São Paulo",
  latitude: -23.18583, longitude: -46.88389,
};
const UF_POR_ESTADO = {
  "acre": "AC", "alagoas": "AL", "amapa": "AP", "amazonas": "AM",
  "bahia": "BA", "ceara": "CE", "distrito federal": "DF",
  "espirito santo": "ES", "goias": "GO", "maranhao": "MA",
  "mato grosso": "MT", "mato grosso do sul": "MS", "minas gerais": "MG",
  "para": "PA", "paraiba": "PB", "parana": "PR", "pernambuco": "PE",
  "piaui": "PI", "rio de janeiro": "RJ", "rio grande do norte": "RN",
  "rio grande do sul": "RS", "rondonia": "RO", "roraima": "RR",
  "santa catarina": "SC", "sao paulo": "SP", "sergipe": "SE",
  "tocantins": "TO",
};
const ESTADO_POR_UF = Object.fromEntries(
  Object.entries(UF_POR_ESTADO).map(([estado, uf]) => [uf, estado]));

function ehPerguntaClima(pergunta) {
  const t = normalizarTexto(pergunta);
  if (!t) return false;
  if (/\b(venda|vendas|conta|contas|cliente|clientes|empresa|empresas|painel|financeiro|cobranca|consorcio|parcela|funil|agenda|lembrete)\b/.test(t) &&
      !/\b(temperatura|clima|previsao do tempo|vai chover)\b/.test(t)) return false;
  return /\b(temperatura|clima|previsao do tempo|tempo hoje|tempo amanha|tempo agora|como esta o tempo|vai chover|chance de chuva|probabilidade de chuva|quantos graus|graus hoje|graus amanha|calor hoje|calor amanha|frio hoje|frio amanha|chuva hoje|chuva amanha|previsao da semana|tempo na semana|clima na semana)\b/.test(t) ||
    (/^(como esta|qual|quanto esta|me diz|me fala).*\b(tempo|clima|temperatura)\b/.test(t));
}

function periodoClima(pergunta) {
  const t = normalizarTexto(pergunta);
  if (/\b(semana|proximos dias|7 dias|sete dias)\b/.test(t)) return "semana";
  if (/\bamanha\b/.test(t)) return "amanha";
  return "hoje";
}

function limparCidadeClima(v) {
  let cidade = String(v || "").replace(/[?.!]+$/, "").replace(/\s+/g, " ").trim()
    .replace(/\s+(hoje|amanhã|amanha|agora|nesta semana|na semana|por favor)$/i, "")
    .replace(/^(a|o)\s+/i, "").trim();
  // "São Paulo capital" / "cidade de São Paulo"
  cidade = cidade.replace(/^cidade de\s+/i, "").replace(/\s+capital$/i, "").trim();
  return cidade.slice(0, 80);
}

/** Cidade citada na pergunta ("em Campinas", "de São Lourenço, MG") ou "". */
function extrairCidadeClima(pergunta) {
  const bruto = String(pergunta || "").trim().replace(/[?.!]+$/, "");
  const padroes = [
    /\b(?:em|no|na|de|para)\s+([A-Za-zÀ-ÿ'’ .-]+?)(?:\s*,\s*([A-Za-z]{2}))?(?:\s+(?:hoje|amanhã|amanha|agora|nesta semana|na semana))?$/i,
    /\b(?:em|no|na)\s+([A-Za-zÀ-ÿ'’ .-]+?)(?:\s*,\s*([A-Za-z]{2}))?\s+(?:hoje|amanhã|amanha|agora)\b/i,
  ];
  for (const re of padroes) {
    // Última ocorrência válida: "na semana em Campinas" é Campinas.
    const ocorrencias = [...bruto.matchAll(new RegExp(re.source, "gi"))];
    const m = ocorrencias[ocorrencias.length - 1];
    if (!m) continue;
    const cidade = limparCidadeClima(m[1]);
    const uf = String(m[2] || "").toUpperCase();
    const norm = normalizarTexto(cidade);
    // "temperatura de hoje", "tempo na semana": não é cidade.
    if (!cidade || /^(hoje|amanha|agora|semana|graus|chuva|calor|frio)$/.test(norm)) continue;
    if (/\b(temperatura|clima|tempo|chuva|graus|previsao|semana|hoje|amanha|agora)\b/.test(norm)) continue;
    return { cidade, uf: ESTADO_POR_UF[uf] ? uf : "" };
  }
  return { cidade: "", uf: "" };
}

function condicaoClima(codigo) {
  const c = Number(codigo);
  if (c === 0) return "céu limpo";
  if (c === 1) return "predominantemente limpo";
  if (c === 2) return "parcialmente nublado";
  if (c === 3) return "nublado";
  if (c === 45 || c === 48) return "neblina";
  if ([51, 53, 55, 56, 57].includes(c)) return "garoa";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return "chuva";
  if ([71, 73, 75, 77, 85, 86].includes(c)) return "neve";
  if ([95, 96, 99].includes(c)) return "trovoada";
  return "condição não informada";
}
function fmtGraus(v) {
  return Number(v).toLocaleString("pt-BR", {
    minimumFractionDigits: 0, maximumFractionDigits: 1,
  }) + "°C";
}

/**
 * Geocoding Open-Meteo. Retorna {local} ou {ambiguo:[...]} ou
 * {naoEncontrado:true}. Só Brasil; nome exato (sem acento) manda.
 */
async function geocodificarClima(cidade, uf) {
  const chave = "clima-geo:" + normalizarTexto(cidade) + ":" + (uf || "");
  return comCacheExterno(chave, 24 * 60 * 60 * 1000, async () => {
    const url = "https://geocoding-api.open-meteo.com/v1/search?name=" +
      encodeURIComponent(cidade) + "&count=10&language=pt&format=json&countryCode=BR";
    const dados = await fetchExternoJson(url, 6000, 65536);
    const resultados = (Array.isArray(dados && dados.results) ? dados.results : [])
      .filter((r) => r && String(r.country_code || "BR").toUpperCase() === "BR" &&
        Number.isFinite(Number(r.latitude)) && Number.isFinite(Number(r.longitude)));
    const alvo = normalizarTexto(cidade);
    const exatos = resultados.filter((r) => normalizarTexto(r.name) === alvo);
    const candidatos = (exatos.length ? exatos : resultados).map((r) => ({
      nome: texto(r.name, 80),
      estado: texto(r.admin1, 60),
      uf: UF_POR_ESTADO[normalizarTexto(r.admin1)] || "",
      latitude: Number(r.latitude), longitude: Number(r.longitude),
    }));
    const filtrados = uf ? candidatos.filter((c) => c.uf === uf) : candidatos;
    if (!filtrados.length) return { naoEncontrado: true };
    const estados = [...new Set(filtrados.map((c) => c.uf || c.estado).filter(Boolean))];
    if (!uf && exatos.length && estados.length > 1) {
      return { ambiguo: filtrados.slice(0, 5) };
    }
    return { local: filtrados[0] };
  });
}

async function buscarPrevisaoClima(local) {
  const chave = "clima:" + local.latitude.toFixed(3) + "," + local.longitude.toFixed(3);
  return comCacheExterno(chave, 30 * 60 * 1000, async () => {
    const url = "https://api.open-meteo.com/v1/forecast?latitude=" + local.latitude +
      "&longitude=" + local.longitude +
      "&current=temperature_2m,apparent_temperature,weather_code,precipitation" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min," +
      "precipitation_probability_max,precipitation_sum" +
      "&timezone=America%2FSao_Paulo&forecast_days=7";
    const dados = await fetchExternoJson(url, 6000, 131072);
    if (!dados || !dados.current || !dados.daily ||
        !Array.isArray(dados.daily.time) || !dados.daily.time.length) {
      throw new Error("clima sem dados");
    }
    return dados;
  });
}

function textoClima(local, dados, periodo, agora, usouBase) {
  const cidadeUf = local.nome + (local.uf ? "/" + local.uf : "");
  const cabeca = usouBase
    ? `Como você não citou a cidade, usei ${cidadeUf}, sua base. `
    : "";
  const fonte = `Fonte: Open-Meteo, consultado em ${isoParaBR(agora.iso)} às ${agora.hora} (horário de Brasília).`;
  const dia = (i) => {
    const d = dados.daily;
    const partes = [
      `${isoParaBR(d.time[i])}: ${condicaoClima(d.weather_code?.[i])}`,
      `mínima de ${fmtGraus(d.temperature_2m_min?.[i])}`,
      `máxima de ${fmtGraus(d.temperature_2m_max?.[i])}`,
    ];
    const chance = Number(d.precipitation_probability_max?.[i]);
    if (Number.isFinite(chance)) partes.push(`chance de chuva de ${Math.round(chance)}%`);
    const volume = Number(d.precipitation_sum?.[i]);
    if (Number.isFinite(volume) && volume > 0) {
      partes.push(`chuva prevista de ${volume.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mm`);
    }
    return partes.join(", ");
  };
  if (periodo === "semana") {
    const linhas = dados.daily.time.slice(0, 7).map((_, i) => "• " + dia(i));
    return `${cabeca}Previsão para ${cidadeUf} nos próximos dias:\n${linhas.join("\n")}\n${fonte}`;
  }
  if (periodo === "amanha") {
    return `${cabeca}Amanhã em ${cidadeUf} — ${dia(1)}.\n${fonte}`;
  }
  const atual = dados.current;
  const sensacao = Number(atual.apparent_temperature);
  return `${cabeca}Agora em ${cidadeUf}: ${fmtGraus(atual.temperature_2m)}` +
    (Number.isFinite(sensacao) ? `, sensação de ${fmtGraus(sensacao)}` : "") +
    `, ${condicaoClima(atual.weather_code)}. Hoje — ${dia(0)}.\n${fonte}`;
}

/**
 * Resposta determinística de clima do Painel.
 * {resposta, consumiu:true} só quando consultou de verdade;
 * ambiguidade/falha não consome análise.
 */
async function responderClimaPainel(pergunta, agora) {
  const periodo = periodoClima(pergunta);
  const citada = extrairCidadeClima(pergunta);
  let local = CIDADE_BASE_PAINEL;
  let usouBase = true;
  if (citada.cidade) {
    let geo;
    try {
      geo = await geocodificarClima(citada.cidade, citada.uf);
    } catch (e) {
      console.error("[painel-ia] geocoding clima falhou", e && e.message);
      return { consumiu: false, resposta:
        `Não consegui confirmar o clima de ${citada.cidade} agora (fonte indisponível). ` +
        "Tente de novo em alguns instantes — não vou inventar temperatura." };
    }
    if (geo.ambiguo) {
      const opcoes = geo.ambiguo.map((c) => `${c.nome}/${c.uf || c.estado}`).join(", ");
      return { consumiu: false, resposta:
        `Existe mais de uma cidade chamada ${citada.cidade} (${opcoes}). ` +
        "Me diga a UF, por exemplo: \"temperatura hoje em " +
        `${geo.ambiguo[0].nome}, ${geo.ambiguo[0].uf || "UF"}\".` };
    }
    if (!geo.local) {
      return { consumiu: false, resposta:
        `Não encontrei a cidade "${citada.cidade}"${citada.uf ? "/" + citada.uf : ""} na fonte de clima. ` +
        "Confira o nome ou me diga a cidade com a UF — não vou chutar outra cidade." };
    }
    local = geo.local;
    usouBase = false;
  }
  try {
    const dados = await buscarPrevisaoClima(local);
    return { consumiu: true, resposta: textoClima(local, dados, periodo, agora, usouBase) };
  } catch (e) {
    console.error("[painel-ia] clima falhou", e && e.message);
    return { consumiu: false, resposta:
      `Não consegui confirmar o clima de ${local.nome}${local.uf ? "/" + local.uf : ""} agora ` +
      "(fonte indisponível). Tente de novo em alguns instantes — não vou inventar temperatura." };
  }
}

/* ----- Rota: Nominatim (endereço) + OSRM (trajeto), hosts fixos ----- */
function limparLocalRota(v) {
  return String(v || "").replace(/\s+/g, " ").trim()
    .replace(/^(o|a|os|as|um|uma)\s+/i, "")
    .replace(/\s+(por favor|pra mim|para mim)$/i, "").trim().slice(0, 160);
}
function analisarPedidoRota(pergunta) {
  const bruto = String(pergunta || "").trim().replace(/[?.!]+$/, "");
  const t = normalizarTexto(bruto);
  const pedeRota = /\b(rota|trajeto|caminho|como chegar|como ir|direcoes)\b/.test(t) ||
    /^(ir|chegar) (para|ate|em|no|na)\b/.test(t);
  if (!pedeRota) return null;
  let resto = bruto
    .replace(/^(qual|quero saber|me diz|me mostra|mostra|calcula|calcular|pode me dizer)?\s*(e\s+)?(a\s+)?(melhor\s+)?(rota|trajeto|caminho|direções|direcoes)\s*/i, "")
    .replace(/^como\s+(chegar|ir)\s*/i, "")
    .replace(/^(melhor\s+)?(rota|trajeto|caminho)\s*/i, "")
    .trim();
  let m;
  if ((m = resto.match(/^(?:de|saindo de|partindo de)\s+(.+?)\s+(?:para|até|ate|a)\s+(.+)$/i))) {
    return { origem: limparLocalRota(m[1]), destino: limparLocalRota(m[2]) };
  }
  if ((m = resto.match(/^(.+?)\s+saindo de\s+(.+)$/i))) {
    return {
      origem: limparLocalRota(m[2]),
      destino: limparLocalRota(m[1].replace(/^(para|até|ate|em|no|na|ao|à|a)\s+/i, "")),
    };
  }
  if ((m = resto.match(/^(.+?)\s+(?:para|até|ate)\s+(.+)$/i)) &&
      !/^(para|até|ate|em|no|na|ao|à|a)\b/i.test(resto)) {
    return { origem: limparLocalRota(m[1]), destino: limparLocalRota(m[2]) };
  }
  const destino = limparLocalRota(resto.replace(/^(para|até|ate|em|no|na|ao|à|a)\s+/i, ""));
  return destino.length >= 3 ? { origem: "", destino } : null;
}
function linksRota(origem, destino, destinoCoord) {
  const google = "https://www.google.com/maps/dir/?api=1&travelmode=driving" +
    (origem ? "&origin=" + encodeURIComponent(origem) : "") +
    "&destination=" + encodeURIComponent(destino);
  const waze = destinoCoord
    ? "https://www.waze.com/ul?ll=" + destinoCoord.lat + "%2C" + destinoCoord.lon + "&navigate=yes"
    : "https://www.waze.com/ul?q=" + encodeURIComponent(destino) + "&navigate=yes";
  return [
    { rotulo: "Abrir rota no Google Maps", url: google },
    { rotulo: "Abrir no Waze", url: waze },
  ];
}
async function geocodificar(local) {
  return comCacheExterno("geo:" + normalizarTexto(local), 24 * 60 * 60 * 1000, async () => {
    const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1" +
      "&countrycodes=br&q=" + encodeURIComponent(local);
    const dados = await fetchExternoJson(url, 6000, 65536);
    const primeiro = Array.isArray(dados) ? dados[0] : null;
    const lat = Number(primeiro && primeiro.lat), lon = Number(primeiro && primeiro.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("local nao encontrado");
    return { lat, lon, nome: texto(primeiro.display_name, 140) };
  });
}
async function buscarRota(pedido) {
  const [origem, destino] = await Promise.all([
    geocodificar(pedido.origem), geocodificar(pedido.destino),
  ]);
  const chave = "rota:" + [origem, destino]
    .map((c) => c.lat.toFixed(4) + "," + c.lon.toFixed(4)).join(";");
  const trajeto = await comCacheExterno(chave, 60 * 60 * 1000, async () => {
    const url = "https://router.project-osrm.org/route/v1/driving/" +
      origem.lon + "," + origem.lat + ";" + destino.lon + "," + destino.lat +
      "?overview=false&steps=true";
    const dados = await fetchExternoJson(url, 8000, 262144);
    const rota = dados && Array.isArray(dados.routes) ? dados.routes[0] : null;
    if (!rota || !Number.isFinite(Number(rota.distance))) throw new Error("rota nao encontrada");
    const porVia = new Map();
    for (const perna of rota.legs || []) {
      for (const passo of perna.steps || []) {
        const via = texto(passo.ref || passo.name, 60).replace(/;/g, " / ");
        if (via) porVia.set(via, (porVia.get(via) || 0) + (Number(passo.distance) || 0));
      }
    }
    const vias = [...porVia.entries()].sort((a, b) => b[1] - a[1])
      .slice(0, 5).map(([via]) => via);
    return { distanciaM: Number(rota.distance), duracaoS: Number(rota.duration) || 0, vias };
  });
  return { origem, destino, ...trajeto };
}
function fmtDistancia(m) {
  return m >= 1000
    ? (m / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " km"
    : Math.round(m) + " m";
}
function fmtDuracao(s) {
  const min = Math.round(s / 60);
  if (min < 60) return min + " min";
  return Math.floor(min / 60) + "h" + String(min % 60).padStart(2, "0");
}
function textoRota(pedido, rota) {
  return `Rota de ${pedido.origem} para ${pedido.destino}: ${fmtDistancia(rota.distanciaM)}, ` +
    `cerca de ${fmtDuracao(rota.duracaoS)} de carro (tempo estimado sem trânsito ao vivo — ` +
    `confira no Google Maps/Waze antes de sair).` +
    (rota.vias.length ? `\nPrincipais vias: ${rota.vias.join(" → ")}.` : "") +
    `\nOrigem encontrada: ${rota.origem.nome}\nDestino encontrado: ${rota.destino.nome}` +
    `\nFonte: OpenStreetMap/OSRM.`;
}

/* ----- Atual geral: Google News RSS (mesma fonte das notícias do Resumo) ----- */
function ehPerguntaAtual(pergunta) {
  const t = normalizarTexto(pergunta);
  if (!t) return false;
  const painel = /\b(conta|contas|venda|vendas|liberacao|liberacoes|lembrete|lembretes|painel|financeiro|cobranca|empresa|empresas)\b/.test(t);
  if (painel && !/\bnoticia/.test(t)) return false;
  return /\b(noticia|noticias|hoje|agora|atual|atualmente|recente|recentes|ultima|ultimas|ultimo|ultimos|aconteceu|cotacao|dolar|preco|clima|tempo|previsao|placar|resultado do jogo)\b/.test(t);
}

function analiseDireta(resposta, links) {
  return {
    resposta, links: links || [], resumo: "", alertas: [], acoes: [],
    lembretes: [], cobranca: "",
  };
}


/* ---------- v46: tempos por etapa + foco por regra ----------
   Tempos em ms desde o início da requisição, logados como
   [painel-ia] ia-tempos {...} e devolvidos em campo diagnostico
   interno (console/sessionStorage no aparelho, nunca na tela,
   sem dado pessoal: só etapa + ms + tipo/foco). */
function criarTempos() {
  const inicio = Date.now();
  const etapasMs = {};
  return {
    marcar(nome) { if (!(nome in etapasMs)) etapasMs[nome] = Date.now() - inicio; },
    fechar(tipo, foco, pergunta, tokens) {
      const diagnostico = {
        tipo, foco: foco || "", pergunta: !!pergunta,
        etapasMs, totalMs: Date.now() - inicio,
        ...(tokens ? { tokens } : {}),
      };
      console.log("[painel-ia] ia-tempos " + JSON.stringify(diagnostico));
      return diagnostico;
    },
  };
}

function fmtReais(v) {
  const n = numero(v);
  const sinal = n < 0 ? "-" : "";
  const [inteiroParte, centavos] = Math.abs(n).toFixed(2).split(".");
  return sinal + "R$ " + inteiroParte.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + centavos;
}
function fmtDataCurta(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}` : "";
}
function textoDias(dias) {
  if (dias < 0) return `vencido há ${-dias} dia${dias === -1 ? "" : "s"}`;
  if (dias === 0) return "vence hoje";
  return `vence em ${dias} dia${dias === 1 ? "" : "s"}`;
}

/* Foco sem pergunta = dado do sistema: regra no servidor, instantânea,
   sem modelo e sem consumir análise. Mesmo conteúdo que o modelo relia
   dos números prontos: resumo do foco, alertas vencidos primeiro, ações
   executáveis (Executar intacto) e cobrança só no foco cobrança. */
function assistenteRegra(retrato, foco) {
  const v = retrato.vendas, f = retrato.financeiro, l = retrato.liberacoes;
  const alertas = [], acoes = [];
  const vendaLinha = (s) =>
    `${s.cliente || "Cliente"} (${s.produto || "sistema"}): ${fmtReais(s.valor)}` +
    `${s.vencimento ? ", vencimento " + fmtDataCurta(s.vencimento) : ""} — ${textoDias(s.dias)}.`;
  const contaLinha = (c) =>
    `${c.quem || "Conta"}${c.descricao ? " (" + c.descricao + ")" : ""}: ${fmtReais(c.valor)}` +
    `${c.vencimento ? ", vencimento " + fmtDataCurta(c.vencimento) : ""} — ${textoDias(c.dias)}.`;

  const querVendas = foco === "resumo" || foco === "vendas" || foco === "cobranca";
  const querFinanceiro = foco === "resumo" || foco === "financeiro";
  const querLiberacoes = foco === "resumo" || foco === "vendas";

  if (querVendas) {
    if (v.aReceberVencido > 0)
      alertas.push(`Vendas vencidas a receber: ${fmtReais(v.aReceberVencido)} em ${v.vencidas.length} venda(s).`);
    for (const s of v.vencidas.slice(0, 5)) alertas.push(vendaLinha(s));
    if (v.aReceber7Dias > 0)
      alertas.push(`Vencendo nos próximos 7 dias: ${fmtReais(v.aReceber7Dias)} em ${v.vencendo7Dias.length} venda(s).`);
    for (const s of v.vencidas.slice(0, 3))
      acoes.push(`Cobrar ${s.cliente || "o cliente"} — ${fmtReais(s.valor)} (${s.produto || "sistema"}), ${textoDias(s.dias)}.`);
    if (!v.vencidas.length && v.vencendo7Dias.length)
      acoes.push(`Cobrar ${v.vencendo7Dias[0].cliente || "o cliente"} — ${fmtReais(v.vencendo7Dias[0].valor)}, ${textoDias(v.vencendo7Dias[0].dias)}.`);
  }
  if (querLiberacoes) {
    if (l.bloqueadas > 0) alertas.push(`${l.bloqueadas} liberação(ões) bloqueada(s).`);
    for (const r of l.vencendo7Dias.slice(0, 5))
      alertas.push(`Liberação de ${r.empresa || "empresa"} (${r.produto || "sistema"}) vence ${fmtDataCurta(r.validade)}.`);
    if (l.vencendo7Dias.length)
      acoes.push(`Renovar ou bloquear a liberação de ${l.vencendo7Dias[0].empresa || "empresa"}, que vence ${fmtDataCurta(l.vencendo7Dias[0].validade)}.`);
  }
  if (querFinanceiro) {
    if (f.pagarVencido > 0) alertas.push(`Contas a pagar vencidas: ${fmtReais(f.pagarVencido)}.`);
    if (f.receberVencido > 0) alertas.push(`Contas a receber vencidas: ${fmtReais(f.receberVencido)}.`);
    for (const c of f.contasVencidas.slice(0, 5)) alertas.push(contaLinha(c));
    if (f.pagar7Dias > 0) alertas.push(`A pagar nos próximos 7 dias: ${fmtReais(f.pagar7Dias)}.`);
    if (f.receber7Dias > 0) alertas.push(`A receber nos próximos 7 dias: ${fmtReais(f.receber7Dias)}.`);
    if (f.naoConciliados > 0) alertas.push(`${f.naoConciliados} lançamento(s) do extrato sem conciliar.`);
    const pagarVencida = f.contasVencidas[0];
    if (f.pagarVencido > 0)
      acoes.push(pagarVencida
        ? `Pagar a conta de ${pagarVencida.quem || "fornecedor"} — ${fmtReais(pagarVencida.valor)}, ${textoDias(pagarVencida.dias)}.`
        : `Pagar as contas vencidas: ${fmtReais(f.pagarVencido)}.`);
    if (f.naoConciliados > 0)
      acoes.push(`Conciliar os ${f.naoConciliados} lançamento(s) pendentes do extrato.`);
  }
  if (foco === "resumo") {
    if (retrato.lembretes.vencidos > 0)
      alertas.push(`${retrato.lembretes.vencidos} lembrete(s) vencido(s).`);
    if (retrato.lembretes.hoje > 0)
      alertas.push(`${retrato.lembretes.hoje} lembrete(s) para hoje.`);
  }
  if (!alertas.length) alertas.push("Nada vencido pedindo atenção agora.");
  if (!acoes.length) acoes.push("Conferir os vencimentos dos próximos 7 dias.");

  const resumoPorFoco = {
    resumo: `${v.pendentes} venda(s) pendente(s), ${fmtReais(v.recebidoMes)} recebido no mês, ` +
      `saldo em bancos de ${fmtReais(f.saldoBancos)} e ${l.liberadas} liberação(ões) ativa(s).`,
    vendas: `${v.total} venda(s) no total: ${v.pagas} paga(s), ${v.pendentes} pendente(s) e ` +
      `${v.canceladas} cancelada(s). Recebido no mês: ${fmtReais(v.recebidoMes)}. ` +
      `Liberações: ${l.liberadas} ativa(s), ${l.bloqueadas} bloqueada(s).`,
    financeiro: `Saldo em bancos de ${fmtReais(f.saldoBancos)}. A pagar vencido: ${fmtReais(f.pagarVencido)}; ` +
      `a receber vencido: ${fmtReais(f.receberVencido)}; ${f.naoConciliados} lançamento(s) sem conciliar.`,
    cobranca: v.aReceberVencido > 0
      ? `${fmtReais(v.aReceberVencido)} vencido a receber em ${v.vencidas.length} venda(s). ` +
        `Comece por quem está vencido há mais tempo.`
      : v.aReceber7Dias > 0
        ? `Nada vencido. Vencendo nos próximos 7 dias: ${fmtReais(v.aReceber7Dias)} — cobre antes de vencer.`
        : "Nada vencido nem vencendo nos próximos 7 dias para cobrar agora.",
  };
  const primeira = v.vencidas[0] || v.vencendo7Dias[0];
  return {
    resposta: "", links: [],
    resumo: resumoPorFoco[foco] || resumoPorFoco.resumo,
    alertas: alertas.slice(0, 6),
    acoes: acoes.slice(0, 5),
    lembretes: foco === "resumo"
      ? [retrato.lembretes.hoje
          ? `${retrato.lembretes.hoje} lembrete(s) para hoje.`
          : "Nenhum lembrete para hoje."]
      : [],
    cobranca: foco === "cobranca" && primeira
      ? `Olá, ${primeira.cliente || "tudo bem"}! Passando para lembrar do vencimento de ` +
        `${fmtReais(primeira.valor)} (${primeira.produto || "sistema"})` +
        `${primeira.vencimento ? ", em " + fmtDataCurta(primeira.vencimento) : ""}. ` +
        "Qualquer dúvida me chama aqui. Obrigado!"
      : "",
  };
}

function promptSistema(agora) {
  return [
    "Você é o Analisar IA PRO do Painel Tá ConferidoPro, usado pelo dono da empresa (Francisco). Você ajuda no painel todo (vendas, liberações de acesso e financeiro dos sistemas que ele vende: ContemplaPro, Gestão Essencial, Gestão Pro, ImobPro Imobiliária) E responde pergunta livre de qualquer tema que ele escrever no campo opcional — curiosidade, conhecimento geral, estratégia, o que for. Nunca recuse pergunta por ser fora do painel.",
    "Responda em português do Brasil, direto e prático.",
    `Data e hora atuais do servidor: ${agora.dataExtenso}, ${agora.hora} (America/Sao_Paulo). Use isso para qualquer referência a hoje/agora.`,
    "Dados do painel e das empresas (vendas, liberações, financeiro, lembretes): use SOMENTE os números do retrato enviado. Não invente cliente, valor nem resultado do painel. Se faltar dado do painel, diga que falta.",
    "Pergunta geral ou complexa fora do painel: responda com seu conhecimento geral, de forma completa e útil, no campo resposta.",
    "Fato atual (notícia, taxa, preço, cotação, clima, placar, o que aconteceu): use SOMENTE o contexto externo enviado pelo servidor, citando fonte e data. Se o contexto externo vier vazio ou não confirmar, diga claramente que não conseguiu confirmar agora — nunca invente valor, data nem acontecimento atual.",
    "Com pergunta livre, responda SÓ no campo resposta (e acoes, no máximo 2, só se ele pedir uma ação): resumo, alertas e lembretes vazios, sem repetir o resumo do dia. cobranca só se ele pedir a mensagem de cobrança.",
    "Continuidade: se vier conversa anterior, use para entender referências (\"isso\", \"ele\", \"e depois?\") sem repetir tudo que já foi dito.",
    "Na análise do painel, priorize: dinheiro vencido a receber, vencimentos dos próximos 7 dias, liberações vencendo/bloqueadas, contas a pagar vencidas e lembretes vencidos.",
    "Nunca prometa resultado de venda nem garanta pagamento. Nada é enviado sozinho: a cobrança é texto para o dono conferir e enviar um a um. Não invente link nenhum.",
    "Responda SOMENTE com JSON válido, sem markdown, neste formato:",
    '{"resposta":"resposta direta e completa à pergunta livre do dono, de qualquer tema","acoes":["só se ele pedir ação, no máximo 2"],"cobranca":"só se ele pedir a mensagem de cobrança, senão vazio"}',
    "alertas, acoes e lembretes: no máximo 5 itens cada, frases curtas com valores e datas quando existirem.",
  ].join("\n");
}

function respostaExemplo(retrato, foco, pergunta) {
  const v = retrato.vendas, f = retrato.financeiro, l = retrato.liberacoes;
  const alertas = [];
  if (v.aReceberVencido > 0) alertas.push(`Vendas vencidas a receber: R$ ${v.aReceberVencido.toFixed(2)}.`);
  if (f.pagarVencido > 0) alertas.push(`Contas a pagar vencidas: R$ ${f.pagarVencido.toFixed(2)}.`);
  if (l.bloqueadas > 0) alertas.push(`${l.bloqueadas} liberação(ões) bloqueada(s).`);
  if (retrato.lembretes.vencidos > 0) alertas.push(`${retrato.lembretes.vencidos} lembrete(s) vencido(s).`);
  if (!alertas.length) alertas.push("Nada vencido pedindo atenção agora.");
  const primeira = v.vencidas[0];
  return {
    resposta: pergunta
      ? `Modo exemplo (IA_MODO=mock no servidor): não respondi de verdade à pergunta "${pergunta}". ` +
        "Com o mock desligado, o Analisar IA PRO responde pergunta livre de qualquer tema aqui."
      : "",
    links: [],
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
    resposta: textoLongo(dados?.resposta, 3000),
    // Link só entra pelo servidor (rota): link vindo do modelo é descartado.
    links: [],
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


/* Streaming v45: campos de texto de JSON incompleto, parcial seguro
   (segura 32 chars; final validado por limparResposta como sempre). */
function lerTextoParcial(textoJson, inicio) {
  let i = inicio + 1, bruto = "";
  while (i < textoJson.length) {
    const c = textoJson[i];
    if (c === "\\") { bruto += textoJson.slice(i, i + 2); i += 2; continue; }
    if (c === '"') {
      try { return { valor: JSON.parse(`"${bruto}"`), fim: i + 1, fechado: true }; }
      catch (_) { return { valor: "", fim: i + 1, fechado: true }; }
    }
    bruto += c; i += 1;
  }
  let tentativa = bruto;
  for (let k = 0; k < 8 && tentativa.length; k++) {
    try { return { valor: JSON.parse(`"${tentativa}"`), fim: i, fechado: false }; }
    catch (_) { tentativa = tentativa.slice(0, -1); }
  }
  return { valor: "", fim: i, fechado: false };
}
function extrairCamposParciais(textoJson) {
  const campos = {};
  let i = 0;
  while (i < textoJson.length) {
    if (textoJson[i] !== '"') { i += 1; continue; }
    const chave = lerTextoParcial(textoJson, i);
    i = chave.fim;
    let j = i;
    while (j < textoJson.length && /\s/.test(textoJson[j])) j += 1;
    if (textoJson[j] !== ":") continue;
    j += 1;
    while (j < textoJson.length && /\s/.test(textoJson[j])) j += 1;
    if (textoJson[j] === '"') {
      const valor = lerTextoParcial(textoJson, j);
      if (chave.valor) campos[chave.valor] = valor.valor;
      i = valor.fim;
    } else if (textoJson[j] === "[") {
      const itens = [];
      j += 1;
      while (j < textoJson.length && textoJson[j] !== "]") {
        if (textoJson[j] === '"') {
          const item = lerTextoParcial(textoJson, j);
          itens.push(item.valor);
          j = item.fim;
          if (!item.fechado) break;
        } else j += 1;
      }
      if (chave.valor) campos[chave.valor] = itens;
      i = j + 1;
    } else i = j;
  }
  return campos;
}
function camposParciaisSeguros(campos) {
  const seguros = {};
  for (const [chave, valor] of Object.entries(campos)) {
    if (Array.isArray(valor)) {
      const itens = valor.map((v) => v.slice(0, Math.max(0, v.length - 32)).trimEnd()).filter(Boolean);
      if (itens.length) seguros[chave] = itens;
    } else {
      const t = valor.slice(0, Math.max(0, valor.length - 32)).trimEnd();
      if (t) seguros[chave] = t;
    }
  }
  return seguros;
}

async function chamarIA(retrato, foco, pergunta, contexto, aoParcial, tempos) {
  const chave = env("IA_API_KEY");
  const modelo = env("IA_MODELO") || "gpt-6-luna";
  const url = env("IA_API_URL") || "https://api.openai.com/v1/chat/completions";
  const agora = contexto.agora;
  const usuario = [
    `Data/hora do servidor: ${agora.dataExtenso}, ${agora.hora} (America/Sao_Paulo).`,
    `Foco: ${FOCOS[foco] || FOCOS.resumo}.`,
    ...(contexto.conversa && contexto.conversa.length
      ? ["Conversa anterior (mesma pessoa):\n" + contexto.conversa
          .map((t) => `Você: ${t.pergunta}\nIA: ${t.resposta}`).join("\n")]
      : []),
    pergunta ? `Pergunta do dono (responda no campo resposta): ${pergunta}`
      : "Sem pergunta livre: faça a análise do foco.",
    contexto.externo
      ? "Contexto externo confirmado pelo servidor (cite fonte e data ao usar):\n" + contexto.externo
      : "Contexto externo: nenhum confirmado pelo servidor para esta pergunta.",
    "Retrato do painel (JSON, só para dados do painel/empresas):",
    JSON.stringify(compactar(retrato)),
  ].join("\n");
  // v45 velocidade: raciocínio DESLIGADO ('none' — o gpt-6-luna não
  // aceita 'minimal' e 'low' pensava segundos antes da 1ª frase),
  // verbosity low e streaming: parcial filtrado conforme escreve.
  // Provedor antigo que recuse: minimal → low → sem ajuste.
  const corpoBase = {
    model: modelo,
    messages: [
      { role: "system", content: promptSistema(agora) },
      { role: "user", content: usuario },
    ],
    max_completion_tokens: pergunta ? 700 : 1200,
    response_format: { type: "json_object" },
    ...(aoParcial ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
  const enviar = (corpo) => fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${chave}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(corpo),
  });
  let resp = null;
  if (tempos) tempos.marcar("provedorInicio");
  for (const corpoTentativa of [
    { ...corpoBase, reasoning_effort: "none", verbosity: "low" },
    { ...corpoBase, reasoning_effort: "minimal", verbosity: "low" },
    { ...corpoBase, reasoning_effort: "low", verbosity: "low" },
    corpoBase,
  ]) {
    resp = await enviar(corpoTentativa);
    if (resp.status !== 400) break;
    const detalhe = await resp.clone().text().catch(() => "");
    if (/stream/i.test(detalhe) && aoParcial) {
      resp = await enviar({ ...corpoTentativa, stream: undefined, stream_options: undefined });
      if (resp.ok) aoParcial = undefined;
      break;
    }
    if (!/reasoning_effort|verbosity|unknown|unsupported|unrecognized/i.test(detalhe)) break;
  }
  if (tempos) tempos.marcar("provedorPrimeiroByte");
  if (aoParcial && resp && resp.ok && resp.body) {
    const leitor = resp.body.getReader();
    const decodificador = new TextDecoder();
    let resto = "", completo = "", tokIn = 0, tokOut = 0, ultimo = "";
    const processar = (linha) => {
      const limpa = linha.trim();
      if (!limpa.startsWith("data:")) return;
      const dados = limpa.slice(5).trim();
      if (!dados || dados === "[DONE]") return;
      let evento;
      try { evento = JSON.parse(dados); } catch (_) { return; }
      if (evento.usage?.prompt_tokens) tokIn = inteiro(evento.usage.prompt_tokens);
      if (evento.usage?.completion_tokens) tokOut = inteiro(evento.usage.completion_tokens);
      const trecho = evento.choices?.[0]?.delta?.content;
      if (typeof trecho !== "string" || !trecho) return;
      completo += trecho;
      const campos = camposParciaisSeguros(extrairCamposParciais(completo));
      const assinatura = JSON.stringify(campos);
      if (Object.keys(campos).length && assinatura !== ultimo) {
        ultimo = assinatura;
        if (tempos) tempos.marcar("provedorPrimeiroParcial");
        aoParcial(campos);
      }
    };
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      resto += decodificador.decode(value, { stream: true });
      const linhas = resto.split("\n");
      resto = linhas.pop() ?? "";
      for (const linha of linhas) processar(linha);
    }
    resto += decodificador.decode();
    if (resto.trim()) processar(resto);
    let parsedStream = null;
    try { parsedStream = JSON.parse(completo); } catch (_) { parsedStream = null; }
    if (!parsedStream || typeof parsedStream !== "object") throw new Error("resposta_invalida");
    if (tempos) tempos.marcar("provedorFim");
    return { analise: limparResposta(parsedStream), tokensEntrada: tokIn, tokensSaida: tokOut };
  }
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    console.error("[painel-ia] provedor respondeu", resp.status,
      texto(data?.error?.message, 300));
    const err = new Error("provedor");
    err.status = resp.status;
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
  if (tempos) tempos.marcar("provedorFim");
  return {
    analise: limparResposta(parsed),
    tokensEntrada: inteiro(data?.usage?.prompt_tokens),
    tokensSaida: inteiro(data?.usage?.completion_tokens),
  };
}


/* Notícias (Resumo do painel + pergunta atual do PRO): Google News RSS
   público buscado no servidor, host fixo, sem URL arbitrária. Cache de
   30 min por consulta. Para o Resumo não consome análise; para pergunta
   atual do PRO, as manchetes (fonte/data) vão como contexto ao modelo. */
let noticiasCache = { quando: 0, itens: [] };
function limparXml(t) {
  return String(t || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}
async function buscarNoticias(consulta, limite) {
  const consultaLimpa = texto(String(consulta || "").replace(/https?:\/\/\S+/gi, " "), 160);
  return comCacheExterno("news:" + normalizarTexto(consultaLimpa), 30 * 60 * 1000, async () => {
    const url = "https://news.google.com/rss/search?q=" +
      encodeURIComponent(consultaLimpa) + "&hl=pt-BR&gl=BR&ceid=BR:pt-419";
    const xml = await fetchExternoTexto(url, 6000, 524288);
    const itens = [];
    for (const b of xml.split("<item>").slice(1, 13)) {
      const titulo = limparXml((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
      const link = limparXml((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
      const fonte = limparXml((b.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]);
      const pub = limparXml((b.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]);
      if (!titulo || !/^https:\/\//.test(link)) continue;
      let data = "";
      const d = new Date(pub);
      if (!isNaN(d)) {
        data = d.toLocaleDateString("pt-BR", {
          day: "2-digit", month: "2-digit", year: "numeric",
          timeZone: "America/Sao_Paulo",
        });
      }
      itens.push({ titulo: titulo.slice(0, 180), link, fonte: fonte.slice(0, 60), data });
      if (itens.length >= (limite || 5)) break;
    }
    return itens;
  });
}
async function acaoNoticias(req) {
  try {
    const itens = await buscarNoticias(
      'consórcio OR "sistemas de gestão" OR "pequenas empresas" inteligência artificial when:7d', 4);
    if (itens.length) noticiasCache = { quando: Date.now(), itens };
    return json(req, 200, { ok: true, noticias: itens.length ? itens : noticiasCache.itens });
  } catch (e) {
    console.error("[painel-ia] noticias falhou", e && e.message);
    return json(req, 200, { ok: true, noticias: noticiasCache.itens });
  }
}

/* Contexto externo para pergunta que vai ao modelo (complexa/atual):
   taxa do Banco Central, rota calculada e/ou manchetes recentes. Falha
   de uma fonte vira aviso honesto no contexto, nunca quebra a análise. */
async function contextoExterno(pergunta, agora) {
  const partes = [];
  let links = [];
  if (mencionaTaxa(pergunta)) {
    try {
      partes.push(textoTaxasBcb(await buscarTaxasBcb(agora), agora));
    } catch (_) {
      partes.push("Taxas do Banco Central: não consegui confirmar agora (fonte indisponível).");
    }
  }
  if (ehPerguntaClima(pergunta)) {
    const clima = await responderClimaPainel(pergunta, agora);
    partes.push("Clima consultado no servidor (use só estes dados, com cidade e fonte):\n" + clima.resposta);
  }
  const pedidoRota = analisarPedidoRota(pergunta);
  if (pedidoRota && pedidoRota.origem && pedidoRota.destino) {
    try {
      const rota = await buscarRota(pedidoRota);
      partes.push(textoRota(pedidoRota, rota));
      links = linksRota(pedidoRota.origem, pedidoRota.destino, rota.destino);
    } catch (_) {
      partes.push("Rota: não consegui confirmar distância/tempo agora (fonte indisponível).");
      links = linksRota(pedidoRota.origem, pedidoRota.destino, null);
    }
  }
  if (ehPerguntaAtual(pergunta) && !mencionaTaxa(pergunta) && !ehPerguntaClima(pergunta)) {
    try {
      const itens = await buscarNoticias(pergunta + " when:7d", 5);
      if (itens.length) {
        partes.push("Manchetes recentes (Google News RSS):\n" + itens.map((item) =>
          `- ${item.titulo} (${item.fonte || "fonte não informada"}${item.data ? ", " + item.data : ""})`).join("\n"));
      } else {
        partes.push("Notícias recentes: nenhuma manchete confirmada para esta pergunta agora.");
      }
    } catch (_) {
      partes.push("Notícias recentes: não consegui confirmar agora (fonte indisponível).");
    }
  }
  return { externo: partes.join("\n\n"), links };
}

/* Consome 1 análise do limite mensal do painel (atômico no banco). */
async function consumirAnalise(req, limite) {
  let consumo;
  try {
    const linhas = await rpc("painel_ia_consumir_analise", { p_limite: limite });
    consumo = Array.isArray(linhas) ? linhas[0] : linhas;
  } catch (e) {
    console.error("[painel-ia] consumir falhou", e.message);
    return { erro: json(req, 503, {
      ok: false,
      code: "ia_sem_sql",
      message:
        "Falta rodar o arquivo supabase-painel-ia.sql no SQL Editor do Supabase (contador/limite da IA do painel).",
    }) };
  }
  if (!consumo || consumo.permitido !== true) {
    return { erro: json(req, 429, {
      ok: false,
      code: "ia_limite",
      message: `Limite de ${limite} análises de IA do painel neste mês atingido.`,
      uso: { usadas: inteiro(consumo?.usadas), limite, restantes: 0 },
    }) };
  }
  return { uso: {
    usadas: inteiro(consumo.usadas),
    limite: inteiro(consumo.limite) || limite,
    restantes: inteiro(consumo.restantes),
  } };
}

Deno.serve(async (req) => {
  const tempos = criarTempos();
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, 405, { ok: false, code: "method", message: "Método não suportado." });
  }

  // v46: auth e leitura do corpo em paralelo (eram 2 idas em série).
  const corpoPromise = (async () => {
    try {
      const textoCorpo = await req.text();
      return textoCorpo.trim() ? JSON.parse(textoCorpo) : {};
    } catch (_) {
      return null;
    }
  })();
  let dono;
  try {
    dono = await requireOwner(req);
  } catch (e) {
    // Erro inesperado aqui NÃO pode derrubar a função sem CORS (o navegador
    // mostraria "falha de conexão/CORS"): responde JSON com os cabeçalhos.
    console.error("[painel-ia] requireOwner falhou", e && e.message);
    tempos.fechar("erro-auth", "", false);
    return json(req, 500, {
      ok: false,
      code: "interno",
      message: "A IA do painel falhou ao conferir o acesso. Tente de novo em alguns instantes.",
    });
  }
  tempos.marcar("auth");
  if (dono.error) { tempos.fechar("erro-auth", "", false); return dono.error; }

  const corpo = await corpoPromise;
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
    return json(req, 400, { ok: false, code: "invalid", message: "Dados inválidos." });
  }

  if (corpo.acao === "noticias") {
    const respostaNoticias = await acaoNoticias(req);
    tempos.marcar("contextoExterno");
    tempos.fechar("noticias", "", false);
    return respostaNoticias;
  }
  const foco = FOCOS[corpo.foco] ? corpo.foco : "resumo";
  const pergunta = texto(corpo.pergunta, 400);
  // Continuidade (v47): últimas 6 trocas / 6000 caracteres, só com
  // pergunta — foco por regra não entra como conversa paga e o
  // servidor não guarda nada (vem do aparelho do dono).
  let conversa = pergunta && Array.isArray(corpo.conversa)
    ? corpo.conversa.slice(-6)
        .filter((t) => t && typeof t === "object")
        .map((t) => ({ pergunta: texto(t.pergunta, 500), resposta: textoLongo(t.resposta, 1200) }))
        .filter((t) => t.pergunta && t.resposta)
    : [];
  let totalConversa = conversa.reduce((soma, t) => soma + t.pergunta.length + t.resposta.length, 0);
  while (conversa.length > 1 && totalConversa > 6000) {
    const removida = conversa.shift();
    totalConversa -= removida.pergunta.length + removida.resposta.length;
  }
  const retrato = retratoLimpo(corpo.retrato);
  const limite = limiteMensal();
  const agora = agoraSaoPaulo();
  const mock = env("IA_MODO").toLowerCase() === "mock";
  const direto = (tipo, analise) => json(req, 200, {
    ok: true, exemplo: false, naoConsumiu: true, uso: null, analise,
    diagnostico: tempos.fechar(tipo, foco, !!pergunta),
  });

  // v46: foco sem pergunta é dado do sistema — regra instantânea no
  // servidor, sem modelo, sem chave e sem consumir análise.
  if (!pergunta) {
    const analise = assistenteRegra(retrato, foco);
    tempos.marcar("regra");
    return direto("regra", analise);
  }

  // Data/hora pura: determinístico, sem consumir.
  if (ehPerguntaDataHora(pergunta)) {
    return direto("deterministico", analiseDireta(agora.texto));
  }

  // Clima determinístico (Open-Meteo; sem cidade = Jundiaí/SP, dito na
  // resposta). v46: não consome análise.
  if (ehPerguntaClima(pergunta) &&
      !/\b(afeta|impacto|estrategia|compare|vale a pena|devo|explique|explica)\b/.test(normalizarTexto(pergunta))) {
    const clima = await responderClimaPainel(pergunta, agora);
    tempos.marcar("contextoExterno");
    return direto("deterministico", analiseDireta(clima.resposta));
  }

  // Rota determinística (OSRM). v46: não consome análise.
  const pedidoRota = analisarPedidoRota(pergunta);
  if (pedidoRota && !pedidoRota.origem) {
    return direto("deterministico", analiseDireta(
      `Para calcular distância e tempo até ${pedidoRota.destino}, me diga de onde você sai — ` +
      `ex.: "rota de Jundiaí, SP para ${pedidoRota.destino}". ` +
      "Por enquanto, você pode abrir o destino no mapa:",
      linksRota("", pedidoRota.destino, null)));
  }
  if (pedidoRota && pedidoRota.origem && pedidoRota.destino &&
      !/\b(afeta|impacto|estrategia|compare|vale a pena|devo)\b/.test(normalizarTexto(pergunta))) {
    try {
      const rota = await buscarRota(pedidoRota);
      tempos.marcar("contextoExterno");
      return direto("deterministico", analiseDireta(textoRota(pedidoRota, rota),
        linksRota(pedidoRota.origem, pedidoRota.destino, rota.destino)));
    } catch (e) {
      console.error("[painel-ia] rota falhou", e && e.message);
      tempos.marcar("contextoExterno");
      return direto("deterministico", analiseDireta(
        `Não consegui confirmar a rota de ${pedidoRota.origem} para ${pedidoRota.destino} agora ` +
        "(o endereço pode estar incompleto ou a fonte de mapas indisponível). " +
        "Confira os endereços ou abra direto no mapa:",
        linksRota(pedidoRota.origem, pedidoRota.destino, null)));
    }
  }

  // Taxa direta determinística (Banco Central). v46: não consome.
  if (ehPerguntaTaxaDireta(pergunta)) {
    try {
      const itens = await buscarTaxasBcb(agora);
      tempos.marcar("contextoExterno");
      return direto("deterministico", analiseDireta(textoTaxasBcb(itens, agora)));
    } catch (e) {
      console.error("[painel-ia] bcb falhou", e && e.message);
      tempos.marcar("contextoExterno");
      return direto("deterministico", analiseDireta(
        "Não consegui confirmar as taxas no Banco Central agora (fonte indisponível). " +
        "Tente de novo em alguns instantes — não vou inventar valor."));
    }
  }

  // Modo exemplo: teste sem chave/custo, sempre rotulado na tela.
  if (mock) {
    return json(req, 200, {
      ok: true, exemplo: true, naoConsumiu: true,
      analise: respostaExemplo(retrato, foco, pergunta),
      uso: { usadas: 0, limite, restantes: limite },
      diagnostico: tempos.fechar("mock", foco, true),
    });
  }
  if (!env("IA_API_KEY")) {
    tempos.fechar("erro-sem-chave", foco, true);
    return json(req, 503, {
      ok: false,
      code: "ia_sem_chave",
      message: "A IA ainda não está ligada: falta a chave IA_API_KEY nos Secrets do Supabase.",
    });
  }

  // Pergunta livre: contexto externo junto com o contador.
  const contextoPromise = contextoExterno(pergunta, agora)
    .then((contexto) => { tempos.marcar("contextoExterno"); return contexto; });
  const consumo = await consumirAnalise(req, limite);
  tempos.marcar("contador");
  if (consumo.erro) { tempos.fechar("erro-contador", foco, true); return consumo.erro; }
  const uso = consumo.uso;

  const executar = async (aoParcial) => {
    const contexto = await contextoPromise;
    const resultado = await chamarIA(retrato, foco, pergunta, { agora, ...contexto, conversa }, aoParcial, tempos);
    // Pergunta avulsa = só resposta (+ ações pedidas): zera o resto
    // mesmo se o modelo mandar resumo/alertas/lembretes junto.
    resultado.analise.resumo = "";
    resultado.analise.alertas = [];
    resultado.analise.lembretes = [];
    resultado.analise.acoes = (resultado.analise.acoes || []).slice(0, 2);
    if (!/\b(cobranca|cobrar|mensagem)\b/.test(normalizarTexto(pergunta)))
      resultado.analise.cobranca = "";
    if (!resultado.analise.resposta) {
      resultado.analise.resposta = "Não consegui montar a resposta agora. Tente de novo.";
    }
    resultado.analise.links = contexto.links || [];
    // Tokens fora do caminho da resposta (v45).
    const registrar = rpc("painel_ia_registrar_tokens", {
      p_tokens_entrada: resultado.tokensEntrada,
      p_tokens_saida: resultado.tokensSaida,
    }).catch((e) => console.error("[painel-ia] registrar tokens falhou", e.message));
    const runtime = globalThis.EdgeRuntime;
    if (runtime?.waitUntil) runtime.waitUntil(registrar); else await registrar;
    return {
      ok: true, exemplo: false, analise: resultado.analise, uso,
      diagnostico: tempos.fechar("modelo", foco, true,
        { entrada: resultado.tokensEntrada, saida: resultado.tokensSaida }),
    };
  };
  try {
    if (corpo.stream === true) {
      const codificador = new TextEncoder();
      const fluxo = new ReadableStream({
        async start(controlador) {
          const enviarEvento = (evento) => {
            try { controlador.enqueue(codificador.encode(JSON.stringify(evento) + "\n")); }
            catch (_) { /* aparelho desconectou */ }
          };
          try {
            const dados = await executar((campos) => enviarEvento({ tipo: "parcial", campos }));
            enviarEvento({ tipo: "final", dados });
          } catch (e) {
            try { await rpc("painel_ia_devolver_analise", {}); } catch (_) { /* log abaixo */ }
            console.error("[painel-ia] streaming falhou", e && e.message);
            tempos.fechar("erro-modelo", foco, true);
            enviarEvento({ tipo: "erro", message: "A IA não respondeu agora. Tente de novo em alguns instantes." });
          } finally {
            try { controlador.close(); } catch (_) { /* já fechado */ }
          }
        },
      });
      return new Response(fluxo, { headers: {
        ...corsHeaders(req),
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-Accel-Buffering": "no",
      } });
    }
    return json(req, 200, await executar());
  } catch (e) {
    // Falha do provedor não conta no limite: devolve o uso.
    try {
      await rpc("painel_ia_devolver_analise", {});
    } catch (erroDevolver) {
      console.error("[painel-ia] devolver uso falhou", erroDevolver.message);
    }
    tempos.fechar("erro-modelo", foco, true);
    const status = e.status || 0;
    return json(req, 502, {
      ok: false,
      code: "ia_provedor",
      message:
        status === 401
          ? "A chave da IA foi recusada pelo provedor. Confira a IA_API_KEY nos Secrets."
          : status === 429
            ? "A IA está sem crédito ou no limite do provedor agora. Confira o saldo na conta da IA."
            : "A IA não respondeu agora. Tente de novo em alguns instantes.",
    });
  }
});
