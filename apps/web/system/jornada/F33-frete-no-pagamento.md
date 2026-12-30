# Jornada F33: o frete fica na tela de pagamento

A Girumo não calcula o frete pela Yampi em loja nenhuma, e para de pedir à loja um pedido de teste que a Yampi recusa.

## Contrato

- `POST /api/integracoes/yampi/pedido-de-teste` **saiu**.
- `GET /api/integracoes/yampi`: `conexao` perde `frete_conferido_em`.
- Publicar uma página: o aviso `campo: "frete"` não vem mais em `avisos`.
- `Modelo.mostraFrete` saiu.
- `POST /api/p/site/frete` **não muda**. Sem pedido salvo ele responde a retirada dos Dados da loja, ou `[]`, e a página
  escreve "O frete aparece na tela de pagamento, antes de você pagar.", como já fazia em toda loja sem o pedido.
- Banco: nada muda. As colunas `quote_*` de `yampi_connections` ficam, vazias em toda loja.

O cartão da Yampi diz a toda loja conectada: "A Girumo não calcula o frete pelo CEP: quem compra vê o valor na tela de
pagamento da Yampi." A troca de plano, no painel, para de prometer o frete (as páginas de venda nunca prometeram).

## Passagem

- **Por quê:** a prova P10 rodou em 30/12/2026, com um pedido de teste de verdade, cancelado pela própria Yampi. Em três CEPs
  de estados diferentes ela respondeu 422, "Pedido inválido para realizar nova cotação de frete", no campo `order_id` (F32).
  A Girumo só aceitava pedido cancelado, para nunca usar o de uma cliente, e consultava antes de salvar: a loja que seguisse a
  instrução receberia um erro.
- **O que é fato e o que é leitura:** a recusa é do pedido, e não do CEP nem do acesso. Que o motivo seja ele estar cancelado é
  a leitura mais provável, não uma prova: nenhum pedido de outra situação foi consultado.
- **A página continua pedindo o CEP.** Com o site da loja na frente (F15), quem responde `/api/p/site/frete` no domínio dela pode
  ser o site dela, com o cálculo que ela já tinha, e a página da Girumo mostra. Nas outras lojas o campo só serve à retirada.
  Tirar o campo de quem não tem nem uma coisa nem outra é um acerto para quando outra loja publicar.
- **Se uma loja sem cálculo próprio pedir o frete na página,** há dois caminhos, e nenhum foi testado:
  - **Pedido manual deixado em rascunho.** Pelo que se lê da ajuda da Yampi em resumos de busca, ele não é venda, não reserva
    estoque e pode ser retomado depois. Só existe em alguns planos: na fase 0 o painel da loja testada não oferecia (Y7 de
    `docs/superpowers/plans/_recuperar-fase-0-resultado.md`). Para testar sem código: a loja cria o rascunho, o código interno
    dele vai para `quote_order_id`, pede-se o frete numa página e lê-se `quote_error`. Se cotar, a tela volta do histórico deste
    PR, trocando "já cancelado" por "em rascunho".
  - **Melhor Envio.** A conexão de hoje só lê etiqueta e rastreio. Calcular pede uma permissão nova, e cada loja autoriza de
    novo. Troca-se só `lib/yampi/frete.ts`.
- **A política da Girumo** ainda diz que o CEP e os itens vão para a Yampi "para calcular o frete". Hoje não vão; a frase fica,
  porque a porta continua pronta para isso.
- **Voltar atrás:** reverter o PR. Não há migração.
