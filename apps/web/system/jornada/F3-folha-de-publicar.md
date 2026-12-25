# F3 — A folha "Falta para publicar"

A folha mostrava até dezenas de itens em fila, sem total, e perdia as marcas ao ir a um campo.

## Como ficou

- No alto, o total ("Faltam 16 fotos e 10 confirmações."), que acompanha as marcas.
- Três grupos, só os que existem: confirmações, fotos para trocar e campos para preencher.
- Cada foto é uma linha de 44px, e a linha inteira leva ao campo. A instrução aparece uma vez.
- As frases saem como quem visita lê (`comoSeLe` em `lib/modelos/publicar.ts`): só onde a página pública preenche o
  CNPJ ou o endereço, ou tira colchete e `**`. Sem o dado cadastrado, a folha manda cadastrar em "Dados da loja"; se
  sobra uma marca que a página calcula, um aviso aparece uma vez.
- As marcas ficam em `use-publicacao.ts` enquanto o editor está aberto. Cada uma guarda o texto do rascunho, as frases
  mostradas e o valor do que elas citam (dados da loja e outros campos): mudou, a marca cai.

O que trava publicar e o que o servidor confere não mudaram.

## Para quem mexer depois

- `COMO_A_PAGINA_ESCREVE` repete o que o `corpo` de cada modelo faz. Modelo novo, ou promessa que passe a sair como
  texto simples, entra lá.
- Marca calculada que sai de um campo com outro nome entra em `CAMPOS_DA_MARCA` (`publicacao-regras.ts`).
