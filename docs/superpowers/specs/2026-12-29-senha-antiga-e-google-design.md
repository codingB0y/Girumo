# A senha antiga cai quando a pessoa dona do e-mail entra com Google — design

**Data:** 29/12/2026 · **Status:** um PR. Pedido do Igor: "Consertar os dois" (este é o do cadastro).

## Pedido

O cadastro por senha não confere de quem é o e-mail. Quando a pessoa dona do endereço entra com Google, o Supabase junta as duas
entradas no mesmo login. A partir daqui, essa primeira entrada com Google cancela a senha antiga na hora, sem passo a mais no cadastro.

## O que acontece

1. A volta do Google chega em `POST /api/auth/oauth-complete`. A conta tem identidade `email`, a sessão nasceu no Google, e ninguém
   tinha provado o e-mail. O e-mail da conta passa a ser o do Google: os dois eram iguais quando o Supabase os juntou.
2. O servidor troca a senha por uma sorteada, que ninguém vê, e encerra todas as entradas (Supabase e `dz_session`). São dois
   cortes, com 2 s entre eles: o que estava em andamento no primeiro cai no segundo. A marca só é gravada na hora de entrar. Falhou no meio, até na criação da loja: sem cookie, e a próxima volta do Google refaz tudo.
3. A troca encerra também a sessão do Google que acabou de abrir. O servidor entra com a senha sorteada e devolve a sessão nova.
4. A pessoa lê um aviso, uma vez, e segue para onde ia. A vendedora lê sem a parte da Equipe, que ela não tem. `logs` ganha `auth.password.cancelled`, sem o e-mail.

Vale igual para quem ainda não tem loja: a senha cai antes de a pessoa ganhar a loja do convite ou a dela.

## A marca do e-mail provado

`app_metadata.email_provado` guarda o endereço, e só vale se for o e-mail atual da conta. Só a chave de serviço grava ali.

| Caminho | Grava? |
|---|---|
| Link de "esqueci a senha", com a senha nova salva | sim |
| Convite de quem ganhou a loja pelo admin | sim, na mesma chamada da senha |
| Troca de e-mail confirmada no endereço novo | sim, na mesma chamada da troca |
| Google, depois do cancelamento | sim |
| Link ou troca, numa conta com o Google de outro endereço e sem marca | não: quem decide é a volta do Google |
| Cadastro por senha, com ou sem convite da equipe | não: quem convidou também vê o código do convite |

Contas de antes não têm a marca. Quem criou a senha pelo link antes desta data e entrar com Google pela primeira vez perde a senha
uma vez, lê o aviso e cria outra se quiser. Quem só usa Google não tem identidade `email`, e nada muda.

## Decisões

- **Trocar a senha, e não apagar a identidade `email`:** o Auth não tem chamada de administração para apagar, e a senha continuaria.
- **Sessão nova por senha, e não por link:** é uma chamada só, e não depende de e-mail. Se falhar, o cookie basta.
- **Sem trava entre duas voltas ao mesmo tempo:** cada uma troca a senha, e a última vale. Uma das duas telas pode pedir para entrar
  de novo; a senha antiga cai de qualquer jeito.
- **Duas opções do painel do Supabase precisam ficar desligadas em produção:** juntar contas à mão ("Allow manual linking") e entrada
  por telefone. O job `advisors` confere em todo PR (`infra/scripts/check-auth-config.ts`).

## Limites conhecidos

- A tela de volta leva uns 2 s a mais, uma vez por conta.
- Se a senha da conta mudar na mesma hora da volta do Google, a tela pode pedir para entrar de novo.
- Quem já tinha sido posto na equipe continua nela. O aviso manda conferir.
- Conta aberta com o endereço digitado errado: quem é dono do endereço, entrando com Google, fica com a conta.
- Um token do Supabase já emitido vale até vencer (até 1 hora) para quem fala direto com o banco. As rotas do app o recusam na hora.
- Na aba Conta, trocar a senha ou o e-mail pede a senha atual, que a pessoa não conhece. O caminho é "Esqueci a senha".

## Provas

`src/lib/auth/senha-antiga.banco-local.test.ts` no Auth de verdade, `src/app/api/auth/oauth-complete/route.test.ts` em cada ramo e
`e2e/sessao-no-endereco.spec.ts` no aviso. A junção foi vista uma vez num Auth local com outro provedor: mesmo login, as duas
identidades, sessão `oauth`, e as chaves de `app_metadata` preservadas.
