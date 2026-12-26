# F1: acertos do Início

## Contrato

Todos os campos são opcionais; a versão dos modelos não muda. Dados de exemplo inventados.

| Modelo | Campo do conteúdo | Formato | Vazio ou ausente |
|---|---|---|---|
| Loja | `destaque_bolha` | texto, até 24 | o bloco de categorias do Início usa `destaque_menu` e, sem ele, `destaque_titulo` |
| Início | `artigos` | lista, até 3, de `{ "artigo": link }` | o mais novo de cada assunto, até 3; faltando assunto, os mais novos |
| Início | `botao_comprar_abre` | `"carrinho"` ou `"produto"` | `"carrinho"` |

```json
{ "destaque_bolha": "Queridinhos" }
```

```json
{
  "artigos": [
    { "artigo": { "tipo": "pagina", "caminho": "/blog/como-escolher" } },
    { "artigo": { "tipo": "pagina", "caminho": "/blog/cuidados" } }
  ],
  "botao_comprar_abre": "produto"
}
```

- `artigos`: vale só artigo no ar (o endereço antigo leva ao novo), na ordem da lista e sem repetir; o que faltar para três é
  o mais novo de cada assunto que ainda não apareceu e, sem outro assunto, o mais novo que sobrou. Item vazio, página que não
  é artigo ou outro tipo de link não contam.
- `botao_comprar_abre: "produto"`: o botão é o mesmo link `<a href>` da foto, sem `data-girumo-evento` nem `data-sacola-*`, e
  o medidor conta um clique comum. Sem a página de produto no ar, vale o de sempre. Sem estoque, o aviso de esgotado.
  Com estoque e sem link de pagamento, o botão também abre o produto. Produto escondido não aparece no Início, como antes.
- `lojaNoAr` passou a ler `destaque_bolha` junto dos outros campos das prateleiras.
- Tipo `Campo`: `link` aceita `so: "artigo"` (o editor lista os artigos no ar, pelo título) e `escolha` aceita `padrao: true`
  (sem valor, a primeira opção aparece escolhida).

## Passagem

- `.defs` do Início ganhou `width:0;height:0`: é a única diferença no HTML de quem não preenche nada. Loja e Produto já
  tinham `width="0" height="0"` no `<svg>`, e o Quiz não tem esse desenho.
- O #829 mexe em `inicio/index.ts`, `loja/index.ts`, `tipos.ts` e `e2e/modelos-inicio.spec.ts`. O menu do celular que ele
  cria usa `destaque_menu`, não `destaque_bolha`: o nome curto é só do bloco de categorias do Início.
