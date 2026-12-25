# F3.2 — Brinde da Yampi: na página

## Contrato

Todos opcionais, texto ou foto, e sem efeito enquanto `ContextoDaPagina.brinde` é null. `versao` dos modelos não mudou.
Exemplos inventados.

| Campo (parte) | Modelo | Formato | Em branco |
|---|---|---|---|
| `brinde_selo` (`brinde`) | Loja | texto ≤ 60, promessa. `"Presente acima de {minimo}"` | "Brinde nas compras a partir de {minimo}" ou "Todo pedido leva" |
| `brinde_nome` (`brinde`) | Loja | texto ≤ 60, promessa. `"Um par de meias"` | nome do produto na Yampi |
| `brinde_foto` (`brinde`) | Loja | foto sem corte (`semCorte`), largura mínima 120 px. `{"midia":"<id>","alt":"Meias"}` | foto do produto |
| `sacola_brinde_falta` (`gaveta`) | Loja, Início, Produto | texto ≤ 90, promessa. `"Só {falta} para levar {brinde}"` | "Faltam {falta} para ganhar {brinde}" |
| `sacola_brinde_ganhou` (`gaveta`) | idem | texto ≤ 90, promessa. `"{brinde} é seu!"` | "Você ganhou {brinde}!" ou "Todo pedido leva {brinde}" |
| `sacola_brinde_curto` (`gaveta`) | idem | texto ≤ 24. `"Meias"` | nome do produto |
| `sacola_brinde_mais` (`gaveta`) | idem | texto ≤ 50, promessa. `"e as meias vão junto"` | "e o brinde vai junto" |

- Marcas: `{brinde}`, `{minimo}` e, na sacola, `{falta}`. Texto que cita um valor que não existe (`{minimo}` sem mínimo,
  `{falta}` depois de ganhar) dá lugar ao de sempre.
- A foto aparece inteira: 30 px de largura no bilhete e 32 px na faixa do Produto, na altura que ela tiver.
- A parte `brinde` pode ser escondida. O Produto não tem campo novo próprio: as frases da linha, da faixa e da barra são fixas.

## Passagem

- Nome e primeira foto que a loja deu ao produto do brinde na tela Produtos valem antes dos da Yampi (mesmo com ele escondido); `brinde_nome` e `brinde_foto` da página vêm antes dos dois.
- A conta da meta usa o `total` do `girumo:desenho` e vive em `SCRIPT_DA_GAVETA`. Os dados vão em `data-brinde`, na caixa
  `.gs-meta`, que só existe com brinde.
- O Produto passou a usar `gavetaCompleta` (só a Oferta usa a gaveta sem contas).
- "Pôr mais um" só oferece o que está na sacola ou o que a página vende com botão de sacola e no mesmo endereço de
  pagamento. O que o servidor devolveu com menos (ou acabou) não volta a ser oferecido.
- Mudar a quantidade desenha antes da resposta (`provisoria` no `detail`): ganho, brilho, anúncio e linha "Brinde" esperam
  o servidor.
- Com mínimo e dois pagamentos separados, a meta e a linha "Brinde" não aparecem: cada pedido é um.
- Na barra do Produto, "com brinde" só quando uma unidade chega ao mínimo; senão, "brinde a partir de R$ X".
- O bilhete da Loja só aparece em página que vende (há link de pagamento).
- Sem brinde, o corpo da Loja, do Início e do Produto (fora a gaveta, que o Produto trocou) é igual ao de antes.
