# F3 — A folha "Falta para publicar"

A folha mostrava até dezenas de itens em fila, sem total, e perdia as marcas ao ir a um campo.

## Como ficou

- No alto, o total ("Faltam 16 fotos e 10 confirmações."), que acompanha as marcas.
- Três grupos, só os que existem: confirmações, fotos para trocar e campos para preencher.
- Cada foto é uma linha de 44px, e a linha inteira leva ao campo. A instrução aparece uma vez.
- As frases saem como quem visita lê (`comoSeLe` em `lib/modelos/publicar.ts`): CNPJ e endereço da loja no lugar, sem
  colchete nem `**`. Se sobra `{marca}`, um aviso aparece uma vez.
- As marcas ficam em `use-publicacao.ts` enquanto o editor está aberto. Cada uma guarda o que a pessoa leu
  (texto do rascunho e frases mostradas): mudou, a marca cai.

O que trava publicar e o que o servidor confere não mudaram.

## Para quem mexer depois

- Modelo novo que use `[trecho]` como link do WhatsApp entra em `COM_TRECHO_DE_ZAP`.
- Sem CNPJ ou endereço cadastrado, a marca `{cnpj}`/`{endereco}` continua à vista na folha, e a frase que a cita some da
  página. O aviso "a página preenche sozinha" não diz isso.
