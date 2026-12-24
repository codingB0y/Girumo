# Jornada M5b: publicar, pausar, versões, endereço e busca — 24/12/2026

## Contrato

Painel. Mesma sessão e liberação das rotas do M4 (`M4.md`): loja sem `site_enabled` → `404`. Vendedora e engine → `403`,
sem sessão → `401`. A loja sai da sessão. Corpo JSON estrito. Tipos em `lib/modelos/painel-api.ts`.

Toda escrita daqui: `404` página de outra loja, inexistente ou id torto; `400 { error, campo }` corpo inválido; `413`
corpo grande; `429` acima de 30/min por loja (um balde só para as cinco); `409 { error, motivo: "rev" }` se o `rev` não é
o da página; `500 { error }`.

- `POST /api/site/paginas/[id]/publicar` `{ rev, confirmar? }` → `200 { rev, versao, url, situacao: "no_ar" }`.
  `confirmar` (até 100) = chaves de promessa; só entra em `site_pages.confirmed` a que estava esperando.
  `422 { error, motivo: "pendencias", faltas, rev }` sem nada ir ao ar. `409 { error }` modelo fora do registro.
  Sem mudança desde a última publicação não cria versão (se pausada, volta ao ar). `url` = domínio de links ativo, senão
  o `www` (a página inicial é sempre no `www`).
- `POST /api/site/paginas/[id]/situacao` `{ rev, situacao: "pausada" | "no_ar" }` → `200 { rev, situacao }`.
  `409 { error }` se a página nunca foi publicada.
- `GET /api/site/paginas/[id]/versoes` → `200 { versoes: { versao, publicadaEm }[], atual }`, da mais nova para a mais
  velha (o banco guarda 20). Sem o balde de 30/min.
- `POST /api/site/paginas/[id]/versoes/[versao]` `{ rev }` → o mesmo de `publicar`: a versão vira o rascunho e é
  publicada. No `422` o rascunho **já é** o daquela versão e o `rev` é o novo. `404` versão que não existe; `409 { error }`
  versão sem como trazer para o modelo de hoje.
- `PUT /api/site/paginas/[id]/endereco` `{ rev, caminho }` → `200 { rev, caminho, url }` (`url: null` se nunca publicada).
  Vale na hora; página publicada ganha redirecionamento do endereço antigo. `422 { error, motivo: "caminho", sugestao }`;
  `409 { error }` no teto de endereços antigos ou em círculo.
- `PUT /api/site/paginas/[id]/busca` `{ rev, titulo ≤120, descricao ≤300, imagem: id | null }` → `200 { rev }`. Vale na
  hora. `400 { campo: "imagem" }` se a imagem não é mídia pública da loja.

`GET /api/site/paginas/[id]` passou a devolver também `publicada` (`{ conteudo, escondidas, versaoDoModelo } | null`) e
`dominio` (hostname do domínio de links ativo ou `null`).

Falha conhecida: duas publicações quase juntas com o mesmo `rev` fazem uma versão só, mas a segunda às vezes recebe
`200` com o `rev` e a `versao` antigos, em vez de `409`.

## Passagem

- **Um caminho de publicação:** `publicarAPagina` (`lib/modelos/publicacao.ts`), usado por publicar e por voltar versão.
  Quem puser página no ar passa por ele, nunca pela RPC `site_publish` direto: é ele que confere, invalida o cache e
  registra no funil.
- **Campo novo que aponta para algo** (M6, M9a, M13, M17): ganha regra em `semDestino` (`lib/modelos/publicar.ts`), que
  alimenta `faltaParaPublicar`. Hoje só `campanha`, `chat` (publicado e loja com chat ligado) e `link` (WhatsApp, grupo,
  página). Link de `produto`, campo `produtos` e categoria não são conferidos.
- **Busca padrão:** `buscaPadrao` lê os campos `titulo`, `titulo_destaque`, `texto` e `faixa` pelo id, e a primeira foto
  enviada (senão o logo). Modelo com outros ids fica com o nome da loja e sem descrição.
- **Modelos com `filhos`** (M13, M17): os filhos saem no cache com a tag da página de cima, então publicar a de cima os
  atualiza. O funil só recebe o endereço da página de cima.
- **M14b:** `paginasDoFunil` e `enderecoPublico` só conhecem o `www` e o domínio de links. Falta o domínio principal
  (e `dominioDeLinks` só lê o `links`).
- **Endereço da loja:** a primeira publicação cria `site_settings` pelo `garantirEnderecoDaLoja`, com o nome da loja
  (nunca o e-mail). Antes disso `endereco` é `null`.
- **Cache:** quem grava o que a visita vê chama `invalidar(loja, [caminhos])`, num `finally` (a gravação pode ter
  acontecido mesmo com erro). Gravar direto no banco não derruba nada: vale o cache de 5 min.
- **`journey_pages`:** publicar, religar e mudar o endereço de página no ar gravam o endereço com o funil do modelo e
  `source = 'modelo'`. Linha `manual` não muda. O endereço antigo não é apagado.
- **X4 (teste A/B):** cada versão é `{ conteudo, escondidas, versao_do_modelo }` e a página tem um `published` só.
  Servir duas variantes pede desenho novo; `conteudoNaVersao` traz versão antiga para o modelo de hoje.
- **E2e:** `e2e/modelos-publicar.spec.ts` faz a jornada pelo painel. Publicar pede foto da loja: os specs usam
  `e2e/modelos-fotos.ts`.
