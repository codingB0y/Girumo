# F5: trazer para a biblioteca as fotos do site da loja

## Contrato

- Fila `site_photo_imports` (`20261225270000_trazer_fotos.sql`): RLS sem policy, só `service_role` lê e escreve. Não há
  rota para pôr na fila.
- Colunas que quem enfileira preenche: `tenant_id`, `url` (`https://`, até 2048), `kind` (`lp-media` ou `lp-logo`),
  `file_id` (uuid novo, único por loja) e `ext` (`jpg`, `png` ou `webp`, o formato real do arquivo).

```sql
insert into public.site_photo_imports (tenant_id, url, kind, file_id, ext)
values ('00000000-0000-4000-8000-000000000001', 'https://loja-exemplo.com.br/fotos/vestido.jpg', 'lp-media',
        '00000000-0000-4000-8000-0000000000f1', 'jpg');
```

- Id da mídia, conhecido antes de a foto chegar: `base64url("<tenant_id>/media/<file_id>.<ext>")`, com os uuids em
  minúsculas. `/api/p/media/<id>` dá 404 até a linha ficar `pronta`.
- `GET /api/cron/fotos` (`CRON_SECRET`, a cada 5 min): responde `{ prontas, recusadas, adiadas, erros }`; 500 se `erros`.

| `status` | Sentido |
| --- | --- |
| `na_fila` | esperando; com `error`, já falhou e volta em `next_try_at` |
| `pronta` | a mídia está em `uploads` |
| `recusada` | não volta sozinha; o motivo está em `error` |

| `error` | Sentido | Tenta de novo |
| --- | --- | --- |
| `endereco` | não é `https` na porta padrão, ou tem usuário | não |
| `host_de_fora` | o host não é de um domínio da loja | não |
| `host_interno` | o nome aponta para IP que não é público | não |
| `redirecionamento` | respondeu 3xx (nunca é seguido) | não |
| `http_<status>` | outro status | só 408, 425, 429 e 5xx |
| `grande_demais` | passa de 10 MB (foto) ou 5 MB (logo) | não |
| `formato` | não é a imagem que `ext` diz, ou passa de 64 milhões de pixels | não |
| `dimensoes` | lado acima de 8000 ou mais de 40 milhões de pixels | não |
| `limite_do_plano` | plano sem espaço, ou loja sem plano | não |
| `id_em_uso` | o caminho do `file_id` já tem outra mídia (outro `kind`, ou outro conteúdo) | não |
| `dns`, `demora`, `conexao`, `gravar`, `interno` | falha passageira | sim |
| `interrompida` | a rodada morreu na quinta tentativa | não |

## Passagem

- Regras: só loja `active` com `site_enabled`; os hosts são o domínio ativo da loja (`custom_domains`), o de cima e o
  `www.` dele, nunca um sufixo público (`lib/fotos-do-site/endereco.ts`).
- Cinco tentativas, com 5, 15, 60 e 240 minutos entre elas. A reserva vale 10 minutos, e `tries` impede que quem perdeu o
  prazo grave o resultado.
- A reserva alterna as lojas: fila longa ou site lento de uma não segura a outra.
- Limites: lotes de 8, 4 buscas juntas, 20 s por foto, nada novo depois de 120 s de rodada.
- O domínio do site cadastrado sem `www` não libera o `www.` dele (o contrário libera).
- Para tentar de novo uma `recusada`: `status = 'na_fila', tries = 0, error = null, done_at = null, next_try_at = now()`.
- Provas: os testes de `lib/fotos-do-site/`, `lib/media-store.guardar.test.ts`, `app/api/cron/fotos/route.test.ts`,
  `lib/fotos-do-site/fotos.integration.test.ts` e `infra/tests/trazer-fotos-check.sql`.
