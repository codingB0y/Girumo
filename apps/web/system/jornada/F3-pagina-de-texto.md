# F3: modelo "Página de texto" (`texto`)

Para privacidade, trocas, entrega e termos. Sem migração: `site_pages.model` só confere o formato do nome. Sem produto,
sacola ou script. Funil `todos`.

## Contrato

Campos (`src/lib/modelos/texto/index.ts`):

| Campo | Tipo | Obrigatório | Exemplo inventado |
|---|---|---|---|
| `topo_destino` | link | não (vazio = Início) | `{ "tipo": "pagina", "caminho": "/trocas" }` |
| `titulo` | texto, 120 | sim | `"Política de privacidade"` |
| `atualizada` | texto, 60 | não | `"Atualizada em {data}."` |
| `contato` | texto, 120 | só se o texto citar `{contato}` | `"contato@loja-exemplo.com.br"` |
| `corpo` | rico, 80 blocos | sim | `[{ "tipo": "paragrafo", "texto": "A {loja} faz assim." }]` |
| `razao_social` | texto, 120 | só se o texto citar `{razao}` | `"Loja Exemplo Ltda"` |
| `rodape_texto` | texto, 40 | não | `"Fale conosco"` |
| `rodape_destino` | link | não | `{ "tipo": "url", "url": "https://loja-exemplo.com.br/fale" }` |

`corpo` aceita só `paragrafo`, `subtitulo`, `lista`, `tabela`, `citacao` e `pergunta`.

Marcas no título, na data e no texto: `{loja}` (sem nome, "nossa loja", como nos outros modelos), `{razao}`
(`razao_social`), `{cnpj}` e `{endereco}` (Dados da loja), `{contato}`, `{data}` (dia da última publicação, dd/mm/aaaa,
fuso de São Paulo). Citada e vazia, trava publicar. Se o dado for apagado depois, a página no ar mostra
"(não informado)"; a prévia mostra a própria marca.

Outras regras:

- Desenho: letra (Lexend), cores de fábrica e tom escuro são os do Grupo VIP.
- `{contato}` com um e-mail vira link (`mailto:`) sozinho. Telefone, ou `{contato}` dentro de um link que a loja
  escreveu, sai como texto.
- O endereço da loja sai numa linha só (quebra vira ", "), no rodapé e em `{endereco}`.
- O rodapé não mostra a política que aponta para a própria página (o caminho, ou a URL inteira no domínio aberto).
- A página não entra em teste A/B.
- Mudar o texto de um bloco derruba a confirmação; tirar ou reordenar blocos, não.

O que o modelo trouxe para os outros usarem:

- `Campo` `rico`: `blocos?` (tipos aceitos, no esquema, na leitura e no editor) e `promessa?: string` (a frase da
  caixa de confirmação; a chave em `confirmed` é o id do campo).
- `Modelo`: `comData` (a rota passa `datas`), `viraPolitica` (aviso depois de publicar) e `faltasDoTexto`.
- `Aviso.link`: aviso que se resolve noutra tela.

## Passagem

O exemplo é uma política de privacidade, e cada frase sobre dados descreve o código de hoje. Mudou um destes, mude
`texto/exemplo.ts` junto:

- cookies `_gj` (400 dias), `_gjv` (30 min) e `_gjc` (400 dias), e as cópias no navegador: `lib/jornada/servidor.ts`,
  `lib/jornada/medidor/chave.ts`;
- cookie `gr_` (90 dias): `lib/links/deep-link.ts`;
- evento 90 dias e visita 400 dias: `lib/jornada/vendas/faxina.ts`; cadastro e conversa não têm limpeza;
- "Esquecer" (`journey_forget`) marca cadastros e conversas, e o telefone fica: o texto não promete apagar;
- clique num link do Instagram identifica a pessoa: `lib/links/short-link-click.ts`;
- IP usado na hora (cidade, teto de abuso em hash, Meta) e não gravado na visita: `lib/jornada/coletor.ts`,
  `lib/modelos/cadastro.ts`;
- o que vai à Meta e ao Google, com e sem hash: `lib/meta/dados-do-cliente.ts`, `lib/bling/eventos-meta.ts`,
  `lib/jornada/conversoes/`, `lib/jornada/publicos/meta-forma.ts` (`FORMA = "hash"`; `"texto"` muda a frase).

O texto é cópia: página já criada não acompanha mudança do exemplo.
