# O site da loja na frente das páginas da Girumo

A loja que já tem site próprio continua com ele no domínio. Nos endereços que ela escolher, o site busca a página na Girumo e a entrega no lugar da dele: a URL é a de
hoje, o DNS não muda, e o que não foi escolhido segue como está.

## Contrato

Vale em `GET /s/_raiz[/<caminho>]` e em `/api/p/site/{cadastro,frete,sacola,vistos}`, sempre em `www.girumo.com.br`, de servidor para servidor.

- **Pede:** `Authorization: Bearer <chave do site>` (a mesma de `POST /api/integracoes/cadastro`) e `x-girumo-ip: <ip de quem visita>`. É a presença do segundo que liga o
  modo; sem ele a rota responde como sempre, e no domínio de uma loja ele não quer dizer nada. O resto do pedido da visita vai junto: `user-agent`, `cookie`, `origin`, `referer`, `content-type`, `sec-gpc`, `sec-fetch-site`.
- **Recusa** em JSON `{error}`: 401 `chave`, 400 `ip`, 409 `dominio` (o do site não está verificado), 503 `erro`. Quem está na frente trata tudo isso, o 404 e 5xx, como "use a minha página".
- **Responde** o que o domínio da loja responderia, com uma CSP e um nonce por resposta. `x-girumo-copia: 60` só na página que é igual para qualquer visita (sem aviso de cookies
  e sem teste A/B): pode ficar guardada por esses segundos, **trocando o nonce no HTML e na CSP a cada entrega**. Sem o cabeçalho, não se guarda. Por mais tempo, só com a `versao` da lista (abaixo).
- **`x-girumo-incompleta: 1`** quando uma leitura falhou e a página abriu sem o que viria dela (os produtos, por exemplo): se o site tem a página de hoje, ela é melhor.
- **Nada sai `public`:** na Girumo a URL é a mesma para todas as lojas, e só a chave as separa.
- **O Lead de um só:** o site que já avisa a Meta dos próprios cadastros manda `x-girumo-lead: site` em `/api/p/site/cadastro`. A Girumo grava o cadastro e a pessoa, devolve o link e o
  `event_id` com `pixel: null`, e não manda o Lead da campanha, nem direto nem pela fila de conversões. O site usa esse `event_id`. Sem o cabeçalho, quem avisa é a Girumo, como sempre.
- **O que o site lê da página, no navegador:** a sacola guardada (`girumo_sacola`, `1|<sku>:<quantidade>,…`), os eventos `girumo:desenho`, `girumo:sacola` e `girumo:opcoes` da gaveta e do frete, e os
  atributos `data-girumo-produto`, `data-sacola-por`, `data-sacola-preco` e `data-acao`. É com isso que ele mantém o carrinho entre as páginas dele e as daqui e avisa os anúncios. Mudar um deles muda o contrato.
- **Endereços:** `/_next/image`, `/fonts/` e `/api/p/media/` saem com `https://www.girumo.com.br`; `/r/<link>`, com o domínio de links da loja, ou com `/r/` na Girumo se ela não tem um.

### Quais endereços: `GET /api/p/site/frente`

- **Pede** só a chave do site. **Recusa** como acima, menos o 400. Nunca fica em cache.
- **Responde** `{ paginas: string[], outras: string[], versao?: string }`. `paginas` são os endereços em que a Girumo responde no lugar do site da loja: os que ela escolheu **e** estão no ar agora, e o antigo
  da página que mudou de um escolhido para outro, que responde 301 (o site o passa adiante). O mantido de um produto que saiu da venda continua na lista e responde 404: vale a página do site. `outras` são
  começos de endereço (`/catalogo/`, ou `/` para tudo) em que o site também pergunta aqui pelo que **ele não tem**: as categorias do catálogo, o `/produto/<slug>` que redireciona.
- **`versao`** é outra quando muda o que as páginas mostram: uma página publicada ou pausada, a marca da loja, um produto (preço, foto, link de pagamento, acabou, últimas unidades), o brinde, o
  aviso de cookies, a medição, o mês (por causa do `{mes}`). Enquanto ela é a mesma, a cópia que já passou dos segundos dela ainda pode ser entregue na hora, com uma nova buscada atrás da visita; com outra, a de antes não vale.
  O que ela não vê (chat desligado, link de campanha trocado, teste A/B que começou, deploy da Girumo) chega nessa renovação. Não vem com a lista vazia.
- **A página guardada pode ser a de ontem:** o que ela chama aqui (`/api/p/site/*`, `/api/p/j`, `/j/t.js`, `/chat/w.js`) continua aceitando o que a versão anterior manda.
- **Vazia** (`[]` e `[]`) sem nada escolhido ou com as páginas prontas desligadas. O site trata 401 e 409 como lista vazia, e 503 como "fica com a última".
- **Quem escolhe** é `custom_domains.front_paths`, só no uso `site`: `/comprar` é o endereço, `/comprar/*` o que vem embaixo dele (e não ele), `/*` tudo. `null` = não há site na frente;
  `{}` = há, e ainda não busca nada. O CHECK do banco recusa o resto.

### Domínio ativo sem mexer no DNS

- Com `front_paths` preenchido (até `{}`), `POST /api/dominio/verificar?uso=site` ativa só com a prova de posse, o TXT na raiz: não fala com a Vercel e não pede A nem CNAME.
- `GET /api/dominio?uso=site` traz `dominio.frente: string[]` nessa loja. O cartão diz que o site dela continua ali e lista os endereços. Os do site antigo ele só oferece com `/*`: fora disso quem atende é o site dela.
- **O domínio cadastrado tem que ser o mesmo em que o site responde**, com ou sem `www.`: é contra ele que a Girumo confere a origem do cadastro, da sacola e do frete (403 `origem` no outro).

## Passagem

- **De quem é o domínio:** do cadastro da loja dona da chave, nunca do pedido. A chave de uma loja não abre página nem grava cadastro de outra.
- **Chave errada não tem teto:** é uma leitura por índice, e o ip de quem pede é o do servidor do site, que outros sites dividem. Um teto ali deixaria um vizinho travar a loja.
- **O ip é o do cabeçalho** só com a chave certa. A Vercel troca o `x-forwarded-for` pelo do servidor do site, e sem isto o limite por ip valeria para todas as visitas juntas. A cidade da
  visita não vem por aqui: quem mede é a etiqueta, que fala direto com a Girumo.
- **Uma loja pode mentir o ip** de quem visita, então o teto geral por ip é de cada endereço: ela só gasta o dela. O da cotação de frete de verdade (6 por minuto) continua um só: separado,
  um ip encheria sozinho o teto de todas as lojas. Quem mente ali só deixa aquele ip sem o cálculo por um minuto, e a página diz que o frete aparece no pagamento.
- **Arquivo novo num modelo:** `frente.test.ts` desenha todos e falha se um deles citar, a partir da raiz, algo que o site da loja não responde. Acrescente em `ARQUIVO_RE`.
- **As fontes** ganharam `Access-Control-Allow-Origin` e cache de 30 dias em toda a pasta: numa página de outro domínio a letra é pedido entre origens. A CSP `site` aceita a letra do `www`.
- **Não mexe em `last_used_at`** da chave: no painel ele quer dizer "último cadastro recebido".
- **Ligar e desligar** é uma linha no banco, e vale em até um minuto, que é de quanto em quanto tempo o site relê a lista:
  `update custom_domains set front_paths = '{/comprar,/comprar/*,/produto/*}' where tenant_id = '<loja>' and purpose = 'site'`. `/produto/*` vai junto: é o endereço do produto sem um mantido.
  Com `'{}'` o site da loja volta a responder por tudo.
- **Deixar de ter site na frente** é `front_paths = null` **e** `status = 'pending'`: a verificação de um domínio já ativo não anda, e é ela que pede o A e o CNAME. Remover o cartão apaga os endereços escolhidos.
- **A posse continua sendo a trava:** `front_paths` não ativa domínio. É o TXT que impede uma loja de falar pelo endereço de outra.
- **De quem é cada endereço do domínio com o site na frente:** da Girumo, o que a lista cobre; o resto é da loja. A regra de cobrir é uma só (`lib/custom-domains/frente.ts`).
  - O endereço que o painel mostra, o funil que a publicação e a verificação registram, o teste A/B e a política do aviso de cookies só usam o domínio dela se os `front_paths` cobrem o caminho
    da página. Fora disso vale o que viria sem o domínio do site: o de links, ou o da Girumo.
  - O aviso de anúncio em página fora do ar não cobra nada nesse domínio: página parada sai da lista, e quem responde ali é o site dela.
  - A leitura de formulário (Rastreamento) é mais estrita: nesse domínio só é da Girumo o que está em `paginas` de `GET /api/p/site/frente` (escolhido **e** no ar). O que a Girumo responde só por
    `outras` (uma categoria do catálogo) conta ali como da loja. Se a lista não se lê, o endereço fica como da Girumo.
  - Sem site na frente (`front_paths = null`), nada muda.
- **Página publicada que muda de endereço:** se a lista cobria o antigo e não cobre o novo, o novo entra nela. O antigo fica: é por ele que o site busca o redirecionamento. O `antigo/*`
  escolhido por si leva o `novo/*`, mesmo sem a página na lista. A inicial não ganha `/*`. Com a lista no teto de 100 itens, ou se a gravação falhar, o endereço muda assim mesmo e fica só o log
  (`[site] endereço na frente`): o item se põe à mão.
- **Falta, depois:** a loja escolher os endereços por uma tela.
