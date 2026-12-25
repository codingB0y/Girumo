# F3: artigo, "continue lendo" por assunto e abertura com marcas

## O que mudou

- **Continue lendo** (só na página do artigo): primeiro os artigos do mesmo assunto (`categoria`), depois os mais
  novos dos outros, sempre até três. O assunto é comparado sem caixa, acento nem espaço nas pontas. Sem assunto ou
  sem irmão, fica como era. O bloco do blog no Início não mudou. Nenhuma leitura nova no banco: o assunto já vinha
  no resumo dos artigos.
- **Abertura embaixo do título** (`sub`): aceita `**negrito**`, `*itálico*` e `[texto](destino)`, desenhados como nos
  pontos do resumo. O editor ganhou os botões Negrito, Itálico e Link, e salvar recusa link perigoso.

## Para quem mexer depois

- `marcas: true` num campo de texto liga os botões e a recusa. A recusa fica só em `esquemaDoModelo` (salvar): na
  leitura, um campo recusado sumiria da página.
- Os pontos do resumo (`topicos`) desenham as marcas, mas continuam sem botões e sem recusa ao salvar.
- A abertura não entra na busca, nos dados estruturados, no cartão nem no compartilhamento: esses usam o resumo curto.
- O CSS não mudou: o link da abertura sai sublinhado, na cor do texto dela.
