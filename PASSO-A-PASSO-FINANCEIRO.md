# Aba Financeiro — passo a passo (19/12/2026)

Uma aba só, **Financeiro**, com tudo dentro dela:

- **Lançamento Bancário** e **Cadastro de bancos** sempre abertos, título em negrito;
- **Contas a pagar e receber** com vencimento, baixa, reabrir, editar e excluir;
- **Conciliação bancária**: extrato x lançamentos do sistema, só botão **Conferido**,
  ver conferidos/desfazer, editar/excluir os dois lados, importar **OFX** com prévia;
- **Relatório financeiro** em PDF (imprimir) e Excel (CSV).

Regra das vendas: **só venda efetivamente paga entra na conciliação**, como
lançamento de entrada com cliente/empresa, produto, forma de pagamento e data.
Venda pendente não aparece lá (fica em Vendas até pagar). Excluir a venda tira o
lançamento da conciliação e o item do extrato conferido com ela volta a pendente.
Não lance a mesma venda como conta manual — ela já entra sozinha.

## Para sincronizar o financeiro na nuvem (uma vez)

1. No Supabase, abra **SQL Editor**.
2. Cole o arquivo **`supabase-financeiro.sql`** inteiro e clique em **Run**.
   Ele cria a tabela `painel_financeiro` com RLS só do dono. Pode rodar de novo
   sem duplicar nada.
3. No painel, vá em **Ajustes → Sincronizar agora**. O aviso amarelo da aba
   Financeiro some e o financeiro passa a abrir no celular e no computador.

Enquanto o SQL não roda, o painel **não quebra**: vendas e liberações
sincronizam normalmente e o financeiro fica só no aparelho, com o aviso na aba.

## Publicar o painel

Conteúdo do pacote por cima do clone `painel-taconferidopro`, **sem sobrescrever
o `config.js` preenchido**, commit, Push origin, aguardar o Vercel ficar Ready e
fechar/reabrir o painel uma vez (cache `painel-taconferidopro-v14-financeiro-conciliacao`).

Não precisa republicar nenhuma Edge Function por causa da aba Financeiro.
