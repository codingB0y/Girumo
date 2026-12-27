# F6: o que abre depois do toque

## Contrato

Campos novos de `site_pages.draft`, todos opcionais e de texto; `versao` não muda. Nenhum é promessa.

| Modelo | Campo | Até | Vazio ou ausente |
|---|---|---|---|
| Loja | `loja_video_rodape` | 60 | só o nome da loja no pé dos vídeos `v-loja` e `v-prova` |
| Oferta | `video_botao` | 40, `{preco}` | o texto do botão da ficha |
| Oferta | `loja_video_titulo` | 60 | "Como chegar na loja" |
| Oferta | `loja_video_texto` | 80 | sem linha |
| Oferta | `loja_video_botao` | 30 | sem botão; também some quando não há opção na página |
| Catálogo | `menu[].texto_gaveta` | 40 | o nome curto, como na Loja |

`lib/modelos/janela-do-video.ts` (`SCRIPT_DA_JANELA`) é o script de toda janela `.player` da Loja, do Produto e da Oferta:
toca ao abrir, para ao fechar e só então põe a capa, que é a imagem já na tela. Fechada, a janela não pede nada.

## Passagem

- Produto: `v-loja` e `v-cliente` levam o mesmo rodapé de `v-kit` (nome, `video_legenda` e botão curto), por variação.
- Oferta: a janela `v-cliente` deixou de existir. A capa pequena do topo é um link para `#video`, o vídeo que já está na
  seção dos envios; sem JavaScript, o link rola até ele.
- Quem criar outra janela de vídeo usa a classe `.player`, um botão com `popovertarget` e a capa dentro dele: o resto vem do
  script. O modelo Atendimento tem visor próprio (`<dialog>`) e não usa este.
- O que vale para toda janela (o toque no escuro, navegador sem `popover`) está em [F27-janelas.md](F27-janelas.md).
