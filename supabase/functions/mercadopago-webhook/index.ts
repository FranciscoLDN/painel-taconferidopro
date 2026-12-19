// Tá ConferidoPro — webhook Mercado Pago (PREPARADO, desligado).
// Público (Verify JWT OFF), protegido em camadas:
// 1. assinatura x-signature (HMAC com MERCADO_PAGO_WEBHOOK_SECRET);
// 2. nunca confia no corpo: consulta order/assinatura/pagamento na API;
// 3. external_reference = id da venda em painel_vendas;
// 4. idempotência: tabela painel_checkout_eventos (unique provedor+evento);
// 5. aprovado -> venda paga + liberação em painel_liberacoes;
//    estorno/chargeback/cancelamento -> bloqueio suave registrado.
// Sem token/segredo responde 503 (MP repete depois; nada se perde).
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
async function hmacHex(segredo: string, texto: string) {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(texto));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Log seguro p/ os Logs da Edge Function: nunca token, segredo, email ou corpo inteiro.
function logSeguro(evento: string, dados: Record<string, unknown> = {}) {
  const mascara = (v: unknown) => {
    const t = String(v ?? "");
    return t.length > 10 ? `${t.slice(0, 6)}…${t.slice(-4)}` : t;
  };
  const limpo: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(dados)) {
    limpo[k] = /id$/i.test(k) || k === "vendaId" ? mascara(v) : v;
  }
  console.log(JSON.stringify({ fonte: "mercadopago-webhook", evento, ...limpo }));
}
function igualConstante(a: string, b: string) {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}
async function assinaturaOk(req: Request, dataIdQuery: string, segredo: string) {
  const header = req.headers.get("x-signature") ?? "";
  const partes: Record<string, string> = {};
  for (const p of header.split(",")) {
    const i = p.indexOf("=");
    if (i > 0) partes[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  const ts = partes.ts ?? "", v1 = (partes.v1 ?? "").toLowerCase();
  if (!ts || !v1) { logSeguro("assinatura_sem_ts_ou_v1"); return false; }
  // O MP manda ts em segundos em uns exemplos e em milissegundos (13 dígitos)
  // em outros. Normalizar: sem isso o anti-replay rejeitava TODA notificação
  // com ts em ms (causa provável da venda de teste seguir pendente).
  const tsNum = Number(ts);
  const tsSeg = tsNum > 1e11 ? tsNum / 1000 : tsNum;
  if (!Number.isFinite(tsSeg) || Math.abs(Date.now() / 1000 - tsSeg) > 600) {
    logSeguro("assinatura_ts_fora_da_janela", { tsDigitos: ts.length });
    return false; // anti-replay 10 min
  }
  // Manifest oficial: pares ausentes são OMITIDOS (não vão vazios).
  // data.id assinado é o da query string, em minúsculas.
  const requestId = req.headers.get("x-request-id") ?? "";
  let manifest = "";
  if (dataIdQuery) manifest += `id:${dataIdQuery.toLowerCase()};`;
  if (requestId) manifest += `request-id:${requestId};`;
  manifest += `ts:${ts};`;
  const ok = igualConstante(await hmacHex(segredo.trim(), manifest), v1);
  if (!ok) logSeguro("assinatura_invalida", { temDataIdQuery: !!dataIdQuery, temRequestId: !!requestId });
  return ok;
}

const supaUrl = () => Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
async function rest(caminho: string, init: RequestInit = {}) {
  return fetch(`${supaUrl()}/rest/v1/${caminho}`, {
    ...init,
    headers: { apikey: serviceKey(), Authorization: `Bearer ${serviceKey()}`,
      "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}
async function mp(caminho: string, token: string) {
  const r = await fetch(`https://api.mercadopago.com${caminho}`,
    { headers: { Authorization: `Bearer ${token.trim()}` } }).catch(() => null);
  if (!r) { logSeguro("mp_sem_resposta", { caminho: caminho.split("/").slice(0, 3).join("/") }); return null; }
  const dados = await r.json().catch(() => null);
  if (!r.ok) {
    // 401/403 aqui = token de outro ambiente (teste x produção) ou revogado.
    // 404 = id de outro ambiente/conta. Sem token no log.
    logSeguro("mp_erro", { http: r.status, codigo: dados?.code ?? dados?.error ?? "",
      caminho: caminho.split("/").slice(0, 3).join("/") });
    return null;
  }
  return dados;
}
const hoje = () => new Date().toISOString().slice(0, 10);
function maisUmMes(iso: string) {
  const d = new Date(iso + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}
function usuarioDe(empresa: string) {
  return empresa.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "cliente";
}
function senhaProvisoria() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map((b) => abc[b % abc.length]).join("");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método não suportado." }, 405);
  const token = Deno.env.get("MERCADO_PAGO_ACCESS_TOKEN") ?? "";
  const segredo = Deno.env.get("MERCADO_PAGO_WEBHOOK_SECRET") ?? "";
  if (!token || !segredo) return json({ error: "Checkout ainda não configurado." }, 503);

  const corpo = await req.json().catch(() => ({}));
  const url = new URL(req.url);
  const acao = String(corpo.action ?? "");
  const tipo = String(corpo.type ?? corpo.topic ?? url.searchParams.get("type") ??
    url.searchParams.get("topic") ?? acao.split(".")[0] ?? "").toLowerCase();
  const dataIdQuery = String(url.searchParams.get("data.id") ?? "");
  const dataId = dataIdQuery || String(corpo.data?.id ?? "");
  logSeguro("recebido", { tipo, acao, dataId, liveMode: corpo.live_mode ?? null,
    temAssinatura: !!req.headers.get("x-signature") });
  if (!dataId) { logSeguro("ignorado_sem_data_id", { tipo, acao }); return json({ ignorado: "sem data.id" }); }
  if (!(await assinaturaOk(req, dataIdQuery, segredo))) return json({ error: "Assinatura inválida." }, 401);

  // Resolve venda + estado real consultando a API (nunca o corpo).
  let vendaId = "", aprovado = false, revogar = false, valorPago = 0, forma = "pix";
  // Order também chega com type=order/action=order.processed; id ORD… sem
  // tipo reconhecido cai aqui também (não descartar por formato do evento).
  if (tipo.includes("order") || /^ord/i.test(dataId)) {
    const order = await mp(`/v1/orders/${encodeURIComponent(dataId)}`, token);
    if (!order) return json({ error: "Não foi possível confirmar agora." }, 502);
    vendaId = String(order.external_reference ?? corpo.data?.external_reference ?? "");
    valorPago = Number(order.total_paid_amount ?? order.total_amount) || 0;
    const pagamentos = order.transactions?.payments ?? [];
    const pagAprovado = pagamentos.some((p: any) =>
      ["approved", "accredited", "processed"].includes(String(p.status ?? "")) ||
      String(p.status_detail ?? "") === "accredited");
    const status = String(order.status ?? ""), detalhe = String(order.status_detail ?? "");
    revogar = /refund|charged?_back|cancel/i.test(`${status}/${detalhe}`);
    aprovado = !revogar && (status === "processed" || detalhe === "accredited" || pagAprovado);
    const metodo = pagamentos[0]?.payment_method ?? {};
    forma = /pix/i.test(`${metodo.id ?? ""} ${metodo.type ?? ""}`) ? "pix" : "cartao";
    logSeguro("order_consultada", { dataId, status, detalhe, aprovado, revogar, valorPago,
      temExternalReference: !!vendaId });
  } else if (tipo.includes("preapproval") || tipo.includes("subscription")) {
    const sub = tipo.includes("authorized_payment")
      ? await mp(`/authorized_payments/${encodeURIComponent(dataId)}`, token)
      : await mp(`/preapproval/${encodeURIComponent(dataId)}`, token);
    if (!sub) return json({ error: "Não foi possível confirmar agora." }, 502);
    const preapprovalId = String(sub.preapproval_id ?? sub.id ?? "");
    const assinatura = sub.preapproval_id ? await mp(`/preapproval/${preapprovalId}`, token) : sub;
    vendaId = String(assinatura?.external_reference ?? "");
    valorPago = Number(sub.transaction_amount ?? assinatura?.auto_recurring?.transaction_amount) || 0;
    aprovado = String(assinatura?.status ?? "") === "authorized" &&
      !["cancelled", "paused"].includes(String(sub.status ?? ""));
    revogar = ["cancelled", "paused"].includes(String(assinatura?.status ?? ""));
    forma = "recorrencia";
  } else if (tipo.includes("payment")) {
    const pag = await mp(`/v1/payments/${encodeURIComponent(dataId)}`, token);
    if (!pag) return json({ error: "Não foi possível confirmar agora." }, 502);
    vendaId = String(pag.external_reference ?? "");
    if (!vendaId && pag.order?.id) {
      // Pagamento de Checkout Pro/Orders: a referência pode estar só na order.
      const order = await mp(`/v1/orders/${encodeURIComponent(String(pag.order.id))}`, token);
      vendaId = String(order?.external_reference ?? "");
      if (!vendaId) {
        const mo = await mp(`/merchant_orders/${encodeURIComponent(String(pag.order.id))}`, token);
        vendaId = String(mo?.external_reference ?? "");
      }
    }
    valorPago = Number(pag.transaction_amount) || 0;
    logSeguro("pagamento_consultado", { dataId, status: pag.status ?? "",
      temExternalReference: !!vendaId, valorPago });
    aprovado = pag.status === "approved";
    revogar = ["refunded", "charged_back", "cancelled"].includes(String(pag.status ?? ""));
    forma = String(pag.payment_type_id ?? "").includes("pix") ||
      String(pag.payment_method_id ?? "") === "pix" ? "pix" : "cartao";
  } else {
    logSeguro("ignorado_tipo_desconhecido", { tipo, acao, dataId });
    return json({ ignorado: `tipo ${tipo}` });
  }
  if (!vendaId) {
    logSeguro("ignorado_sem_external_reference", { tipo, acao, dataId });
    return json({ ignorado: "sem external_reference" });
  }

  // Idempotência: mesmo evento não libera duas vezes.
  const eventoChave = `${tipo}:${dataId}:${aprovado ? "ok" : revogar ? "revogar" : "outro"}`;
  const insEvento = await rest("painel_checkout_eventos", {
    method: "POST", headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ id: eventoChave, venda_id: vendaId, tipo, dados: { dataId } }),
  }).catch(() => null);
  // 409 = evento já registrado. NÃO parar aqui: se a 1ª vez falhou depois do
  // registro (ou o painel sobrescreveu o "pago"), a repetição do MP precisa
  // conseguir concluir. As atualizações abaixo são idempotentes.
  if (insEvento && insEvento.status === 409) logSeguro("evento_repetido_reprocessando", { tipo, dataId });
  else if (!insEvento?.ok) {
    logSeguro("evento_nao_registrado", { http: insEvento?.status ?? 0 });
    return json({ error: "Não foi possível registrar o evento." }, 500);
  }

  const rVenda = await rest(`painel_vendas?id=eq.${encodeURIComponent(vendaId)}&select=id,owner_id,dados`);
  const linhas = rVenda.ok ? await rVenda.json().catch(() => []) : [];
  const linha = linhas?.[0];
  if (!linha) {
    logSeguro("venda_nao_encontrada", { vendaId, tipo, dataId });
    return json({ ignorado: "venda não encontrada" });
  }
  const venda = linha.dados ?? {};

  if (aprovado) {
    const recorrente = venda.forma === "recorrencia";
    venda.status = recorrente ? "pendente" : "pago";
    venda.forma = recorrente ? "recorrencia" : forma;
    const esperado = Number(venda.checkout?.valorCobrado ?? venda.valor) || 0;
    if (valorPago > 0 && esperado > 0 && valorPago + 0.01 < esperado) {
      logSeguro("valor_pago_menor_que_esperado", { vendaId, valorPago, esperado });
    }
    venda.checkout = { ...(venda.checkout ?? {}), status: "confirmado",
      confirmadoEm: new Date().toISOString(), referenciaMp: dataId, valorPago };
    venda.atualizadoEm = new Date().toISOString();
    if (!(venda.historico ?? []).some((h: any) => h.refMp === dataId)) {
      venda.historico = [...(venda.historico ?? []),
        { data: hoje(), valor: venda.valor, forma: venda.forma, refMp: dataId,
          obs: "Mercado Pago confirmado (webhook)" }];
    }
    if (recorrente) venda.proximoVencimento = maisUmMes(hoje());
    else venda.proximoVencimento = "";
    const rPatch = await rest(`painel_vendas?id=eq.${encodeURIComponent(vendaId)}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ dados: venda }),
    }).catch(() => null);
    if (!rPatch?.ok) {
      logSeguro("venda_patch_falhou", { vendaId, http: rPatch?.status ?? 0 });
      return json({ error: "Não foi possível atualizar a venda." }, 500); // MP repete
    }
    logSeguro("venda_marcada_paga", { vendaId, forma: venda.forma, recorrente });
    // Liberação (cria se não existir; reativa se bloqueada).
    const rLib = await rest(`painel_liberacoes?select=id,dados`);
    const libs = rLib.ok ? await rLib.json().catch(() => []) : [];
    const existente = (libs ?? []).find((l: any) => l.dados?.vendaId === vendaId);
    const validade = recorrente ? venda.proximoVencimento : "";
    if (existente) {
      existente.dados.status = "liberado"; existente.dados.validade = validade;
      await rest(`painel_liberacoes?id=eq.${encodeURIComponent(existente.id)}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ dados: existente.dados }),
      });
    } else {
      const libId = crypto.randomUUID();
      await rest("painel_liberacoes", {
        method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ id: libId, owner_id: linha.owner_id, dados: {
          id: libId, exemplo: false, vendaId, produto: venda.produto, empresa: venda.cliente,
          contato: venda.contato, email: venda.email ?? "", usuario: usuarioDe(venda.cliente ?? ""),
          senhaProvisoria: senhaProvisoria(), validade, status: "liberado",
          obs: "Liberado automaticamente pelo webhook Mercado Pago. Enviar credencial ao cliente.",
          historico: [{ data: hoje(), acao: "liberado", obs: "Pagamento confirmado" }],
        } }),
      });
    }
  } else if (revogar) {
    const rLib = await rest(`painel_liberacoes?select=id,dados`);
    const libs = rLib.ok ? await rLib.json().catch(() => []) : [];
    const existente = (libs ?? []).find((l: any) => l.dados?.vendaId === vendaId);
    if (existente) {
      existente.dados.status = "bloqueado";
      existente.dados.historico = [...(existente.dados.historico ?? []),
        { data: hoje(), acao: "bloqueado", obs: "Estorno/cancelamento no Mercado Pago" }];
      await rest(`painel_liberacoes?id=eq.${encodeURIComponent(existente.id)}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ dados: existente.dados }),
      });
    }
  }
  logSeguro("concluido", { vendaId, aprovado, revogar });
  return json({ ok: true, aprovado, revogar });
});
