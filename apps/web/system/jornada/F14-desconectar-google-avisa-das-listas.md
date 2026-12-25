# Desconectar ou trocar a conta do Google Ads avisa das listas

## Contrato

- `GET /api/integracoes/google-ads`: `conexao` ganha `leGasto` (Jornada ligada e conta escolhida: Resultados lê gasto e palavras por ela) e `contasComListas`
  (as contas em que a loja já tem lista de clientes; `[]` = nenhuma; `null` = não deu para ler). Sem banco novo.
- `lib/chat/google-ads-tela.ts`: `perguntaAoDesconectar`, `avisoDasListas` e `gravaSemPerguntar`, puras.

## Passagem

- **Por quê:** o bloco do Google Ads nasceu no Chat do site e só falava dos chats. Pela mesma conexão passam hoje o gasto, as palavras, os avisos de
  venda e as listas de clientes, e sem ela ninguém sai das listas que já estão no Google, nem quem pede para ser esquecido. A tela de Públicos já
  dizia isso; o botão que causa, não. Para a Meta o aviso existe desde a C4.
- **Login com uma conta só:** continua gravando sozinho, a não ser que a loja tenha lista em outra conta. Aí a tela mostra em qual e espera o clique.
- **180 dias** é o prazo de `publicos/google.ts` (`PERMANENCIA_DIAS`). Se mudar lá, muda em `SEM_QUEM_TIRE`.
- **Reconectar a mesma conta** retoma as listas na rodada seguinte, com as saídas que ficaram na fila (`publicos/tarefa.ts`). Em outra conta, elas nascem do zero.
