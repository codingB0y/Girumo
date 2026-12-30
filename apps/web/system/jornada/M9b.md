# Jornada M9b: frete antes de pagar

## Contrato

`POST /api/p/site/frete`: público, no `www` e no domínio de links, só da mesma origem, `no-store`.
Corpo (estrito, até 4 KB): `{ pagina, cep, itens: [{ sku, quantidade }] }`. `cep` são 8 dígitos; preço, peso e medida
vindos do navegador são recusados, e CEP começando em `00` também. A loja sai do endereço da página, como na sacola.

`200 { opcoes: [{ nome, preco, prazo }] }`. **Lista vazia = "O frete aparece no pagamento":** sem pedido de teste ou sem
Yampi ativa; item escondido, de outra loja, inventado, sem estoque ou com
menos que o pedido (a gaveta reenvia a sacola acertada); itens de dois hosts de pagamento; Yampi recusando,
lenta (4 s) ou sem opção; teto das chamadas de verdade. `preco` 0 é frete grátis. O `nome` e a ordem: `F31-nome-da-transportadora.md`.

`400 corpo` · `403 origem` · `404 pagina` · `413 corpo` · `429 limite` · `503 indisponivel`.

**Tetos:** pedidos por IP e por loja, como na sacola; chamadas de verdade, só sem nada guardado: 6/min por IP, 6/min por
loja, 20/min somando as lojas (o limite da Yampi é do IP de saída, dividido com os crons). A resposta fica 30 minutos
guardada, com chave em HMAC.

**Recusa:** 401 e 403 param a loja por 30 minutos. Outro 4xx pode ser do CEP digitado: guarda só aquela consulta, e a loja
só para (5 minutos) depois de três consultas diferentes recusadas sem um acerto no meio. A pausa é por loja, pedido de
teste e credencial: salvar outro pedido ou reconectar levanta. 429 para todas. Por que a última consulta não saiu fica em
`yampi_connections.quote_error` (`F32-motivo-do-frete.md`).

`POST /api/integracoes/yampi/pedido-de-teste`: `{ numero }`, para quem tem `settings:connection`. Vazio limpa.

## Pedido de teste (P10)

A consulta da Yampi pede o número de um pedido que exista. **Nunca é usado pedido de cliente:** a loja informa, no cartão
da Yampi em Integrações, um pedido de teste dela, já cancelado. Colunas `yampi_connections.quote_order_id` e
`quote_checked_at` (vazio = como toda loja nasce). Trocar de conta Yampi (outro alias) limpa as duas.

Ao salvar, o servidor lê o pedido (só aceita cancelado), pede o frete, lê de novo e compara total, frete, endereço, itens,
situação e `updated_at`. Cotou, salva, mesmo que algo tenha mudado.

**Limite do que a Yampi documenta:** `POST /v2/{alias}/logistics/shipping-costs` é descrita só para recalcular ou simular
o frete de um pedido que já existe. Cotar para o visitante de uma página é uso no limite disso. A documentação não pôde ser
aberta daqui; o formato veio de resumos de busca. Em 30/12/2026 a primeira loja consultou com um pedido de teste já cancelado,
e a Yampi recusou todas; o F32 existe para ler por quê.

**Linhas de log:**
- `[frete/pedido] loja=<id> resultado=<ok|falha> opcoes=N mudou=<nada|campos|nao_lido> ms=T` — ao salvar o pedido.
  **É a que responde a P10.**
- `[frete] loja=<id> resultado=<ok|sem_opcao|outro_formato|recusou_NNN|limite|demora|erro> opcoes=N ms=T` — uma por consulta
  de verdade.
  `resultado=teto` diz que o teto da loja ou o de todas barrou (no máximo uma por minuto e loja).

## Passagem

**Provedor trocável:** `lib/yampi/frete.ts` (`cotarFreteYampi`). Se a P10 reprovar, troca-se só ele (e o que confere o
pedido de teste, `lib/yampi/pedido-de-frete.ts`); porta, tetos, cache e gaveta ficam.

**Peça do navegador:** `lib/modelos/frete/navegador.ts`, dentro de `SCRIPT_DA_SACOLA`; o CSS vai em `CSS_DA_SACOLA`.
- **M10 (loja com sacola):** nada a fazer. Quem usa `gavetaDaSacola` já tem o frete na gaveta.
- **M11 (produto) e M12 (oferta):** `freteDoProduto(c, sku)` onde o frete deve aparecer, com o CSS e o script da sacola,
  mesmo sem gaveta. Dentro de `[data-sacola-ficha]`, segue a quantidade de `[data-sacola-quantidade]`. Devolve "" na
  prévia e para produto que não se compra. Na M12, um campo por produto; frete de um conjunto de vários SKUs ainda não tem
  função de marcação (a rota já aceita a lista).

O CEP fica só na memória da página (nem armazenamento, nem endereço, nem evento). Cada peça consulta só o CEP que o
próprio campo mostra; o enviado noutra peça é só o valor inicial de uma em que ninguém mexeu. O evento `frete` sai uma vez por
resultado mostrado, com o menor preço.

Limites aceitos:
- cache e pausa valem por instância; os tetos são os do Upstash;
- poucos IPs juntos conseguem encher o teto de todas por um minuto: o efeito é só o texto no lugar do frete;
- o pedido informado só precisa estar cancelado: a regra de ser de teste é da loja, dita no cartão;
- sacola com dois pagamentos mostra o texto, não o frete de cada um;
- o número que a loja vê (`number`) é achado com `GET /orders?q=`, parâmetro não confirmado; se a Yampi o ignorar, só acha
  pedido entre os 50 primeiros da lista;
- o cartão mostra "Pedido de teste salvo, conferido há X", não o número (só o código interno é guardado);
- o prazo sai como "N dias úteis" quando o texto pronto da Yampi (`formated_delivery_time`) diz; sem isso, "N dias". Quem
  escolhe contar em dias úteis ou corridos é a loja, no checkout dela: a página promete o mesmo que ele.

**A loja fica sabendo que falta o pedido de teste** no cartão da Yampi e, desde 25/12, ao publicar uma página que pede o CEP
(`avisos-ao-publicar.md`).

## Oferta (M12)

O CEP é pedido na chamada, depois do texto sob as opções (`freteDasOpcoes`): com mais de uma opção à venda há uma lista
para escolher, e a opção vai inteira na consulta. SKU vendido em ficha com campo de quantidade segue essa quantidade.
Conjunto com dois hosts de pagamento responde com o texto. O comparador não tem arquivo de conteúdo no repositório: quem
medir a Oferta tira o `esconder` desse bloco do arquivo dele.
