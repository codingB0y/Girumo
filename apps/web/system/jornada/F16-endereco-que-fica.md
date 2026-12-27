# O endereço antigo que continua abrindo

## Contrato

- `site_redirects.keep` (`boolean`, nasce `false`). `false` = como sempre: `from_path` leva (301) a `to_path`. `true` = **endereço
  mantido**: `from_path` abre no lugar, com 200, o filho que mora em `to_path` (`/produto/<slug>`, `/catalogo/<categoria>`), e
  `to_path` leva (301) a `from_path`.
- CHECK `site_redirects_keep_formato`: mantido tem cara de página (minúscula, número, hífen, até 120), não é `/` nem reservado.
  Índice `site_redirects_keep_to_key`: um endereço mantido por destino em cada loja. O teto de 500 soma os dois tipos.
- A regra mora só em `lib/modelos/endereco-mantido.ts`:
  1. página no próprio caminho, no ar ou pausada, vence dos dois lados;
  2. só vale para filho de uma página no ar cujo modelo tem `filhos`. A de cima mudou de endereço: o destino acompanha. Destino que
     virou página, ou produto que mudou de slug: o mantido só redireciona;
  3. de cima pausada, produto que não existe, categoria vazia: responde o que o de baixo responderia;
  4. todo 301 passa por `destino()`: nunca dois saltos.
- Quem visita vê o mantido em tudo: links, canônica, `og:url`, dado estruturado, `sitemap.xml` e `metadata[pagina]`.

Ligar (a página de produto já no ar; troque os três valores):

```sql
insert into public.site_redirects (tenant_id, from_path, to_path, keep)
values ('<loja>', '/comprar/kit-exemplo', '/produto/kit-exemplo', true)
on conflict (tenant_id, from_path) do update set to_path = excluded.to_path, keep = true;
```

Desligar, voltando a redirecionar (ou `delete` da linha, para o endereço deixar de existir):

```sql
update public.site_redirects set keep = false where tenant_id = '<loja>' and from_path = '/comprar/kit-exemplo';
```

Por SQL o cache não é avisado: vale em até 5 minutos. Publicar qualquer página da loja faz valer na hora.

## Passagem

- No domínio do site o mantido vence o link de campanha de mesmo nome (`/kit`), como a página já vencia: o de dentro leva a ele, e o
  produto ficaria sem endereço. O link continua em `/r/kit`. Não ligue `/demo`: o sistema responde ali antes.
- **Medição:** o funil de um endereço novo é o palpite de `funilDoCaminho`, pelas palavras do caminho. `/comprar/…` cai em `loja`, o mesmo
  de `/produto/…`. Caminho sem palavra conhecida (`/kits/kit-exemplo`) fica sem funil, e a loja escolhe na tela.
- `listarRedirecionamentos` só devolve os que redirecionam. Quem precisa dos dois usa `listarEnderecosAntigos`. As leituras de
  `site_redirects` usam `select("*")`: o código pode chegar ao ar antes da coluna.
- Para quem cola a lista de endereços, o mantido é como página no ar: não se redireciona, e quem aponta para ele para ali.
- Mudar uma página para o caminho de um mantido apaga a linha dele, como já acontecia com o redirecionamento: a página passa a ser dona. Se
  ela sai de lá depois, o endereço vira redirecionamento comum para onde ela foi.
- Categoria não entra no `sitemap.xml` hoje, então a mantida também não.
- Link que a loja escreve à mão **para** o mantido (num artigo, `/comprar/kit-exemplo`) continua virando texto, como o de qualquer endereço
  que não é página: escreva `/produto/<slug>`, que sai com o mantido.
- `app/api/p/site/cadastro` não conhece o mantido: hoje nenhum modelo com `filhos` tem formulário de cadastro.
