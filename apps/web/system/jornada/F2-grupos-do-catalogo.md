# F2: grupos do catálogo

## Contrato

`site_pages.draft` do modelo `catalogo`, sem migração e sem subir a `versao`:

```json
{
  "grupos": [
    { "chip": "Mais vendidos", "titulo": "Os que mais saem", "texto": "Comece por aqui.", "produtos": ["101", "205"] },
    { "categoria": "Vestidos", "chip": "Vestidos" }
  ],
  "extras": [{ "produto": ["101"], "pecas": "30", "quantidade": "30 peças" }]
}
```

- `grupos[].produtos` (SKUs, opcional): com ele a `categoria` não é usada. Os grupos vêm antes das categorias, na ordem da
  lista; o produto fica no primeiro que o escolheu; quem sobrou segue por categoria.
- Endereço: `<catálogo>/<slug do chip, senão do título>`. Igual ao de outro grupo ou ao de categoria com produto fora dos
  grupos ganha `-2`, `-3`.
- Item sem produtos e sem categoria não aparece; o editor e a publicação avisam (`precisaDeUm` no campo de lista).
- `extras[].quantidade` (até 40): no cartão, `quantidade · idades`; sem ela, `resumo · idades`.

## Passagem

- Categoria que ficou toda dentro de grupos: o endereço dela leva à geral (como a categoria vazia). O Início ainda lista
  as categorias pela Yampi, sem saber dos grupos.
- O `sitemap.xml` não leva os endereços de categoria nem de grupo (já não levava).
- O campo `produtos` do grupo não tem `papel`: ele só mostra o produto.
- A linha de `extras` continua pedindo `pecas`.
