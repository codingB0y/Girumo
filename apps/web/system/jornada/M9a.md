# Jornada M9a: sacola e pagamento

## Contrato

`POST /api/p/site/sacola`: público, no `www` e no domínio de links, só da mesma origem. Não grava nada; `no-store`.
Corpo (estrito, até 4 KB): `{ pagina, itens: [{ sku, quantidade }] }`. `pagina` é o endereço da página **sem a busca**, e é
dela que sai a loja. Até 30 SKUs diferentes, 1 a 99 de cada.

`200 { itens, pagamentos: [{ url, skus, total }], total }`, na ordem pedida:
- `ok` ou `menos` (a loja tem menos: `quantidade` já é a que existe): `nome`, `foto`, `preco`, `precoCheio` (sem promoção, ou null);
- `acabou`: só o `nome`;
- `saiu`: nada mais. Escondido, apagado, de outra loja, inventado e sem link de pagamento respondem igual.

`400 corpo` · `403 origem` · `404 pagina` (sem página no ar, ou de um modelo sem campo `produtos` nem
`filhos`) · `413 corpo` · `429 limite` · `503 indisponivel`.

**Link de pagamento** (`sacola/link.ts`, o único lugar que o monta):
`https://<checkout_host>/r/<TOKEN>:<quantidade>,…?metadata[pagina]=<endereço inteiro da página>`. Host e token só da tabela.
`metadata[gj]` é da etiqueta, no toque.

**Hosts de pagamento diferentes** não vão no mesmo link: um pagamento por host. A gaveta diz "Esta compra tem 2 pagamentos
separados" e mostra um botão com o valor de cada um.

**No navegador:** `localStorage["girumo_sacola_<marca da loja>"]` no host da Girumo, `girumo_sacola` no domínio da loja. Valor
`1|<sku>:<quantidade>,…`; qualquer outra coisa é sacola vazia. A sacola não esvazia ao ir pagar: ninguém avisa a página de
que a compra foi feita.

## Passagem

**Um modelo com sacola** (molde: `lib/modelos/teste/modelo-da-sacola.ts`):
1. `css`: some `CSS_DA_SACOLA`. A roupa muda por `--gs-fundo`, `--gs-texto`, `--gs-linha`, `--gs-raio`, `--gs-largura`.
2. `script`: `SCRIPT_DA_SACOLA`, mais o do modelo (são IIFEs: basta juntar com `;`).
3. `corpo`: `botaoDaSacola(c, {classe}, html)` no cabeçalho, `comprar(c, sku, {classe}, html)` em cada produto e
   `gavetaDaSacola(c)` no fim. `comprar` devolve "" se não dá para comprar: diga "acabou".
4. Quantidade antes de comprar: um campo `data-sacola-quantidade` dentro do mesmo `data-sacola-ficha` do botão.

Para a rota responder, o modelo tem de estar no registro. A prova dela com banco é `sacola/sacola.integration.test.ts`; a da
gaveta, `e2e/modelos-sacola.spec.ts`, sem banco. Quando o primeiro modelo com sacola entrar (M10), o e2e dele cobre as duas juntas.

Fonte do script em `sacola/navegador.ts`; mudou, `npm run chat:build` (teto de 6 KB com gzip, conferido no `chat:check`).

**De onde vêm os produtos:** a rota pública lê os SKUs dos campos `produtos` do modelo (também em lista) e preenche
`c.produtos` e `c.venda`, direto do catálogo, sem cache; catálogo fora, a página abre sem os produtos. Página sem produto não lê nada. Produto que não está num campo (o filho
do M11, a categoria do M13) o PR do modelo acrescenta ali, em `rota-publica.ts`.

**Eventos:** saem dos atributos que a etiqueta já lê. Não chamar `Girumo.evento` junto: contaria dobrado. `sacola` no toque em
"Comprar"; `checkout` só quando a pessoa segue de verdade para o pagamento (o primeiro toque, que confere, fica como `clique`
com o rótulo `ir_para_pagamento`). Um evento tem um produto só: no `checkout` com vários, vai o primeiro.

**Compra direta (M12):** `comprar(c, sku, { direto: true }, html)`. O mesmo link, sem sacola; acompanha a quantidade da ficha. Para
um conjunto (vários SKUs num botão), `conferirSacola(itens, lidos, url).pagamentos` monta o link e o total no servidor. O preço
que vale é `precoDeVenda(produto)`.

**Frete (M9b):** o lugar é `<div data-sacola-frete hidden>`, entre os itens e o total. A cada conferência a gaveta dispara
`girumo:sacola` com `detail: { itens: [{ sku, quantidade }], total }`: é a hora de refazer o frete. Peso e medidas vêm de
`listarItensDoCarrinho`; a loja e a página, do mesmo jeito que `sacola/rota.ts`. O script e o CSS do frete contam no teto de 6 KB
se entrarem no mesmo arquivo.

Limites aceitos:
- preço que mudou é dito em relação ao que a pessoa viu **nesta visita à página** (no botão ou na gaveta). De uma visita para a
  outra não dá para dizer, porque o navegador só guarda SKU e quantidade;
- servidor fora na hora de pagar: segue o último link conferido, com as quantidades de agora, e a Yampi confere preço e
  estoque. Fora já ao pôr o primeiro produto: a gaveta oferece pagar só ele;
- a página que vende responde por todo produto visível da loja, também o que não está nela: o que não pode aparecer a loja
  esconde na tela Produtos;
- abrir o pagamento em outra aba (Ctrl) não confere de novo;
- quem pede quantidade alta descobre o estoque até 98;
- token da Yampi fora do formato de 10 maiúsculas e números só ganha o visitante se o host estiver em `checkout_hosts` da Jornada.
