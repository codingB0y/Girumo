# F6: o que se mexe nas páginas

Diferenças que uma foto parada da página não mostra, achadas comparando os modelos com os originais na rolagem e no passar
do mouse. Nenhum campo novo; nada muda para quem já usa.

- **Produto:** a barra de compra aparece em qualquer largura, não só no celular.
- **Oferta:** as fichas e as seções da loja, das provas, do que vem, do passo a passo e do Pix entram ao rolar.
- **Catálogo:** o cartão volta a levantar no passar do mouse. A entrada dos blocos pesava mais que o cartão e apagava o
  movimento dele.
- **Loja:** o botão de pôr no carrinho responde ao mouse.

## A regra da entrada (`.rv`)

Quem esconde é a classe que só o script põe no `<html>` (`anima`; no Blog, `js`): sem JavaScript, na prévia do editor e na
impressão, tudo aparece. Ela vai em `:where(…)`, para pesar uma classe só. `registro.test.ts` confere isso em todos os
modelos.
