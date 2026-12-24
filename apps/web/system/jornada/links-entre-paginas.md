# Links entre páginas da loja

## Contrato

- `c.noAr(caminho)` (contexto da página) → o caminho que abre hoje: ele mesmo, ou o novo se a página mudou de endereço
  (`site_redirects`). `null` = pausada, nunca publicada ou apagada.
- `destinoDoLink` e `ancora` já usam: link `pagina` ou `produto` sem página no ar não tem destino. Na página pública o botão some;
  na prévia ele fica, sem `href`, como os outros sem destino.
- Link `produto` depende de uma página do modelo Produto no ar em `/produto` (ou no endereço para onde ela mudou), e leva a
  `/produto/<slug>` (`M11.md`). Outro modelo nesse caminho não conta.
- `logoDoInicio(c, classe, html)` (`partes.ts`): o logo que leva à página inicial. Sem ela no ar, sai `<span>` com a mesma classe.
- `montarContexto({ mapa })`: só a rota pública passa o mapa. Sem ele (prévia, galeria, comparador) toda página conta como no ar.

## Passagem

- Modelo novo não monta `href` de outra página com `c.endereco(...)` direto: usa `ancora`, `destinoDoLink` ou `logoDoInicio`.
  `c.endereco` cru é só para os filhos da própria página.
- CSS e script do logo miram a classe, nunca `a.classe`.
- O editor e a publicação avisam que o botão aponta para uma página fora do ar (`avisos-ao-publicar.md`); ele aparece sozinho
  quando ela entrar no ar.
