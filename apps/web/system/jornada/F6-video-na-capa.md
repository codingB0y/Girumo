# F6: vídeo curto que passa sozinho no lugar da foto

Um arquivo de poucos segundos, sem som e em volta, sobre a capa do produto e sobre a foto da loja no Atendimento.

## Contrato

Os dois campos são opcionais; a versão dos modelos não muda. Página que não os preenche sai igual.

| Modelo | Campo do conteúdo | Formato | Precisa de |
|---|---|---|---|
| Produto | `extras[].previa` | link de `.mp4` ou `.webm` | uma foto de capa (a enviada ou a do produto) |
| Atendimento | `loja_previa` | idem | `loja_foto` |

- `Campo` de `video` aceita `so: "arquivo"`: YouTube e Vimeo são recusados ao salvar e na caixa do editor.
- No Produto, uma variação empresta a prévia para as outras, e o toque na capa continua abrindo o vídeo inteiro.
- No Atendimento, com `loja_video` o toque abre o vídeo inteiro; sem ele, para e volta a prévia.

## Como passa (`src/lib/modelos/laco.ts`)

- O HTML leva só `data-laco` na caixa da foto. O `<video>` nasce no script, depois do `load`, e só anda enquanto a caixa
  aparece na tela e nenhuma janela de vídeo está aberta.
- Sem JavaScript, com menos movimento pedido no aparelho ou com economia de dados, fica a foto. No Atendimento sem
  `loja_video`, o toque ainda liga a prévia.
- A etiqueta não pode contá-lo como vídeo assistido: ele é mudo e em volta (`src/lib/jornada/medidor/video.ts`).
- O arquivo sai do endereço da loja: a Girumo não recebe vídeo. Quando o domínio da loja mudar de lugar, o link muda junto.

## Limite conhecido

No Produto a prévia não tem botão próprio de pausa: o toque é do vídeo inteiro.
