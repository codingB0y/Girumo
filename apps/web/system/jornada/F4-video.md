# Jornada F4: bloco de vídeo no artigo

Sem migração e sem mudança de CSP (a superfície `site` já libera `media-src https:` e os dois players).

## Contrato

Bloco `video` do campo `rico` (`lib/modelos/rico/blocos.ts`, estrito):

```json
{
  "tipo": "video",
  "video": "https://www.youtube.com/shorts/XXXXXXXXXXX",
  "capa": { "midia": "id-da-midia", "foco": null, "alt": "Pessoa mostrando peças dobradas" },
  "titulo": "Como separar o pedido",
  "texto": "Menos de um minuto"
}
```

- `video`: `""` (rascunho) ou o que `lerVideo` aceita (YouTube, Vimeo, `.mp4`/`.webm`), guardado como o `href` normalizado.
- `capa`: a foto de sempre ou `null`. `titulo` até 60, `texto` opcional até 80, os dois sem marcas; contam no tempo de leitura.
- Sem vídeo aceito ou sem capa, o bloco não aparece (nem na prévia) e trava a publicação. A capa entra em `fotosDoConteudo`
  (`corpo.N.capa`), que recusa mídia de outra loja.

## Passagem

- Em pé (9:16): arquivo e Shorts. Deitado (16:9): YouTube comum e Vimeo. A capa pedida é sempre em pé.
- A capa é um link, e o peso dos links do artigo (600) não vale nela: `.video-texto` volta a 400, e só o nome tem peso próprio.
- Nada do vídeo carrega antes do toque (`blog/script.ts`); sem JavaScript a capa é um link para o vídeo.
- No celular (até 480 px), o botão do quadro deitado é menor (52 px) para o nome de 60 letras caber.
- Colar `<iframe>` ou `<video>` com endereço completo e aceito cria o bloco sem capa e sem nome.
