# Planos V1, PR B: "Quanto cada grupo vendeu" na tela

26/12/2026. A conta é a de `V1-A.md`.

- Mora na Vitrine (`components/painel/resultados/vitrine/quanto-cada-grupo-vendeu.tsx`), logo abaixo dos números do topo, nas
  duas versões de Resultados. Recebe tudo por propriedade: dá para desenhar a mesma peça com dado inventado em outra página.
- Na loja com a Jornada, a soma dos grupos passa da linha "Grupo" do funil, e as duas contas estão certas: o funil credita por
  onde a cliente chegou, e aqui entra toda compra de quem estava num grupo, também a que veio de anúncio. A frase embaixo do
  título do bloco diz isso.
- Trocar de mês mantém o anterior na tela até a resposta chegar. Erro dele não derruba os outros blocos.
- O e-mail da semana e a Início não somam por grupo: o e-mail conta contatos novos por grupo, e a Início soma o total de
  `orders`. Nenhum dos dois lê `orders.group_name`, então nada mudou neles.
- `orders.group_name` continua gravado, mas nenhuma tela soma por ele.
