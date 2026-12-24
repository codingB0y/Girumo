# J4b: contato digitado num formulário do site — 25/12/2026

## Contrato

- `/j/f.js`, estático, gerado por `npm run chat:build` (10 min de cache, como o `/j/t.js`). Quem põe a linha dele na página é
  a etiqueta, uma vez, e só quando `host` + `caminho` da página aberta estão em `forms` (`GET /api/p/j/c/<chave>`). A regra é
  conferida de novo a cada envio: site que troca de página sem recarregar entra e sai na hora. No host da Girumo e no domínio
  próprio servido por ela, nunca: essas páginas já gravam o próprio cadastro.
- No `submit`, lê telefone, e-mail e nome e manda um `sendBeacon` a `POST /api/p/j/contato`. Sem telefone nem e-mail, não
  manda nada. `t` vai como `+55` e os dígitos.
- **O que é lido:** só `<input>` de tipo `text`, `tel` ou `email`, visível e editável, que diga ser o campo (tipo,
  `autocomplete`, nome, rótulo). Qualquer sinal de documento, cartão, senha, código, Pix ou de outra pessoa tira o campo,
  mesmo que ele também diga "telefone"; "outra pessoa" inclui família, responsável, titular, vendedora e empresa. O texto ao
  lado do campo também derruba, para o rótulo que o site não ligou a ele. `type=tel` sem nome que ajude só vale se esse texto
  falar em telefone. "Telefone de…" só passa seguido de algo da própria pessoa ("de contato", "do cliente"), e o título do
  grupo ("Responsável", "Dados da mãe") vale para os campos dele. Número que passa na conferência de CPF só vale com o DDD entre parênteses ou o +55.
- `i` sai da visita, da página e do telefone (ou e-mail): o mesmo contato repete o mesmo `i`, até depois de recarregar.
- `o` vai enquanto o primeiro pacote não saiu, e de novo se o `_fbp` ou o `_fbc` aparecer depois. Com `c: 2`, sem `fbclid`, `fbc` e `fbp`.
- **`ct`** vai no pacote e no contato: a hora guardada em `_gjc`; "pode" sem hora manda `1`; "só medir" sem hora e GPC, nada.
- **O mesmo telefone pelo servidor da loja e pelo formulário, em 30 minutos:** fica uma linha em `site_captures`, a do
  servidor (`source = 'site'`, que tem o `cid`). A do formulário é apagada. A origem
  dela (UTM, página e referrer, em bloco) passa para a do servidor quando só o formulário tem campanha, ou quando a do servidor
  veio sem origem nenhuma; `fbclid`, `fbc` e `fbp`, nunca. A linha que fica perde os três e a query da página quando
  eles não podem ir à Meta (`podeIrAoMeta`, em `ir-ao-meta.ts`): a pessoa disse "só medir", ou o aviso está ligado e ela não
  disse "pode". É `juntarCadastroRepetido`, chamada pelas duas portas depois de gravar.
- Tamanhos com gzip: `w.js` 11.483 bytes (teto 11.776), `t.js` 7.538 (8.192), `f.js` 3.778 (4.096).

## Passagem

- **O que fica de fora:** formulário em etapas que esconde o campo do telefone antes do envio; "formulário" sem `<form>`;
  envio por `form.submit()` no script, que não dispara o evento; DDD num campo separado; número de fora do Brasil; `iframe`
  de outro endereço e `shadow DOM`; `autocomplete="new-password"` posto no telefone ou no e-mail; envio antes de o `f.js`
  chegar;
  `type=number`; `type=tel` sem a palavra telefone por perto; celular digitado só com números que passa na conferência de
  CPF (um em cada cem).
- Campo-armadilha escondido por baixo de outro elemento ainda é lido, se o nome dele disser que é telefone ou e-mail.
- O servidor da loja que manda o cadastro sem `visita` e sem `fbp` não diz quem é a pessoa: em loja sem aviso, se ela disse
  "só medir" por outro caminho e ele chega depois do formulário, a linha guarda o `fbclid` da página que ele mandou.
- Telefone válido, mas errado, que a pessoa corrige e reenvia vira dois contatos: não há como saber que o primeiro não vale.
- **C1 (aviso de cookies):** `respostaNoPacote` (`chave.ts`) é o único lugar que traduz a resposta guardada em `c`, `cv` e
  `ct`, e `cabeca()` (`index.ts`) serve ao pacote e ao contato. O `f.js` recebe a resposta pronta; se o aviso passar a
  proibir ler o formulário, o ponto é `paginaLida()`.
- O leitor chega à etiqueta pela propriedade `girumo` da própria linha de script (`document.currentScript`): `t.js`/`w.js` e
  `f.js` de versões diferentes convivem no cache, então o contrato entre eles só ganha campo opcional.
