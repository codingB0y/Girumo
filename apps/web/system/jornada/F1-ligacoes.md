# F1: as páginas se ligam como no original

## Contrato

Campo novo, opcional, em `site_pages.draft` (e `published.conteudo`) das páginas dos modelos `loja` e `produto`:

```json
{ "rodape_catalogo": "Ver o catálogo completo" }
```

Texto de até 40 caracteres, na parte `rodape`. Com texto e com `/catalogo` no ar, o rodapé ganha o link antes das políticas.
Sem um dos dois, o rodapé é o de antes. `versao` dos modelos continua 1. Sem migração.

Bloco de categorias do Início (nada novo gravado): com a Loja no ar e pelo menos duas prateleiras dela com produto à venda,
o bloco lista as prateleiras da Loja **publicada** (nome: `bolha_nome`, `menu` ou `titulo`; na principal, `destaque_menu` ou
`destaque_titulo`; quantidade: produtos com estoque; link: `<loja>#destaque`, `#p-1`…). Senão, as categorias de sempre.

- `Modelo.prateleirasDaLoja: true` pede a leitura; `ContextoDaPagina.loja` (`LojaNoAr`) é o que chega ao `corpo`.
- `GET /api/site/paginas/[id]` devolve `loja` para a prévia mostrar o mesmo que o ar.

## Passagem

- O `id` de cada prateleira sai de `lib/modelos/loja/prateleiras.ts`, usado pela Loja e pelo Início. Mudar a âncora é ali.
- A leitura (`lojaNoAr`) traz só os campos das prateleiras. Campo novo que mude o nome ou os produtos de uma entra em
  `CAMPOS_DAS_PRATELEIRAS` (`stores/site-paginas.ts`).
- Cache com as tags do mapa da loja: publicar, pausar e tirar do ar já derrubam.
- Leitura que falha: o Início e o editor abrem com as categorias.
