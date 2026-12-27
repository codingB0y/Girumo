# O site da loja na frente das páginas da Girumo

A loja que já tem site próprio continua com ele no domínio. Nos endereços que ela escolher, o site busca a página na Girumo e a entrega no lugar da dele: a URL é a de
hoje, o DNS não muda, e o que não foi escolhido segue como está.

## Contrato

Vale em `GET /s/_raiz[/<caminho>]` e em `/api/p/site/{cadastro,frete,sacola,vistos}`, sempre em `www.girumo.com.br`, de servidor para servidor.

- **Pede:** `Authorization: Bearer <chave do site>` (a mesma de `POST /api/integracoes/cadastro`) e `x-girumo-ip: <ip de quem visita>`. É a presença do segundo que liga o
  modo; sem ele a rota responde como sempre, e no domínio de uma loja ele não quer dizer nada. O resto do pedido da visita vai junto: `user-agent`, `cookie`, `origin`, `referer`, `content-type`, `sec-gpc`, `sec-fetch-site`.
- **Recusa** em JSON `{error}`: 401 `chave`, 400 `ip`, 409 `dominio` (o do site não está verificado), 503 `erro`. Quem está na frente trata tudo isso, e 5xx, como "use a minha página".
- **Responde** o que o domínio da loja responderia, com uma CSP e um nonce por resposta. `x-girumo-copia: 60` só na página que é igual para qualquer visita (sem aviso de cookies
  e sem teste A/B): pode ficar guardada por esses segundos, **trocando o nonce no HTML e na CSP a cada entrega**. Sem o cabeçalho, não se guarda.
- **`x-girumo-incompleta: 1`** quando uma leitura falhou e a página abriu sem o que viria dela (os produtos, por exemplo): se o site tem a página de hoje, ela é melhor.
- **Nada sai `public`:** na Girumo a URL é a mesma para todas as lojas, e só a chave as separa.
- **Endereços:** `/_next/image`, `/fonts/` e `/api/p/media/` saem com `https://www.girumo.com.br`; `/r/<link>`, com o domínio de links da loja, ou com `/r/` na Girumo se ela não tem um.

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
- **Falta:** a loja escolher os endereços pelo painel (a lista e a ativação do domínio sem mexer no DNS vêm no próximo PR).
