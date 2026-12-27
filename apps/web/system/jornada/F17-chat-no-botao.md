# F17: o chat das páginas prontas abre no botão

## Contrato

Campo opcional nos modelos `inicio` e `atendimento`, na parte `atendimento`, logo depois de `chat`. A versão dos modelos não
muda, e quem não escolhe nada recebe o mesmo HTML de antes.

| Campo do conteúdo | Formato | Vazio ou ausente |
|---|---|---|
| `chat_abre` | `"pagina"` (já aberto no bloco) ou `"botao"` | `"pagina"` |

Com `"botao"`:

- O bloco mostra só o botão. O toque abre a conversa por cima da página (tela cheia no celular), sem rolar até o bloco.
- O carregador entra com o balão no canto da tela. De onde ele vem está em `<div hidden data-chat="gw_…" data-src="…/chat/w.js">`.
- Até 760 px de largura o balão fica acima da `.barra` e sai da tela enquanto ela está fora (`.barra.off`). A regra é CSS
  (`CSS_DO_BALAO`) e usa `translate`, porque o carregador escreve tamanho e lugar em linha com `!important`. A altura da barra
  vem do script, em `--barra`. A conversa aberta não sai do lugar.
- O carregador (`w.js`) passou a escrever o modo do chat no próprio iframe: `data-girumo-chat-quadro="balao"`, `"painel"`,
  `"tela"`, `"inline"`, `"oculto"` ou vazio antes de abrir. Quem só olha se o atributo existe não muda.
- Sem o chat em 4 segundos, o botão abre o WhatsApp, como já era.
- A regra de quem pode embutir o chat (`lib/chat/pagina-do-chat.ts`) não muda: ela lê o campo `chat`.

As duas formas saem de `blocoDoChat(c)`, em `lib/modelos/chat-na-pagina.ts`.

## Passagem

- Site da loja na frente (F15) que mede o toque no botão do chat: o iframe é `iframe[data-girumo-chat-quadro]` nas duas formas.
  `[data-girumo-chat-inline]` só existe na encaixada.
- Site da loja na frente que já ajusta o balão por conta própria escreve `translate` em linha, e isso vence a regra daqui.
