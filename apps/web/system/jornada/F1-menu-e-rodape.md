# Menu do celular, parte da página, rodapé e endereço

## Contrato

- Item de `menu` (Loja, Produto e Início) ganha `texto_gaveta`, opcional, até 40 caracteres ("Nome no menu do celular").
  Vazio = `texto`. O menu do computador usa sempre `texto`.

  ```json
  { "texto": "Atacado", "texto_gaveta": "Comprar no atacado", "destino": "link", "link": { "tipo": "pagina", "caminho": "/atacado" } }
  ```

- Link de página ganha `parte`, opcional, `^[a-z][a-z0-9-]{0,39}$`. O destino recebe `#<âncora>`.

  ```json
  { "tipo": "pagina", "caminho": "/", "parte": "perguntas" }
  ```

  | Página | Valores de `parte` |
  |---|---|
  | Início | `destaque` `videos` `clientes` `confere` `atendimento` `loja` `duvidas` `blog` |
  | Loja | `destaque` `p-1` `p-2` `p-3` `p-4` `loja` `duvidas` |

  `perguntas` é aceito como outro nome de `duvidas`. `p-N` é a posição da prateleira na lista, com ou sem produto. Parte
  escondida ou que não existe: a página abre no começo. Publicar confere a página, não a parte.
- `atalhosDaLoja(contexto)` (`lib/modelos/loja`): `[{ nome, href }]` das prateleiras da Loja no ar com produto à venda, sem
  escapar. Precisa de `contexto.loja` e dos produtos (`produtosDaLoja`; sem ele, `produtos`). Modelo com
  `prateleirasDaLoja` recebe os dois.
- `linhasDoEndereco(marca)` e `enderecoEmUmaLinha(marca)` (`lib/modelos/marca`): o jeito de escrever o endereço. Sem escapar.

## Passagem

- O Catálogo tem o próprio `topo()` e ainda não lista as prateleiras: falta `prateleirasDaLoja: true` nele e chamar
  `atalhosDaLoja(c)` (ele já lê o catálogo inteiro).
- Na prévia, os atalhos para a Loja aparecem sem `href`, como os outros links para fora da página.
- Nada novo em `CAMPOS_DAS_PRATELEIRAS`: os quatro campos de antes já trazem os nomes. O cache `loja-no-ar` cai com o mapa.
- Página de produto: os SKUs das prateleiras são lidos à parte (`produtosDaLoja`), para não mudar os parecidos.
- O campo Endereço dos Dados da loja virou caixa de várias linhas (antes, a quebra não dava para digitar).
- Avisos do pedido: "Produto adicionado.", "<nome>: 2 no pedido.", "<nome>: só temos 2. Ajustamos a quantidade.",
  "<nome> saiu do pedido.". Continuam com "sacola": "Sua sacola mudou", "Sua sacola está vazia", "Abrindo sua
  sacola…", "Não conseguimos … a sacola" e os botões que a loja escreve.
- O título da gaveta da sacola herda a cor do topo dela (`.gs .gs-topo h2`): o `h2` de cada modelo não o pinta mais
  (`e2e/modelos-gaveta.spec.ts`).
- A linha "catálogo · políticas" tem a altura do texto e alvo de 44px (`e2e/modelos-rodape.spec.ts`). Quando quebra em
  mais de uma linha, abre 26px entre elas para um alvo não cobrir o outro.
