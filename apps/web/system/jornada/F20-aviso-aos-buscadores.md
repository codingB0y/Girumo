# F20: os buscadores sabem na hora que a página mudou

## Contrato

- `GET /<chave>.txt` no domínio do site da loja: 32 letras e números em `text/plain`, sem mais nada, nem quebra de linha. É ali que
  o buscador confere que o aviso veio de quem cuida do site. O site da loja que fica na frente (F15) busca o mesmo em
  `/s/_raiz/<chave>.txt` e só o repete se o texto for igual ao nome do arquivo.
  - A chave sai da conta da loja (`chaveDosAvisos`), não fica gravada e é pública por desenho. A de outra loja dá 404.
- O feed do blog (F19) leva `<link rel="hub" href="https://pubsubhubbub.appspot.com/"/>`.
- Depois da resposta, e só em produção, sai aviso quando uma página publicada muda para quem visita: publicar (também voltar versão
  e parar teste), pausar, religar, mudar a busca e mudar o endereço. Publicar de novo sem mudar nada não avisa.
  - IndexNow (`api.indexnow.org`; Bing, Yandex, Naver e outros): o endereço da página, o antigo quando ela mudou de lugar e, no
    artigo, o da lista do blog. O Google não usa o IndexNow.
  - WebSub, só no blog: o hub é avisado de que o feed mudou, e é por ele que o Google lê o artigo novo.
  - Só sai endereço, e só de página que a busca podia mostrar antes ou pode mostrar agora. Com o site da loja na frente, só o que
    ele busca na Girumo (`dominioDoSiteEm`). Sem domínio do site ativo, nada sai.
- Nenhuma tela muda, e nenhuma resposta de rota muda.

## Passagem

- A regra é `avisarBuscadores` (`lib/modelos/buscadores.ts`), com o que ela lê e envia trocável no teste. Quem agenda é
  `avisarDaMudanca` (`publicacao.ts`), que nunca derruba quem publicou: recusa ou serviço fora vira uma linha no log, sem o endereço.
- Rota nova que mude uma página no ar chama `avisarDaMudanca` com a página **como estava**: é assim que se sabe que ela saiu da busca.
- Página gravada direto no banco não avisa ninguém. O `sitemap.xml` continua dizendo o dia de tudo.
- A página que na busca vira as dos produtos (`FILHOS[…].soDeBaixo`) não avisa, e a troca de preço também não: os endereços dos
  produtos chegam pelo mapa. O catálogo avisa o endereço dele, e não os das páginas de produto que tem embaixo (F21).
- O hub lê o feed assim que é avisado, então o aviso espera 3 segundos: é o tempo de a publicação derrubar o cache.
- Os testes de navegador rodam como `development`, e nada sai deles.
