# F3: a folha "Falta para publicar" lê como a página

## O que mudou
- `{mes}` vira o mês na folha só onde a página troca: toda promessa da Loja e do Início (menos as que saem como digitadas) e, no Catálogo, só a `nota`.
- Catálogo: `*trecho*` em `passos.texto` e `dados.texto` vira itálico na página, e a folha agora mostra sem os asteriscos.
- `COMO_A_PAGINA_ESCREVE` (`lib/modelos/publicar.ts`) tem uma linha para todo modelo com promessa, inclusive Catálogo, Grupo VIP e Atendimento.

## O que os testes prendem
- `folha-como-a-pagina.test.ts`: desenha a página com uma frase de prova em cada promessa e compara com a folha. Modelo novo com promessa e sem linha na tabela falha com o nome dele. `extras.revenda` fica de fora (número, só entra em conta).
- `exemplo-publicavel.test.ts`: o exemplo de todo modelo publica depois que a loja põe o que é dela: fotos (com descrição), campanha, chat, produtos, vídeos, razão social e contato (Página de texto), e confirma as promessas.

Seção de um modelo novo que só aparece com dado da loja: o teste falha com `página=(nada)`; complete em `AJUSTES`.
