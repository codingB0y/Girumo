# F22: o nome de um trecho do artigo no endereço

## Contrato

- O bloco `subtitulo` do texto em blocos (M17) aceita `ancora`, opcional: o que vem depois do `#` no link que abre naquele trecho
  (`/blog/artigo#como-comprar`). Letras minúsculas sem acento, números e hífen entre eles, até 80 caracteres.
- Sem ela, o nome sai do título, como antes. Com ela, mudar o título não muda o link.
- Os nomes guardados são distribuídos primeiro: um título que daria o mesmo nome ganha `-2`, venha antes ou depois. Dois
  subtítulos com a mesma `ancora`: o primeiro fica com ela, e o outro usa o título.
- Serve para o artigo que já existia em outro site com esses links: quem guardou um deles, e o buscador que os mostra, continuam
  caindo no mesmo trecho.

## Passagem

- O editor preserva a `ancora` quando a loja muda o texto, o tamanho ou a posição do subtítulo e diz qual é o link. Não há campo
  para escrever: quem traz os artigos é que grava.
- Colar um texto pronto não traz `ancora`.
- Só o artigo usa: a página de texto não põe nome nos títulos.
- O esquema dos blocos é estrito, e a página pula o bloco que não conhece: conteúdo com `ancora` só pode ser gravado depois de este
  código estar no ar, e voltar a um código anterior a ele tira esses subtítulos da página.
