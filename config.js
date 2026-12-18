/* Configuração pública da nuvem do Painel Tá ConferidoPro.
   Preencha SOMENTE com a URL do projeto Supabase e a chave "anon public".
   Essas duas informações são públicas por design: quem protege os dados é o
   login (Supabase Auth) + as regras RLS das tabelas.
   NUNCA coloque aqui a chave service_role, senha ou qualquer segredo. */
window.PAINEL_SUPABASE_CONFIG = {
  url: "https://pnxwleoonrshbcarrdkr.supabase.co",        // ex.: "https://SEU-PROJETO.supabase.co"
  anonKey: "sb_publishable_8iAeyjqiAXPyUcOvhsowZQ__nL4CgoA",    // chave "anon public" do projeto (Settings -> API)
  painelUrl: "https://painel-taconferidopro.vercel.app"
};
