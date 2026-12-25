# F4 — Acabamento do artigo do blog

Todos os campos são novos e opcionais. `versao` do modelo não mudou; rascunho salvo continua valendo.

## Contrato

Link para o WhatsApp da loja, dentro de qualquer texto com marcas do artigo (o número vem de Dados da loja):

- `[Fale com a gente](whatsapp:)` — sem mensagem.
- `[Pedir](whatsapp:Ol%C3%A1%21%20Quero%2010%20pe%C3%A7as)` — mensagem em percent-encoding. Depois de `whatsapp:` só
  `A-Z a-z 0-9 % . _ ~ ! ' * -`; `(` e `)` vão como `%28` e `%29`; destino inteiro até 500.
- Sem o número da loja, o trecho sai como texto. `whatsapp://send?…` continua como antes.

Blocos do campo `corpo`:

```json
{ "tipo": "foto", "foto": { "midia": "bG9qYS1leGVtcGxv", "alt": "Tabela de medidas" }, "ampliar": true }
{ "tipo": "caixa", "estilo": "azul", "titulo": "Atenção", "itens": ["Pedido mínimo de 10 peças"] }
{ "tipo": "produto", "sku": "kit-exemplo", "quantidade": "10 peças" }
```

- `ampliar`: só `true` (ausente = desligado). O toque abre o arquivo enviado (`/api/p/media/<id>`) numa aba nova; não use
  `/_next/image` para isso, que responde como download.
- `estilo`: `"nota"`, `"etiqueta"` ou `"azul"` (Caixa em destaque).
- `quantidade`: até 60; toma o lugar do resumo do produto no cartão.

Autor próprio do artigo (conteúdo do artigo, parte `fim`):

```json
{
  "autor": "Autora de Exemplo",
  "autor_foto": { "midia": "cm9zdG8tZXhlbXBsbw", "alt": "Autora de Exemplo" },
  "autor_rotulo": "Convidada",
  "autor_texto": "Costura há dez anos.\nEscreve sobre revenda."
}
```

- `autor_foto`: 1:1, mínimo 144×144. `autor_rotulo`: até 30. `autor_texto`: até 400, quebra de linha aparece.
- A caixa é própria se houver foto, rótulo ou texto; o nome sozinho mantém a caixa do blog.
- O cartão do artigo na lista usa o `autor_foto` dele, quando há.
- `{loja}` na mensagem do link de WhatsApp vira o nome da loja.
- Nome: `autor`, senão `autor_nome` do blog, senão o nome da loja.
- `autor` preenchido e diferente do `autor_nome` do blog: foto, texto e link do blog não entram (o rótulo entra).
  Senão, o que faltar vem do blog. Com `autor_texto` próprio, o link do blog sai.

## Passagem

- Quem importar ou semear artigo pode usar os campos acima sem migração.
- Gerar o destino do WhatsApp com `destinoDoZapDaLoja(mensagem)` (`src/lib/modelos/rico/marcas.ts`).
- O teste `src/lib/modelos/blog/acabamento.test.ts` fixa o texto do artigo de exemplo por sha256: se ele mudar de
  propósito, atualizar o valor no mesmo PR.
