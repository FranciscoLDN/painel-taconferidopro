// Tá ConferidoPro — criar pagamento Mercado Pago (PREPARADO, desligado).
// Público (Verify JWT OFF): cliente escolhe produto/plano no site; preço é
// SEMPRE do catálogo abaixo (servidor), nunca do navegador.
// Único/parcelado: Checkout Pro via Orders (Pix/cartão/parcelado).
// Decisão de Francisco (2026-12-18): produto único em até 6x sem juros
// para o cliente; a taxa do parcelamento é assumida pelo vendedor.
// Correção 2026-12-18 (502 mp_sem_link + "Ops, ocorreu um erro" no cartão):
// teto de 6x num valor de teste de R$ 1 é inválido (parcela mínima), a
// Orders recusava e caía na Preferences com sandbox_init_point (legado,
// quebra no pagamento). Agora: Orders é o caminho principal (o que já
// funcionou ponta a ponta), teto `installments.max` só entra em valor
// real que comporta 6 parcelas; fallback Preferences usa init_point
// (nunca sandbox_init_point) com `payment_methods.installments: 6`.
// Recorrência: assinatura sem plano (preapproval pending -> init_point,
// cliente autoriza no Mercado Pago; cartão nunca passa por aqui).
// Só cria venda PENDENTE em painel_vendas. Quem libera é o webhook.
// Desligado por padrão: exige CHECKOUT_ATIVO=true + ambiente explícito.
const CATALOGO: Record<string, { nome: string; valor: number; recorrente: boolean }> = {
  contemplapro: { nome: "ContemplaPro — pagamento único", valor: 297, recorrente: false },
  "contemplapro-99": { nome: "ContemplaPro — mensal", valor: 99, recorrente: true },
  essencial: { nome: "Gestão Essencial — mensal", valor: 79, recorrente: true },
  "pro-197": { nome: "Gestão Pro — mensal", valor: 197, recorrente: true },
  "pro-297": { nome: "Gestão Pro — mensal", valor: 297, recorrente: true },
  "imobpro-149": { nome: "ImobPro Imobiliária — mensal (gerente + até 2 corretores)", valor: 149, recorrente: true },
  "imobpro-249": { nome: "ImobPro Imobiliária — mensal (gerente + até 9 corretores)", valor: 249, recorrente: true },
};
const MAX_PARCELAS_PRODUTO_UNICO = 6;
const PRODUTO_PAINEL: Record<string, string> = {
  contemplapro: "contemplapro", "contemplapro-99": "contemplapro", essencial: "essencial",
  "pro-197": "pro", "pro-297": "pro", "imobpro-149": "imobpro", "imobpro-249": "imobpro",
};

const ORIGENS_PERMITIDAS = [
  "https://taconferidopro.com.br",
  "https://painel-taconferidopro.vercel.app",
];
let origemAtual = ORIGENS_PERMITIDAS[0];
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": origemAtual,
      "Vary": "Origin",
      "Access-Control-Allow-Headers": "content-type, apikey, authorization",
      "Access-Control-Allow-Methods": "POST, OPTIONS" },
  });
}
const tentativas = new Map<string, number[]>();
function excedeu(chave: string) {
  const agora = Date.now();
  const r = (tentativas.get(chave) ?? []).filter((t) => agora - t < 3600_000);
  r.push(agora); tentativas.set(chave, r);
  if (tentativas.size > 5000) tentativas.clear();
  return r.length > 10;
}

Deno.serve(async (req) => {
  const origem = req.headers.get("origin") ?? "";
  origemAtual = ORIGENS_PERMITIDAS.includes(origem) ? origem : ORIGENS_PERMITIDAS[0];
  if (req.method === "OPTIONS") return json({});
  if (req.method !== "POST") return json({ error: "Método não suportado." }, 405);

  const ativo = Deno.env.get("CHECKOUT_ATIVO") === "true";
  const ambiente = (Deno.env.get("CHECKOUT_AMBIENTE") ?? "").toLowerCase();
  const token = (Deno.env.get("MERCADO_PAGO_ACCESS_TOKEN") ?? "").trim();
  const ownerId = (Deno.env.get("PAINEL_OWNER_ID") ?? "").trim();
  if (!ativo || !["teste", "producao"].includes(ambiente) || !token || !ownerId) {
    return json({ error: "Compra automática ainda não está ativa. Fale no WhatsApp para comprar." }, 503);
  }
  if (ambiente === "teste" && Deno.env.get("CHECKOUT_PERMITIR_TESTE") !== "true") {
    return json({ error: "Ambiente de teste não liberado." }, 503);
  }

  const corpo = await req.json().catch(() => null);
  if (!corpo || String(corpo.website ?? "").trim()) return json({ error: "Dados inválidos." }, 400);
  const plano = CATALOGO[String(corpo.plano ?? "")];
  const empresa = String(corpo.empresa ?? "").trim();
  const email = String(corpo.email ?? "").trim().toLowerCase();
  const contato = String(corpo.contato ?? "").replace(/\D/g, "");
  if (!plano) return json({ error: "Produto inválido." }, 400);
  if (empresa.length < 2 || empresa.length > 120) return json({ error: "Informe o nome da empresa." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: "Informe um e-mail válido." }, 400);
  if (corpo.aceiteTermos !== true) return json({ error: "É preciso aceitar os termos para comprar." }, 400);

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "sem-ip";
  if (excedeu(`${ip}|${email}`)) return json({ error: "Muitas tentativas. Aguarde e tente de novo." }, 429);

  // Valor simbólico SÓ em teste (secret), para validar ponta a ponta.
  const valorTeste = Number(Deno.env.get("CHECKOUT_VALOR_TESTE") ?? "");
  const valor = ambiente === "teste" && valorTeste > 0 && valorTeste <= 10 ? valorTeste : plano.valor;

  const vendaId = crypto.randomUUID();
  const hoje = new Date().toISOString().slice(0, 10);
  const venda = {
    id: vendaId, exemplo: false, produto: PRODUTO_PAINEL[String(corpo.plano)],
    cliente: empresa, contato, email, valor: plano.valor,
    forma: plano.recorrente ? "recorrencia" : "pix", parcelas: 1, parcelasPagas: 0,
    diaVencimento: Number(hoje.slice(8, 10)), dataVenda: hoje, proximoVencimento: hoje,
    status: "pendente", obs: `Checkout Mercado Pago (${ambiente}) — aguardando pagamento.`,
    historico: [], checkout: { plano: String(corpo.plano), ambiente, valorCobrado: valor,
      ...(plano.recorrente ? {} : { maxParcelas: MAX_PARCELAS_PRODUTO_UNICO,
        parcelamentoSemJuros: true, taxaParcelamento: "vendedor" }),
    } as Record<string, unknown>,
  };

  const supaUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const ins = await fetch(`${supaUrl}/rest/v1/painel_vendas`, {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ id: vendaId, owner_id: ownerId, dados: venda }),
  }).catch(() => null);
  if (!ins?.ok) return json({ error: "Não foi possível iniciar a compra agora." }, 500);

  const site = "https://taconferidopro.com.br";
  // Retorno pós-pagamento: página de obrigado orientando a conferir o
  // email com os dados de acesso (falha/pendente têm mensagem própria).
  const obrigado = `${site}/obrigado.html`;
  let urlPagamento = "";
  let referenciaMp = "";
  let viaMp = "";
  // Erro do MP para o log, sem segredos: só http, código, mensagem e causas
  // (truncados). Nunca token, email ou corpo inteiro da resposta.
  const erroMp = (http: number, d: any) => ({
    http,
    codigo: String(d?.error ?? d?.code ?? "").slice(0, 80),
    mensagem: String(d?.message ?? "").slice(0, 200),
    causas: (Array.isArray(d?.cause) ? d.cause : []).slice(0, 3).map((c: any) => ({
      codigo: String(c?.code ?? "").slice(0, 40),
      descricao: String(c?.description ?? c?.message ?? "").slice(0, 160),
    })),
  });
  const chamarMp = async (caminho: string, corpoMp: unknown, chave: string) => {
    const r = await fetch(`https://api.mercadopago.com${caminho}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json",
        "X-Idempotency-Key": chave },
      body: JSON.stringify(corpoMp),
    }).catch(() => null);
    const d = r ? await r.json().catch(() => null) : null;
    return { http: r?.status ?? 0, d };
  };
  const errosMp: Record<string, unknown> = {};
  if (plano.recorrente) {
    const { http, d } = await chamarMp("/preapproval", {
      reason: plano.nome.slice(0, 60), external_reference: vendaId, payer_email: email,
      back_url: `${obrigado}?status=assinatura`,
      auto_recurring: { frequency: 1, frequency_type: "months",
        transaction_amount: valor, currency_id: "BRL" },
      status: "pending",
    }, vendaId);
    urlPagamento = String(d?.init_point ?? "");
    referenciaMp = String(d?.id ?? "");
    viaMp = "preapproval";
    if (!urlPagamento) errosMp.preapproval = erroMp(http, d);
  } else {
    // 1) Orders (caminho provado ponta a ponta). Teto de 6x em
    //    payment_methods.installments.max SÓ quando o valor comporta
    //    6 parcelas (preço real); no teste de R$ 1 o campo é omitido,
    //    pois parcela abaixo do mínimo faz a Orders recusar o link.
    //    Sem juros para o cliente: conta em Parcelado Vendedor.
    const tetoParcelas = valor >= MAX_PARCELAS_PRODUTO_UNICO * 5
      ? { payment_methods: { installments: { max: MAX_PARCELAS_PRODUTO_UNICO } } }
      : {};
    const ord = await chamarMp("/v1/orders", {
      type: "online", processing_mode: "manual", capture_mode: "automatic_async",
      total_amount: valor.toFixed(2), external_reference: vendaId,
      description: plano.nome, payer: { email },
      items: [{ title: plano.nome, quantity: 1, unit_price: valor.toFixed(2) }],
      config: { online: { success_url: `${obrigado}?status=sucesso`,
        pending_url: `${obrigado}?status=pendente`, failure_url: `${obrigado}?status=falha`,
        auto_return: "approved", ...tetoParcelas } } }, `${vendaId}-orders`);
    urlPagamento = String(ord.d?.checkout_url ?? "");
    referenciaMp = String(ord.d?.id ?? "");
    viaMp = "orders";
    if (!urlPagamento.startsWith("https://")) {
      errosMp.orders = erroMp(ord.http, ord.d);
      console.log(JSON.stringify({ fonte: "criar-pagamento", evento: "mp_orders_sem_link",
        ambiente, plano: String(corpo.plano), vendaId: vendaId.slice(0, 6) + "…",
        erro: errosMp.orders }));
      // 2) Fallback Preferences (Checkout Pro clássico), onde o teto é
      //    payment_methods.installments. Mantém até 6x e a mesma
      //    external_reference, então o webhook confirma do mesmo jeito
      //    (evento payment com external_reference da venda).
      const pref = await chamarMp("/checkout/preferences", {
        items: [{ title: plano.nome, quantity: 1, unit_price: valor, currency_id: "BRL" }],
        payer: { email },
        external_reference: vendaId,
        back_urls: { success: `${obrigado}?status=sucesso`,
          pending: `${obrigado}?status=pendente`, failure: `${obrigado}?status=falha` },
        auto_return: "approved",
        notification_url: `${supaUrl}/functions/v1/mercadopago-webhook`,
        payment_methods: { installments: MAX_PARCELAS_PRODUTO_UNICO },
      }, `${vendaId}-preferences`);
      // init_point sempre: sandbox_init_point é legado e quebra no
      // pagamento com cartão de teste ("Ops, ocorreu um erro").
      urlPagamento = String(pref.d?.init_point ?? "");
      referenciaMp = String(pref.d?.id ?? "");
      viaMp = "preferences";
      if (!urlPagamento.startsWith("https://")) errosMp.preferences = erroMp(pref.http, pref.d);
    }
  }
  if (!urlPagamento.startsWith("https://")) {
    // Log seguro (sem token/email): http e código do MP ajudam a distinguir
    // token de outro ambiente, conta sem verificação etc.
    console.log(JSON.stringify({ fonte: "criar-pagamento", evento: "mp_sem_link",
      ambiente, plano: String(corpo.plano), vendaId: vendaId.slice(0, 6) + "…",
      erros: errosMp }));
    venda.status = "cancelado";
    venda.obs = `Checkout Mercado Pago (${ambiente}) — link não gerado, tentativa encerrada.`;
    await fetch(`${supaUrl}/rest/v1/painel_vendas?id=eq.${vendaId}`, {
      method: "PATCH",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ dados: venda }),
    }).catch(() => null);
    return json({ error: "Não foi possível abrir o pagamento agora. Tente de novo." }, 502);
  }
  console.log(JSON.stringify({ fonte: "criar-pagamento", evento: "link_gerado",
    ambiente, plano: String(corpo.plano), valor, via: viaMp, tetoParcelas: !plano.recorrente && valor >= MAX_PARCELAS_PRODUTO_UNICO * 5,
    vendaId: vendaId.slice(0, 6) + "…",
    referenciaMp: referenciaMp.slice(0, 6) + "…" }));
  // Anota a referência do MP na venda (webhook também acha pela external_reference).
  venda.checkout = { ...venda.checkout, referenciaMp, viaMp };
  await fetch(`${supaUrl}/rest/v1/painel_vendas?id=eq.${vendaId}`, {
    method: "PATCH",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ dados: venda }),
  }).catch(() => null);

  return json({ urlPagamento, vendaId });
});
