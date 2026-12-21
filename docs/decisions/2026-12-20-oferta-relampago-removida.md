# Decisão (2026-12-20): a Oferta Relâmpago sai do Girumo

## O que foi decidido

O Igor pediu para tirar o módulo **Oferta Relâmpago** (fila "EU QUERO" no grupo, spec
`docs/superpowers/specs/2026-09-01-oferta-relampago-design.md`) do produto e de todas as páginas
de venda. Três escolhas dele, na mesma conversa:

- **Banco:** apagar já. As quatro tabelas `flash_offer*` e as funções que só a oferta usava saem
  (8 ofertas em prod, nenhuma aberta, a última de 22/09/2026).
- **Funis:** o passo `relampago` vira **post de mídia comum** (`midia`), com texto que não promete
  fila nem "EU QUERO".
- **Modelo de página `promo-relampago`:** sai também.

## Como saiu (quatro PRs, nesta ordem)

1. **Site** (#683): cartões, selos e textos de "oferta relâmpago"/"EU QUERO" nas páginas de venda e
   nas imagens do painel usadas nelas.
2. **Painel** (#685): tela `/painel/relampago`, rotas `/api/relampago/*`, store, coluna e aba do
   Início ao vivo, módulo da barra, passo do funil e a captura de comentários no webhook da
   Evolution. `/painel/relampago/*` redireciona para `/painel`.
3. **Modelo de página** (#687): `promo-relampago` some das galerias e `POST /api/pages` recusa
   página nova com ele.
4. **Banco** (este PR): `app.promote_due_schedules` sem o bloco que abria a oferta, drop das
   funções e das tabelas. Só entra depois do painel no ar.

## O que ficou de propósito

- **O webhook continua descartando `messages.upsert`.** A instância segue inscrita no evento (o
  Recuperar vai consumir), então sem o descarte explícito mensagem de grupo de terceiro viraria
  linha em `engine_events`.
- **A chave `promo-relampago` continua válida.** Duas páginas publicadas em prod usam esse modelo;
  tirar a chave faria a validação recusar o conteúdo delas e derrubaria a página e o editor. Elas
  seguem no ar e editáveis; nenhuma nova nasce. A linha em `landing_page_templates` fica pelo mesmo
  motivo (as duas apontam para ela por `template_id`).
- **"eu quero" no Instagram não é este módulo.** É palavra-gatilho dos fluxos de comentário
  (`lib/ig/flow/recipes.ts`) e fica.
