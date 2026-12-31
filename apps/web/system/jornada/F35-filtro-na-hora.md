# F35: o filtro do catálogo troca os produtos na hora

Sem migração, sem campo novo, e a `versao` dos modelos não muda.

## Contrato

- **Na página geral** o filtro não abre outra página: mostra o grupo escolhido e esconde os outros. Título, cartões, contagem e
  filtro marcado mudam juntos, e a grade sobe para logo abaixo do topo.
- **O endereço acompanha:** vira `<caminho>/<grupo>#kits`, com a consulta que já estava nele, sem passo novo no voltar. Recarregar,
  voltar de um produto e mandar o link mantêm o filtro.
- **A página de cada grupo continua existindo,** para link de fora, busca, outra aba e navegador sem JavaScript. Ela só tem o grupo
  dela no HTML, então ali o filtro abre a página do outro, como antes.
- **Medição:** um toque conta um `clique` e a `pagina` daquele grupo, os mesmos dois eventos de quando ela abria.
- **Filtro do fim da lista:** fica inteiro à vista também depois que a letra da loja chega e alarga os botões.
- **"Tirar" na sacola:** a palavra acaba onde o preço acaba. A área de toque continua de 44 px.

## Passagem

- O script lê `data-grupo` (no filtro, no título e nos cartões; vazio no filtro quer dizer todos) e `data-conta` (no filtro). Os
  dois só saem quando `c.filho === null`.
- O `history.replaceState` é o que faz a etiqueta contar a página do grupo. Sem ele a contagem muda, e quem volta de um produto num
  navegador que não guarda a página encontra a lista inteira.
- A consulta (`?src=`, o número do clique do anúncio) fica no endereço de propósito: a etiqueta chega depois da página, e quem toca
  antes dela perderia a origem da visita.
- A faixa dos filtros só se ajusta depois da letra se a pessoa ainda não a rolou.
- **Voltar atrás:** reverter o PR.
