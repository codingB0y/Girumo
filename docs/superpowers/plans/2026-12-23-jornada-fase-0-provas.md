# Jornada — fase 0: o que provar antes de construir em cima

> Índice e contratos: `2026-12-23-jornada-00-indice.md`. O resultado vai para `_jornada-fase-0-resultado.md`, no molde
> de `_recuperar-fase-0-resultado.md`: uma linha por prova, com `confirmado`, `diferente` ou `não provado`, e a
> evidência apontando para o comando ou para a fixture.
> **Nada de dado de cliente no resultado:** nem nome da loja, telefone, e-mail, valor de venda ou URL com token.

**Nenhuma prova segura a entrega 1.** Elas seguram peças certas, ditas na coluna "Segura". O plano já tem o caminho de
reserva de cada uma.

## Já provado com o que está guardado

| ID | Pergunta | Resultado |
|---|---|---|
| P3 | O código que vai no link de pagamento chega inteiro no carrinho e no pedido da Yampi? | **Confirmado em 24/12/2026.** Um site de loja já manda um identificador próprio de 36 caracteres por visita em outro campo de `metadata`, e ele voltou inteiro e único em todos os pedidos e carrinhos dos últimos 30 dias, assim como o `gclid` (mais de 90 caracteres) e a página de origem. O `metadata[gj]`, de 26, vai pelo mesmo caminho. Formato no aviso: `metadata.data[]` com `{ key, value }` |

## Provas que dependem do Igor (cerca de 10 minutos cada)

| ID | Pergunta | Hipótese | Como provar | Segura | Se falhar |
|---|---|---|---|---|---|
| P1 | O número do atendimento pode usar a API oficial **sem sair do aplicativo** e avisar a Girumo de cada conversa? | Sim, pela "coexistência" oferecida pela Zernio. A documentação dela diz que o número próprio não paga taxa de número (entra na faixa normal por conta conectada), que a resposta dada pelo aplicativo também gera aviso, e que grupos e ligação ficam fora da API nesse modo | Ver o roteiro abaixo | W1, W2, X3 | Fica o nível 0 (código na mensagem, colado na observação do pedido) e o "como conheceu"; W1 e W2 saem da fila |
| P2 | Dá para ler o Search Console da loja só somando um e-mail de leitura na propriedade? | Sim: o e-mail da conta de serviço que a Girumo já tem, com acesso "Restrito" | O dono da propriedade soma o e-mail; `searchanalytics.query` por `page` e `query` devolve linhas dos últimos 28 dias | G3 | Pedir a permissão por OAuth (escopo sensível: revisão do Google) e adiar o G3 |
| P4 | A Zernio entrega o gasto da Meta por dia, campanha, conjunto e anúncio, e a que preço? | Sim. Conexão nova sem custo até 31/12/2026; a partir de 1/1/2027, o preço normal por conta conectada (US$ 6, 3 ou 1 por mês, conforme a quantidade) | Conectar a conta de anúncios; comparar 7 dias com o Gerenciador (diferença de até 1%); ler a página de preço e escrever a data | G2, C4 | G2 lê uma planilha exportada do Gerenciador; C4 sai como lista para baixar |
| P5 | No iPhone, a chave sobrevive entre o site e o domínio de links da mesma loja, e do navegador do Instagram para o Safari? | Entre subdomínios sim; do Instagram para o Safari não | Roteiro de 2 minutos com o J4 já no ar na piloto | Nada (só o texto de "limites" na tela) | Escrever o limite medido na tela Rastreamento |

### Roteiro da P1

Com um número de teste (nunca o da loja) no aplicativo WhatsApp Business atualizado:

1. Conectar o número na Zernio pelo fluxo de coexistência e escrever **o preço cobrado** e o que o fluxo pede (conta
   comercial da Meta, verificação, forma de pagamento). **Recusar o envio do histórico de conversas** quando o fluxo
   perguntar: a Girumo não guarda conversa, e a Meta oferece até 6 meses dela.
2. Registrar o aviso num endereço de captura que guarda só a **forma** do corpo (nome dos campos, tipo, tamanho), no
   molde de `infra/scripts/fase0-recuperar`.
3. De outro telefone, mandar `Oi! (CAT·7K3F2)`. Conferir se chegam: o texto, o telefone, o identificador da pessoa e a
   hora.
4. Responder **pelo aplicativo**. Conferir se a resposta também gera aviso (é o que mede o tempo de resposta).
5. Conferir que o aplicativo segue normal: lista de transmissão, grupos, etiquetas, catálogo e WhatsApp Web.
6. Se houver anúncio de clique para WhatsApp: clicar nele e conferir se vem o anúncio de origem (`referral`,
   `ctwa_clid`). Não havendo, escrever `não provado`: não trava W1, só W2.
7. Mandar mensagem de uma conta com nome de usuário e sem telefone à mostra, se houver: o telefone vem vazio?
8. Desconectar. O aplicativo continua funcionando? O histórico continua lá?

**Aprovado** com 1, 3, 5 e 8 confirmados. Só depois disso se fala com a loja sobre o número de verdade, e quem decide é
ela.

## Provas que acontecem dentro de um PR (sem depender de ninguém)

A credencial da loja é cifrada e só abre no servidor, então estas rodam por uma rota de leitura do **super admin**
(`getAdminContext`, como em `/api/admin/*`) que devolve **forma, nunca valor**: campo presente, tipo, tamanho e
contagem. A rota sai do código no fim do próprio PR.

| ID | PR | Pergunta | Como |
|---|---|---|---|
| P6 | V2, primeira tarefa | O detalhe do pedido no Bling traz itens, observação e número da loja? O número da loja é o do pedido da Yampi? Em quantos dos últimos 50 pedidos digitados a observação vem preenchida? | `GET /pedidos/vendas/{id}` em 50 pedidos, respeitando o ritmo do cliente do Bling |
| P7 | M7, primeira tarefa | O catálogo da Yampi traz foto, variação, preço, estoque e o código do link de compra de cada SKU? | `GET /catalog/products` com os `include` da documentação, primeira página |
| P8 | G1, primeira tarefa | `click_view` devolve a palavra para os `gclid` que a loja já tem? Quantos dias para trás? | Consulta de um dia, com três `gclid` guardados |
| P9 | C3, primeira tarefa | A conexão do Google da loja aceita criar lista de clientes, e com que uso (observar, excluir, segmentar)? | `validateOnly` no Data Manager e a leitura da lista no Google Ads |

## Fechamento

- Cada prova atualiza a linha dela em `_jornada-fase-0-resultado.md` e a ficha do PR que depende dela, no mesmo commit.
- Prova `diferente` que muda um contrato do índice: a sessão coordenadora corrige o índice **antes** de abrir o PR
  seguinte.
