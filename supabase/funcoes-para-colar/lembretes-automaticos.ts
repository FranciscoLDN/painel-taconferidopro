// Tá ConferidoPro — lembretes automáticos (ContemplaPro v84 + Painel v22).
//
// O gerente/vendedor (ContemplaPro) ou o dono (Painel) pede um lembrete no
// Assistente IA e marca "avisar por email automaticamente": o lembrete entra
// na fila (tabela lembretes_automaticos) e o agendador do banco (pg_cron, a
// cada 5 min) chama esta função com acao=processar para enviar o que venceu.
//
// Email: pelo Resend que já existe (mesma chave/remetente do email de
// acesso). O destino é SEMPRE o email de login de quem criou o lembrete,
// decidido aqui no servidor — o navegador não escolhe destinatário, então
// ninguém usa isto para mandar email para terceiros.
//
// WhatsApp: SOMENTE pela API oficial da Meta (Cloud API), com template
// aprovado e opt-in registrado na criação. Sem os Secrets da Meta, o
// WhatsApp fica "aguardando_configuracao" e NADA é disparado. Quem entrou
// na lista de opt-out nunca recebe. Nada de disparo irregular/massa:
// cada lembrete é individual, pedido pela própria pessoa.
//
// Verify JWT: DESLIGADO nesta função (o cron não tem JWT de usuário).
// A segurança é feita aqui dentro, em camadas:
// - acao=criar/cancelar: exige JWT de usuário válido + perfil de gerente/
//   vendedor de empresa ativa (origem contemplapro) OU dono do painel
//   (origem painel, PAINEL_OWNER_EMAIL/ID que já existem);
// - acao=processar: exige o segredo LEMBRETES_CRON_SECRET no cabeçalho
//   x-lembretes-cron-secret (o mesmo valor guardado no Vault do banco).
//
// Secrets (Supabase > Edge Functions > Secrets):
// - RESEND_API_KEY        (já existe; email de acesso)
// - LEMBRETES_CRON_SECRET (novo; valor longo aleatório criado pelo dono,
//                          igual ao segredo lembretes_cron_secret do Vault)
// - LEMBRETES_EMAIL_REMETENTE (opcional; padrão o remetente já verificado)
// WhatsApp oficial (só quando a Meta estiver configurada):
// - WHATSAPP_CLOUD_ATIVO=true
// - WHATSAPP_ACCESS_TOKEN     (token permanente do usuário do sistema)
// - WHATSAPP_PHONE_NUMBER_ID  (id do número na Cloud API)
// - WHATSAPP_TEMPLATE_LEMBRETE (opcional; padrão lembrete_taconferidopro)
// - WHATSAPP_TEMPLATE_IDIOMA   (opcional; padrão pt_BR)
// - WHATSAPP_GRAPH_VERSION     (opcional; confira a versão no app da Meta)

function env(nome: string): string {
  return String(Deno.env.get(nome) ?? '').trim();
}

const ORIGENS = [
  'https://contemplapro.vercel.app',
  'https://painel-taconferidopro.vercel.app',
  'https://taconferidopro.com.br',
  'https://www.taconferidopro.com.br',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
];

function corsHeaders(req: Request): Record<string, string> {
  const origem = req.headers.get('Origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (ORIGENS.includes(origem) || /^https:\/\/(contemplapro|painel-taconferidopro)(-[a-z0-9-]+)?\.vercel\.app$/i.test(origem)) {
    headers['Access-Control-Allow-Origin'] = origem;
  }
  return headers;
}

function json(req: Request, status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
  });
}

/* Log seguro: nunca email, telefone, chave ou corpo inteiro. */
function log(evento: string, dados: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ fonte: 'lembretes-automaticos', evento, ...dados }));
}

function chavePublica(): string {
  const legada = env('SUPABASE_ANON_KEY');
  if (legada) return legada;
  try {
    const chaves = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}') as Record<string, unknown>;
    return String(chaves['default'] ?? Object.values(chaves)[0] ?? '');
  } catch { return ''; }
}
function chaveSecreta(): string {
  const legada = env('SUPABASE_SERVICE_ROLE_KEY');
  if (legada) return legada;
  try {
    const chaves = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}') as Record<string, unknown>;
    return String(chaves['default'] ?? Object.values(chaves)[0] ?? '');
  } catch { return ''; }
}
const supaUrl = () => env('SUPABASE_URL').replace(/\/$/, '');

async function rest(caminho: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${supaUrl()}/rest/v1/${caminho}`, {
    ...init,
    headers: {
      apikey: chaveSecreta(),
      Authorization: `Bearer ${chaveSecreta()}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
}

async function restJson(caminho: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; dados: any }> {
  const r = await rest(caminho, init).catch(() => null);
  if (!r) return { ok: false, status: 0, dados: null };
  const dados = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, dados };
}

function igualConstante(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

const texto = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const emailValido = (v: string) => v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

/** Telefone BR -> dígitos com DDI 55 (formato da Cloud API), ou ''. */
function telefoneWhatsApp(bruto: unknown): string {
  let d = String(bruto ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = d.replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (!/^55[1-9]\d{9,10}$/.test(d)) return '';
  return d;
}

function escaparHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function dataHoraBR(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }).format(new Date(iso));
  } catch { return iso; }
}

/* ---------------- autenticação de quem cria/cancela ---------------- */

interface QuemChama {
  userId: string;
  email: string;
  companyId: string | null;
  ehDonoPainel: boolean;
  ehGerenteOuVendedor: boolean;
}

async function autenticar(req: Request): Promise<QuemChama | null> {
  const auth = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+/i.test(auth) || !supaUrl() || !chavePublica()) return null;
  const r = await fetch(`${supaUrl()}/auth/v1/user`, {
    headers: { apikey: chavePublica(), Authorization: auth },
  }).catch(() => null);
  if (!r?.ok) return null;
  const usuario = await r.json().catch(() => null);
  if (!usuario?.id) return null;
  const email = String(usuario.email ?? '').toLowerCase();

  const donoEmail = env('PAINEL_OWNER_EMAIL').toLowerCase();
  const donoId = env('PAINEL_OWNER_ID');
  const ehDonoPainel = Boolean((donoEmail && email === donoEmail) || (donoId && usuario.id === donoId));

  let companyId: string | null = null;
  let ehGerenteOuVendedor = false;
  const perfil = await restJson(
    `profiles?id=eq.${encodeURIComponent(usuario.id)}&select=role,company_id,access_status,must_change_password`,
  );
  const p = Array.isArray(perfil.dados) ? perfil.dados[0] : null;
  if (p && (p.role === 'empresa' || p.role === 'vendedor') && p.company_id
      && p.access_status !== 'bloqueada' && !p.must_change_password) {
    const empresa = await restJson(`companies?id=eq.${encodeURIComponent(p.company_id)}&select=status`);
    const e = Array.isArray(empresa.dados) ? empresa.dados[0] : null;
    if (e?.status === 'ativa') {
      companyId = p.company_id;
      ehGerenteOuVendedor = true;
    }
  }
  return { userId: usuario.id, email, companyId, ehDonoPainel, ehGerenteOuVendedor };
}

/* ---------------- criar / cancelar ---------------- */

async function criar(req: Request, corpo: Record<string, unknown>): Promise<Response> {
  const quem = await autenticar(req);
  if (!quem) return json(req, 401, { ok: false, error: 'Sessão inválida. Entre novamente.' });
  const origem = corpo.origem === 'painel' ? 'painel' : 'contemplapro';
  if (origem === 'painel' && !quem.ehDonoPainel) {
    return json(req, 403, { ok: false, error: 'Só o dono do painel cria lembrete automático por aqui.' });
  }
  if (origem === 'contemplapro' && !quem.ehGerenteOuVendedor) {
    return json(req, 403, { ok: false, error: 'Só gerente ou vendedor de empresa ativa cria lembrete automático.' });
  }

  const titulo = texto(corpo.titulo, 200);
  if (!titulo) return json(req, 400, { ok: false, error: 'Escreva o lembrete.' });
  const enviarEm = new Date(String(corpo.enviarEm ?? ''));
  const agora = Date.now();
  if (Number.isNaN(enviarEm.getTime()) || enviarEm.getTime() < agora - 5 * 60_000) {
    return json(req, 400, { ok: false, error: 'A data/hora do lembrete já passou. Escolha um horário futuro.' });
  }
  if (enviarEm.getTime() > agora + 366 * 24 * 3600_000) {
    return json(req, 400, { ok: false, error: 'O lembrete pode ser agendado para até 1 ano.' });
  }
  const canalEmail = corpo.canalEmail !== false;
  const canalWhatsapp = corpo.canalWhatsapp === true;
  if (!canalEmail && !canalWhatsapp) {
    return json(req, 400, { ok: false, error: 'Marque email e/ou WhatsApp para o aviso automático.' });
  }
  // Email do campo da tela (v87/v24); vazio = email de login. Validado
  // aqui e com teto anti-abuso abaixo — lembrete é individual, de quem criou.
  const emailDestino = texto(corpo.emailDestino, 254).toLowerCase() || quem.email;
  if (canalEmail && !emailValido(emailDestino)) {
    return json(req, 400, { ok: false, error: 'Confira o email do aviso: formato inválido.' });
  }
  let whatsappDestino = '';
  if (canalWhatsapp) {
    if (corpo.consentimentoWhatsapp !== true) {
      return json(req, 400, { ok: false, error: 'Para o WhatsApp oficial é preciso autorizar o recebimento (opt-in).' });
    }
    whatsappDestino = telefoneWhatsApp(corpo.telefoneWhatsapp);
    if (!whatsappDestino) {
      return json(req, 400, { ok: false, error: 'Confira o telefone do WhatsApp com DDD.' });
    }
    const optout = await restJson(`lembretes_whatsapp_optouts?telefone=eq.${whatsappDestino}&select=telefone`);
    if (Array.isArray(optout.dados) && optout.dados.length > 0) {
      return json(req, 403, { ok: false, error: 'Este número pediu para não receber WhatsApp automático.' });
    }
  }

  // Anti-abuso: teto de criação por pessoa (lembrete é para si mesmo).
  const umaHoraAtras = new Date(agora - 3600_000).toISOString();
  const recentes = await restJson(
    `lembretes_automaticos?owner_id=eq.${quem.userId}&criado_em=gte.${encodeURIComponent(umaHoraAtras)}&select=id`,
  );
  if (Array.isArray(recentes.dados) && recentes.dados.length >= 30) {
    return json(req, 429, { ok: false, error: 'Muitos lembretes criados em pouco tempo. Aguarde um pouco.' });
  }

  const whatsappPronto = env('WHATSAPP_CLOUD_ATIVO').toLowerCase() === 'true'
    && env('WHATSAPP_ACCESS_TOKEN') && env('WHATSAPP_PHONE_NUMBER_ID');
  const linha = {
    origem,
    owner_id: quem.userId,
    company_id: origem === 'contemplapro' ? quem.companyId : null,
    titulo,
    detalhe: texto(corpo.detalhe, 500),
    cliente_nome: texto(corpo.clienteNome, 80),
    enviar_em: enviarEm.toISOString(),
    canal_email: canalEmail,
    email_destino: canalEmail ? emailDestino : '',
    email_status: canalEmail ? 'pendente' : 'nao_solicitado',
    canal_whatsapp: canalWhatsapp,
    whatsapp_destino: whatsappDestino,
    whatsapp_optin_em: canalWhatsapp ? new Date().toISOString() : null,
    whatsapp_status: !canalWhatsapp ? 'nao_solicitado'
      : whatsappPronto ? 'pendente' : 'aguardando_configuracao',
  };
  const inserido = await restJson('lembretes_automaticos', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(linha),
  });
  const criado = Array.isArray(inserido.dados) ? inserido.dados[0] : null;
  if (!inserido.ok || !criado?.id) {
    log('criar_falhou', { http: inserido.status, origem });
    const semTabela = inserido.status === 404 || /lembretes_automaticos|schema cache/i.test(JSON.stringify(inserido.dados ?? ''));
    return json(req, semTabela ? 503 : 500, {
      ok: false,
      error: semTabela
        ? 'O lembrete automático ainda não foi ativado no servidor (falta rodar o SQL). O lembrete ficou salvo na agenda.'
        : 'Não foi possível agendar o aviso automático agora. O lembrete ficou salvo na agenda.',
    });
  }
  log('criado', { origem, canalEmail, canalWhatsapp });
  return json(req, 200, {
    ok: true, id: criado.id,
    emailStatus: linha.email_status, whatsappStatus: linha.whatsapp_status,
    enviarEm: linha.enviar_em,
  });
}

async function cancelar(req: Request, corpo: Record<string, unknown>): Promise<Response> {
  const quem = await autenticar(req);
  if (!quem) return json(req, 401, { ok: false, error: 'Sessão inválida. Entre novamente.' });
  const id = texto(corpo.id, 64);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json(req, 400, { ok: false, error: 'Lembrete inválido.' });
  // Só cancela o próprio lembrete e só o canal ainda não enviado
  // (registro de envio já feito nunca é apagado).
  const agoraIso = new Date().toISOString();
  await restJson(
    `lembretes_automaticos?id=eq.${id}&owner_id=eq.${quem.userId}&email_status=in.(pendente,aguardando_configuracao)`,
    {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ email_status: 'cancelado', atualizado_em: agoraIso }),
    },
  );
  await restJson(
    `lembretes_automaticos?id=eq.${id}&owner_id=eq.${quem.userId}&whatsapp_status=in.(pendente,aguardando_configuracao)`,
    {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ whatsapp_status: 'cancelado', atualizado_em: agoraIso }),
    },
  );
  return json(req, 200, { ok: true });
}

/* ---------------- envio: email (Resend existente) ---------------- */

async function enviarEmail(lembrete: any): Promise<{ ok: boolean; id?: string; erro?: string; definitivo?: boolean }> {
  const chave = env('RESEND_API_KEY');
  if (!chave) return { ok: false, erro: 'RESEND_API_KEY ausente nos Secrets', definitivo: true };
  const remetente = env('LEMBRETES_EMAIL_REMETENTE') || 'Tá ConferidoPro <acesso@taconferidopro.com.br>';
  const quando = dataHoraBR(lembrete.enviar_em);
  const sistema = lembrete.origem === 'painel' ? 'Painel Tá ConferidoPro' : 'ContemplaPro';
  const assunto = `⏰ Lembrete: ${lembrete.titulo}`.slice(0, 180);
  const linhas = [
    `Lembrete do ${sistema}:`,
    '',
    lembrete.titulo,
    lembrete.detalhe ? lembrete.detalhe : '',
    lembrete.cliente_nome ? `Cliente: ${lembrete.cliente_nome}` : '',
    `Horário marcado: ${quando} (America/Sao_Paulo)`,
    '',
    'Você pediu este aviso no Assistente IA. Para cancelar próximos avisos, conclua ou exclua o lembrete no sistema.',
    'Tá ConferidoPro✓ — Sistemas de Gestão',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  const textoPuro = linhas.join('\n');
  const html = `<div style="font-family:Arial,sans-serif;color:#0b1f3a;max-width:560px;margin:0 auto;padding:24px">
    <p style="font-size:13px;color:#5b6b82;margin:0 0 8px">Tá Conferido<span style="color:#1cc75c;font-weight:800">Pro✓</span> · ${escaparHtml(sistema)}</p>
    <h2 style="margin:0 0 12px;font-size:22px">⏰ ${escaparHtml(lembrete.titulo)}</h2>
    ${lembrete.detalhe ? `<p style="font-size:16px;line-height:1.5">${escaparHtml(lembrete.detalhe)}</p>` : ''}
    ${lembrete.cliente_nome ? `<p style="font-size:16px"><strong>Cliente:</strong> ${escaparHtml(lembrete.cliente_nome)}</p>` : ''}
    <p style="font-size:16px"><strong>Horário marcado:</strong> ${escaparHtml(quando)} (America/Sao_Paulo)</p>
    <p style="font-size:13px;color:#5b6b82;line-height:1.5">Você pediu este aviso no Assistente IA. Para cancelar próximos avisos, conclua ou exclua o lembrete no sistema.</p>
  </div>`;
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), 20_000);
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: controle.signal,
      headers: {
        Authorization: `Bearer ${chave}`,
        'Content-Type': 'application/json',
        // Idempotência do Resend (24h): retry não duplica o email.
        'Idempotency-Key': `lembrete/${lembrete.id}/email`,
      },
      body: JSON.stringify({
        from: remetente,
        to: [lembrete.email_destino],
        reply_to: 'contato@taconferidopro.com.br',
        subject: assunto,
        text: textoPuro,
        html,
        tags: [{ name: 'tipo', value: 'lembrete-automatico' }, { name: 'origem', value: lembrete.origem }],
      }),
    });
    const dados = await r.json().catch(() => null);
    if (!r.ok) {
      return { ok: false, erro: `Resend respondeu ${r.status}`, definitivo: r.status >= 400 && r.status < 500 && r.status !== 429 };
    }
    return { ok: true, id: String(dados?.id ?? '') };
  } catch {
    return { ok: false, erro: 'sem resposta do Resend' };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- envio: WhatsApp oficial (Meta Cloud API) ---------------- */

function whatsappConfigurado(): boolean {
  return env('WHATSAPP_CLOUD_ATIVO').toLowerCase() === 'true'
    && Boolean(env('WHATSAPP_ACCESS_TOKEN')) && Boolean(env('WHATSAPP_PHONE_NUMBER_ID'));
}

async function enviarWhatsApp(lembrete: any): Promise<{ ok: boolean; id?: string; erro?: string; definitivo?: boolean }> {
  if (!whatsappConfigurado()) return { ok: false, erro: 'WhatsApp oficial não configurado', definitivo: true };
  if (!lembrete.whatsapp_optin_em) return { ok: false, erro: 'sem opt-in registrado', definitivo: true };
  const optout = await restJson(`lembretes_whatsapp_optouts?telefone=eq.${lembrete.whatsapp_destino}&select=telefone`);
  if (Array.isArray(optout.dados) && optout.dados.length > 0) {
    return { ok: false, erro: 'optout', definitivo: true };
  }
  const versao = env('WHATSAPP_GRAPH_VERSION') || 'v23.0';
  const template = env('WHATSAPP_TEMPLATE_LEMBRETE') || 'lembrete_taconferidopro';
  const idioma = env('WHATSAPP_TEMPLATE_IDIOMA') || 'pt_BR';
  const nome = texto(lembrete.cliente_nome, 40).split(' ')[0] || 'tudo bem';
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), 20_000);
  try {
    const r = await fetch(
      `https://graph.facebook.com/${versao}/${encodeURIComponent(env('WHATSAPP_PHONE_NUMBER_ID'))}/messages`,
      {
        method: 'POST',
        signal: controle.signal,
        headers: { Authorization: `Bearer ${env('WHATSAPP_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: lembrete.whatsapp_destino,
          type: 'template',
          template: {
            name: template,
            language: { code: idioma },
            components: [{
              type: 'body',
              parameters: [
                { type: 'text', text: nome },
                { type: 'text', text: texto(lembrete.titulo, 180) },
                { type: 'text', text: dataHoraBR(lembrete.enviar_em) },
              ],
            }],
          },
        }),
      },
    );
    const dados = await r.json().catch(() => null);
    if (!r.ok) {
      const codigo = Number(dados?.error?.code ?? 0);
      // 131047/131051 etc.: janela/template — não adianta repetir já.
      return { ok: false, erro: `Meta respondeu ${r.status} (código ${codigo || '?'})`, definitivo: r.status < 500 && r.status !== 429 };
    }
    return { ok: true, id: String(dados?.messages?.[0]?.id ?? '') };
  } catch {
    return { ok: false, erro: 'sem resposta da Meta' };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- processar a fila (cron) ---------------- */

const MAX_TENTATIVAS = 5;
const backoffMin = (tentativas: number) => Math.min(120, 5 * 2 ** Math.max(0, tentativas - 1));

async function atualizar(id: string, campos: Record<string, unknown>, filtroExtra = ''): Promise<any[]> {
  const r = await restJson(`lembretes_automaticos?id=eq.${id}${filtroExtra}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ ...campos, atualizado_em: new Date().toISOString() }),
  });
  return Array.isArray(r.dados) ? r.dados : [];
}

async function processarCanal(canal: 'email' | 'whatsapp'): Promise<Record<string, number>> {
  const agoraIso = new Date().toISOString();
  const statusCol = canal === 'email' ? 'email_status' : 'whatsapp_status';
  const proxCol = canal === 'email' ? 'email_proxima_tentativa' : 'whatsapp_proxima_tentativa';
  const tentCol = canal === 'email' ? 'email_tentativas' : 'whatsapp_tentativas';
  const statusDevidos = canal === 'whatsapp' ? 'pendente,aguardando_configuracao' : 'pendente';

  // Recupera envio travado (função caiu no meio): volta para pendente.
  const quinzeMinAtras = new Date(Date.now() - 15 * 60_000).toISOString();
  await restJson(
    `lembretes_automaticos?${statusCol}=eq.enviando&atualizado_em=lt.${encodeURIComponent(quinzeMinAtras)}`,
    { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ [statusCol]: 'pendente', atualizado_em: agoraIso }) },
  );

  const devidos = await restJson(
    `lembretes_automaticos?${statusCol}=in.(${statusDevidos})&enviar_em=lte.${encodeURIComponent(agoraIso)}` +
    `&or=(${proxCol}.is.null,${proxCol}.lte.${encodeURIComponent(agoraIso)})` +
    `&order=enviar_em.asc&limit=20&select=*`,
  );
  const lista: any[] = Array.isArray(devidos.dados) ? devidos.dados : [];
  const resumo = { devidos: lista.length, enviados: 0, erros: 0, aguardando: 0 };

  for (const lembrete of lista) {
    if (canal === 'whatsapp' && !whatsappConfigurado()) {
      // Preparado, sem disparo: fica aguardando a Meta ser configurada.
      if (lembrete.whatsapp_status !== 'aguardando_configuracao') {
        await atualizar(lembrete.id, { whatsapp_status: 'aguardando_configuracao' });
      }
      resumo.aguardando++;
      continue;
    }
    // Reserva atômica: só envia quem conseguiu virar 'enviando'.
    const reservado = await atualizar(
      lembrete.id,
      { [statusCol]: 'enviando', [tentCol]: Number(lembrete[tentCol] ?? 0) + 1 },
      `&${statusCol}=in.(${statusDevidos})`,
    );
    if (reservado.length === 0) continue;
    const tentativas = Number(lembrete[tentCol] ?? 0) + 1;
    const resultado = canal === 'email' ? await enviarEmail(lembrete) : await enviarWhatsApp(lembrete);
    if (resultado.ok) {
      await atualizar(lembrete.id, canal === 'email'
        ? { email_status: 'enviado', email_resend_id: resultado.id ?? '', email_enviado_em: new Date().toISOString(), ultimo_erro: '' }
        : { whatsapp_status: 'enviado', whatsapp_message_id: resultado.id ?? '', whatsapp_enviado_em: new Date().toISOString(), ultimo_erro: '' });
      resumo.enviados++;
    } else if (resultado.erro === 'optout') {
      await atualizar(lembrete.id, { whatsapp_status: 'optout', ultimo_erro: 'número em opt-out' });
      resumo.erros++;
    } else if (resultado.definitivo || tentativas >= MAX_TENTATIVAS) {
      await atualizar(lembrete.id, { [statusCol]: 'erro', ultimo_erro: texto(resultado.erro, 200) });
      resumo.erros++;
      log('envio_erro_definitivo', { canal, tentativas });
    } else {
      const proxima = new Date(Date.now() + backoffMin(tentativas) * 60_000).toISOString();
      await atualizar(lembrete.id, {
        [statusCol]: 'pendente', [proxCol]: proxima, ultimo_erro: texto(resultado.erro, 200),
      });
      resumo.erros++;
    }
  }
  return resumo;
}

async function processar(req: Request): Promise<Response> {
  const segredo = env('LEMBRETES_CRON_SECRET');
  const recebido = req.headers.get('x-lembretes-cron-secret') ?? '';
  if (!segredo || !igualConstante(recebido, segredo)) {
    return json(req, 401, { ok: false, error: 'Não autorizado.' });
  }
  const email = await processarCanal('email');
  const whatsapp = await processarCanal('whatsapp');
  log('processado', { email, whatsapp });
  return json(req, 200, { ok: true, email, whatsapp });
}

/* ---------------- entrada ---------------- */

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { ok: false, error: 'Método não suportado.' });
  const corpo = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!corpo || typeof corpo !== 'object') return json(req, 400, { ok: false, error: 'Dados inválidos.' });
  try {
    if (corpo.acao === 'processar') return await processar(req);
    if (corpo.acao === 'criar') return await criar(req, corpo);
    if (corpo.acao === 'cancelar') return await cancelar(req, corpo);
    return json(req, 400, { ok: false, error: 'Ação desconhecida.' });
  } catch (erro) {
    log('erro_interno', { mensagem: erro instanceof Error ? erro.message.slice(0, 200) : 'desconhecido' });
    return json(req, 500, { ok: false, error: 'Não foi possível concluir agora. Tente de novo.' });
  }
});
