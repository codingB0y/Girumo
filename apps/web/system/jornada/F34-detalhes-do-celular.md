# F34: os detalhes do celular iguais à página original

Sem migração, sem campo novo, e a `versao` dos modelos não muda.

## Contrato

- **Etiqueta do produto:** alarga até a palavra mais comprida do nome caber inteira. O teto é a borda da tela. Com palavra acima
  de 13 letras (`comprido`), a etiqueta fica na coluna e a palavra quebra.
- **Preço por peça na etiqueta:** é o número grande e sai sempre com os centavos ("20,00"). O total e as frases seguem sem o ",00".
- **Frete na página:** o bloco leva também a classe `fb`. É por ela que o site da loja na frente tira o balão do chat de cima do
  campo e do botão. O da sacola não leva, porque a gaveta abre por cima do balão.
- **Setas das fotos:** só com mouse ou teclado. No toque quem passa as fotos é o dedo, e a seta não aparece nem pega o toque.
- **Em 320 px:** o "Ver" do catálogo e o "Comprar" do início ficam numa linha só.

## Passagem

- Não troque `46% 1fr` por `46% minmax(0,1fr)` na `.vitrine`, nem `break-word` por `anywhere` no `h1`: com qualquer um dos dois a
  etiqueta para de alargar e o nome volta a quebrar no meio.
- Botão que aparece com `:focus-within` e passa a pegar o toque engole o próprio toque: o dedo desce na foto, o foco mostra a
  seta, e o dedo sobe nela. O navegador não entrega o clique a nenhuma das duas.
- Num botão `flex`, um espaço depois do texto só de leitor de tela (`.sr`) vira mais um vão.
- Mexeu em `frete/navegador.ts`? `npm run chat:build`: a página usa o gerado, `sacola/script.gerado.ts`.
