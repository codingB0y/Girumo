# Jornada M9b: frete antes de pagar

## Contrato

`POST /api/p/site/frete`: público, no `www` e no domínio de links, só da mesma origem, `no-store`.
Corpo (estrito, até 4 KB): `{ pagina, cep, itens: [{ sku, quantidade }] }`. `cep` são 8 dígitos; preço, peso e medida
vindos do navegador são recusados, e CEP começando em `00` também. A loja sai do endereço da página, como na sacola.

`200 { opcoes: [{ nome, preco, prazo }] }`. **Lista vazia = "O frete aparece no pagamento":** sem pedido salvo (hoje, toda
loja: ver abaixo) ou sem Yampi ativa; item escondido, de outra loja, inventado, sem estoque ou com
menos que o pedido (a gaveta reenvia a sacola acertada); itens de dois hosts de pagamento; Yampi recusando,
lenta (4 s) ou sem opção; teto das chamadas de verdade. `preco` 0 é frete grátis. O `nome` e a ordem: `F31-nome-da-transportadora.md`.

`400 corpo` · `403 origem` · `404 pagina` · `413 corpo` · `429 limite` · `503 indisponivel`.

**Tetos:** pedidos por IP e por loja, como na sacola; chamadas de verdade, só sem nada guardado: 6/min por IP, 6/min por
loja, 20/min somando as lojas (o limite da Yampi é do IP de saída, dividido com os crons). A resposta fica 30 minutos
guardada, com chave em HMAC.

**Recusa:** 401 e 403 param a loja por 30 minutos. Outro 4xx pode ser do CEP digitado: guarda só aquela consulta, e a loja
só para (5 minutos) depois de três consultas diferentes recusadas sem um acerto no meio. A pausa é por loja, pedido e
credencial: outro pedido ou reconectar levanta. 429 para todas. Por que a última consulta não saiu fica em
`yampi_connections.quote_error` (`F32-motivo-do-frete.md`).

## O pedido da consulta (P10, reprovada em 30/12/2026)

A consulta da Yampi pede o código interno de um pedido que exista. **Nunca é usado pedido de cliente.** Até 30/12/2026 a loja
informava, no cartão da Yampi, um pedido de teste dela, já cancelado, e a Yampi recusou esse pedido. A tela, a rota que o
gravava e o aviso ao publicar saíram no F33: a frase dela e o que fazer se uma loja pedir o frete na página estão em
`F33-frete-no-pagamento.md`.

As colunas `yampi_connections.quote_order_id` e `quote_checked_at` ficam, vazias em toda loja. Trocar de conta Yampi (outro
alias) limpa as duas.

**Limite do que a Yampi documenta:** `POST /v2/{alias}/logistics/shipping-costs` é descrita só para recalcular ou simular
o frete de um pedido que já existe. Cotar para o visitante de uma página é uso no limite disso. A documentação não pôde ser
aberta daqui; o formato veio de resumos de busca. **Nenhuma consulta foi aceita até hoje**, então os campos da resposta que
`lib/yampi/frete.ts` lê continuam sem prova.

**Linha de log:**
- `[frete] loja=<id> resultado=<ok|sem_opcao|outro_formato|recusou_NNN|limite|demora|erro> opcoes=N ms=T` — uma por consulta
  de verdade.
  `resultado=teto` diz que o teto da loja ou o de todas barrou (no máximo uma por minuto e loja).

## Passagem

**Provedor trocável:** `lib/yampi/frete.ts` (`cotarFreteYampi`). Quem calcular de outro jeito troca só ele; porta, tetos,
cache e gaveta ficam.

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
- sacola com dois pagamentos mostra o texto, não o frete de cada um;
- o prazo sai como "N dias úteis" quando o texto pronto da Yampi (`formated_delivery_time`) diz; sem isso, "N dias". Quem
  escolhe contar em dias úteis ou corridos é a loja, no checkout dela: a página promete o mesmo que ele.

**A loja fica sabendo** no cartão da Yampi que quem compra vê o valor na tela de pagamento (F33).

## Oferta (M12)

O CEP é pedido na chamada, depois do texto sob as opções (`freteDasOpcoes`): com mais de uma opção à venda há uma lista
para escolher, e a opção vai inteira na consulta. SKU vendido em ficha com campo de quantidade segue essa quantidade.
Conjunto com dois hosts de pagamento responde com o texto. O comparador não tem arquivo de conteúdo no repositório: quem
medir a Oferta tira o `esconder` desse bloco do arquivo dele.
