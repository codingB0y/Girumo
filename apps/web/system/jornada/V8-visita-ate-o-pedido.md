# Jornada V8: a visita de depois da compra não conta

30/12/2026. Sem rota nova. Uma migração, só com o corpo de `journey_rel_sale_visits`: a baseline não muda.

## Por que

O crédito aceitava qualquer visita até o fim do dia do pedido, porque muita venda do Bling só tem o dia. Quem comprava às
13h vindo do Instagram e voltava ao site às 14h pelo link do grupo ficava com a compra creditada ao grupo. A origem saía
certa na hora da compra e era trocada na madrugada seguinte, quando o cron refaz as vendas da semana. O funil tinha a mesma
folga: a venda entrava também no funil da página aberta depois dela.

## Contrato

A visita conta para a venda se **começou até a hora em que o pedido com certeza já existia**, com 5 minutos de folga.

| O que se sabe da venda | Até quando a visita conta |
|---|---|
| a hora do pedido | até ela |
| a hora do pedido e a do pagamento (só a Yampi diz) | até a que vier antes: o Bling pode ver o pedido minutos depois de pago |
| só o dia (12:00 em ponto de São Paulo) | até o fim do dia |
| só o dia e a hora do pagamento | até o pagamento |

- **A folga:** a hora da visita vem do relógio do navegador, que o coletor aceita até 5 minutos adiantado (`tempoDoEvento`, em
  `lib/jornada/pacote.ts`). E a visita montada com os dados do próprio pedido da Yampi pode ter hora segundos depois do
  pagamento.
- **Onde vale:** no último e no primeiro toque, em toda fonte de venda, no funil, nos cortes e na lista de clientes. Também no
  código da visita, digitado na venda ou colado na observação do pedido do Bling.
- **Não muda:** o começo da janela (conta do dia do pedido), a escada de quem não tem visita, o código do anúncio e o crédito
  cuja visita já saiu do banco.
- **No aplicativo** a conta é `pedidoFeitoAte(em, pagaEm)`, em `lib/jornada/credito.ts`, e `VendaParaCredito` ganhou `pagaEm`.
  **No banco** é `journey_rel_sale_visits`. O `credito.integration.test.ts` compara as duas, visita por visita.
- `REGRA` foi a 4: nas primeiras rodadas depois do deploy o cron refaz as vendas da loja, uma vez.

## Passagem

- **Mudou até quando a visita conta?** Mudar os dois lados no mesmo PR e subir `REGRA`.
- Quem volta só para pagar o Pix ou o boleto não muda a origem: vale a hora do pedido. **Limite:** na venda que está na Yampi e
  no Bling, essa hora é a que o Bling viu. Se numa loja o Bling só recebe o pedido depois de pago, a volta para pagar ainda
  conta. Para fechar isso, `journey_sale_upsert` teria que guardar a hora da Yampi quando junta as duas linhas.
- A hora do pagamento que chega sozinha, depois do crédito, não põe a venda na fila. Quem a refaz é a passada diária, que
  cobre a última semana.
- O código de uma visita que só começou depois do pedido não liga mais a venda, nem no mesmo dia. Pelo painel a resposta é
  "Essa visita é de depois da venda".
- `instanteDaCompra` (`lib/jornada/quem-montar.ts`) segue com o dia inteiro na venda do Bling. A pergunta lá é outra: se a
  pessoa já comprou depois do toque. Na dúvida, ela sai da lista de quem chamar.
