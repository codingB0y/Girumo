# F30: link para postar, com a origem — 28/12/2026

Link da loja mandado numa conversa ou posto num story sem marca nenhuma entra no funil como "Direto", e a venda não diz de onde
veio. É a ideia 10 da spec (`docs/superpowers/specs/2026-12-23-jornada-design.md`): gerador de link padrão, para nenhum link
sair sem origem.

## Contrato

`GET` e `PATCH /api/jornada/ajustes` (`AjustesDaJornada`) ganham `medidos`: os hosts em que a visita é contada. São os sites
autorizados aqui e nos chats, com o par `www.`, os domínios próprios ativos e o host público da Girumo: a mesma lista que o
coletor confere (`enderecosDaLoja`). `dominios` continua sendo só o que a loja digitou.

## Na tela

- **Resultados › Rastreamento, "Link para postar":** a loja cola o link, toca em onde vai postar, e ele sai copiado com a marca.
  Quem monta é `linkParaPostar` (`lib/jornada/link-para-postar.ts`, puro): tira a origem que já estava no link, porque quem copia
  depois de clicar num anúncio levaria a do anúncio, mantém o resto como veio e recusa host em que a visita não é contada.
- **Resultados › Funil:** a linha "Direto" diz o que é e leva ao cartão (`HREF_DO_LINK`). A tabela por origem diz o mesmo na nota.

| Lugar | Marca | No funil | Na venda (V7) |
|---|---|---|---|
| WhatsApp: conversa ou status | `src=wa` | WhatsApp, em "Grupo e WhatsApp" | Veio do WhatsApp |
| WhatsApp: grupo | `src=grupo` | WhatsApp, em "Grupo e WhatsApp" | Veio de um grupo do WhatsApp |
| Instagram | `utm_source=instagram&utm_medium=social` | Instagram, em "Orgânico" | Veio de Instagram |
| Facebook | `utm_source=facebook&utm_medium=social` | Facebook, em "Orgânico" | Veio de Facebook |
| TikTok | `utm_source=tiktok&utm_medium=social` | TikTok, em "Orgânico" | Veio de TikTok |

## Passagem

- Nas redes o `utm_medium` faz falta: com o `fbclid` que o aplicativo põe no link e sem o meio, `classificarEntrada` devolve
  "Outras origens".
- Lugar novo entra em `LUGARES`. O teste passa cada um pela leitura de verdade (`entradaDaUrl` e `classificarEntrada`).
- Sinal de origem novo em `entradaDaUrl` entra também em `DE_ORIGEM_RE`: sem isso, o link copiado levaria a origem antiga junto.
- Anúncio não usa este cartão: o texto dele é o "Link do anúncio", logo abaixo.
- "Suas páginas" e a folha de publicar ainda copiam o endereço sem marca.
