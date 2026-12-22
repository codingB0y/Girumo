# Decisão (2026-12-20): a Oferta Relâmpago sai do Girumo

## O que foi decidido

O Igor pediu para tirar o módulo **Oferta Relâmpago** (fila "EU QUERO" no grupo) do produto e de todas as páginas
de venda. Três escolhas dele, na mesma conversa:

- **Banco:** apagar já. As quatro tabelas `flash_offer*` e as funções que só a oferta usava saem
  (8 ofertas em prod, nenhuma aberta, a última de 22/09/2026).
- **Funis:** o passo `relampago` vira **post de mídia comum** (`midia`), com texto que não promete
  fila nem "EU QUERO".
- **Modelo de página `promo-relampago`:** sai também.

## Como saiu (cinco PRs, nesta ordem)

1. **Site** (#683): cartões, selos e textos de "oferta relâmpago"/"EU QUERO" nas páginas de venda e
   nas imagens do painel usadas nelas.
2. **Painel** (#685): tela `/painel/relampago`, rotas `/api/relampago/*`, store, coluna e aba do
   Início ao vivo, módulo da barra, passo do funil e a captura de comentários no webhook da
   Evolution. `/painel/relampago/*` redireciona para `/painel`.
3. **Modelo de página** (#687): `promo-relampago` some das galerias e `POST /api/pages` recusa
   página nova com ele.
4. **Banco** (#689): `app.promote_due_schedules` sem o bloco que abria a oferta, drop das
   funções e das tabelas. Só entra depois do painel no ar.
5. **Fim do modelo** (22/12): as duas páginas que ainda usavam `promo-relampago` foram apagadas
   em 21/12 a pedido do Igor (eram da loja dele, sem visita desde setembro). Com isso a chave saiu
   do código (modelo, pacotes de texto, `RETIRED_TEMPLATE_KEYS`, a recusa no `POST /api/pages`) e a
   linha saiu de `landing_page_templates` (migração `20261222120000`). A spec e os três planos da
   feature saíram de `docs/superpowers/` para o grafo parar de indexar uma feature que não existe;
   estão no histórico do git (`git log --all -- docs/superpowers/specs/2026-09-01-oferta-relampago-design.md`).
   As migrações antigas ficam: `apply-order.txt` monta o banco do zero a partir delas.

## O que ficou de propósito

- **O webhook continua descartando `messages.upsert`.** A instância segue inscrita no evento (o
  Recuperar vai consumir), então sem o descarte explícito mensagem de grupo de terceiro viraria
  linha em `engine_events`.
- **"eu quero" no Instagram não é este módulo.** É palavra-gatilho dos fluxos de comentário
  (`lib/ig/flow/recipes.ts`) e fica.
