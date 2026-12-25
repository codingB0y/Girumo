# O texto da política na folha de ligar uma lista

## Contrato

- Sem rota nem banco. `textoParaAPolitica(plataforma)`, em `lib/jornada/publicos/tela.ts`, devolve o texto que a loja põe na política de
  privacidade dela: para que serve a lista, para quem vai, o que vai (telefone e e-mail em código, sem o nome) e como sair.
- A folha de ligar (Google e Meta) mostra o texto fechado, em cima das duas caixas, com o botão de copiar. As caixas e o que elas gravam não mudaram.

## Passagem

- **Por quê:** as regras do Google para listas de clientes pedem que a política da loja conte que ela divide esses dados, e é nesta folha que a loja
  decide mandar. A declaração continua sendo dela: a Girumo não lê a política da loja.
- **Se mudar o que sai** (`FORMA` em `publicos/meta-forma.ts`, ou um campo novo no Google), este texto muda no mesmo PR.
- "Quem usa a política pronta não precisa mudar nada" depende de `modelos/texto/exemplo.ts`: o teste em `tela.test.ts` quebra se aquele texto deixar
  de contar as listas.
