# Jornada C2c: acertos da revisão das conversões

Uma revisão independente do C2b achou seis casos. Este arquivo vale sobre o `C2a.md` e o `C2b.md` onde os contradiz. Nenhuma loja tem
`conversions` nem o aviso ligados.

## PR 1: quem pode sair (25/12/2026, sem migração)

### Contrato

- **O "pode" deste pedido vale antes de chegar ao banco.** `podeMandar` recebe `podeNaVersao`, a versão do texto no cookie. Continuam
  barrando: "só medir" em qualquer aparelho, descadastro, esquecimento, "pode" a texto antigo e GPC com o aviso ligado.
- **Página pronta:** com o aviso ligado, o cadastro grava também o "pode" do cookie, com a versão e a hora dele, como o pacote da etiqueta
  faria. Assim a linha da fila não depende de um pacote que pode ser bloqueado. `guardarResposta` recebe `resposta`, e não `soMedir`.
- **Chat:** a conversa aberta numa página da Girumo traz o cookie: o "pode" dele vale já, e é gravado no visitante, se for o mesmo; o "só
  medir" dele também conta. No site da loja ele não vem, e o `w.js` não tem espaço para mandá-lo
  (24 bytes até o teto): sem "pode", o servidor espera 7 s, mais que os 5 s do pacote da etiqueta, e pergunta mais uma vez. Pela fila, a linha
  fica `pulado`, `sem_permissao`, e é olhada de hora em hora por 7 dias.
- **Quem saiu da lista não sai em caminho nenhum do cadastro:** nem pelo servidor com a Jornada desligada (chat, página e link com `?cid=`), nem
  pelo pixel da tela. Na página, `pixel: null`; no chat, `evento: "-"`, e a conversa não avisa nada ao site (pixel, `girumo:lead` e
  `dataLayer`). A lista é lida em até 600 ms (`telefoneEmOptout`); sem saber, só a loja com aviso cala. O `concluir`
  repetido responde pelo telefone gravado, e não pelo do corpo.
- **Link:** a resposta de cada pessoa e `?cid=` vale por 1 minuto na instância, e se repete (também para quem saiu da lista nesse minuto). O teto de 20 por minuto continua, para as
  instâncias juntas.

### O que deixou de valer

- `C2b.md`: "Loja sem aviso e sem `conversions`: só o descadastro e o esquecimento barram" vale agora também com a Jornada desligada, no chat,
  na página e no link. O Bling já olhava o descadastro.
- `C2a.md`: "Cadastro de página sem o cookie da visita grava a resposta num navegador sem visita (…): 'só medir', GPC com aviso, ou nenhuma".
  Grava também o "pode", se o aviso está ligado e ele é à versão atual.

### Limites

- **Quem digita um número consegue ver que o pixel não disparou:** é o preço de não disparar. Cada tentativa grava um cadastro que a loja vê, e tem
  teto por IP.
- **Conversa aberta antes do deploy:** o `c.js` antigo não conhece o `"-"` e ainda dispara o pixel de quem saiu da lista.
- **`?cid=` de quem saiu da lista, repassado,** cala por 24 h o Lead do servidor de quem clicar nele. Para o `cid` falar só pelo primeiro navegador
  seria preciso guardar qual foi, e com a Jornada desligada não há chave de navegador.
- **Chat que leva ao grupo:** a tela do `/r/` ainda dispara o pixel da campanha no clique de quem saiu da lista. É o evento do clique, e não o
  do cadastro; o do servidor não sai.
- **Trocou "só medir" por "pode" e enviou em seguida:** o Lead do caminho antigo não sai; na fila, sai. Na dúvida, não manda.
- Mais de 20 instâncias perguntando pela mesma pessoa no mesmo minuto: as seguintes negam, como antes.
