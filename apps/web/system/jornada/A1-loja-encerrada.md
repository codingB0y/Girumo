# Jornada A1: loja encerrada desliga a Jornada

Encerrar a loja (apagar a conta, suspender ou excluir no admin) cancelava cobrança, agendamentos, Meta e WhatsApp, mas
deixava a Jornada ligada: a loja seguia sendo lida e podia mandar contatos de clientes ao Google e à Meta.

`encerrarLoja` agora desliga o interruptor (`journey_enabled`), esquece o cache e invalida o site
(`lib/jornada/desligar-jornada.ts`). Só depois de tudo que pode falhar; melhor esforço, nunca segura o encerramento
(a falha vai para o console com o id da loja).

Reativar a loja **não** religa a Jornada: o admin liga de novo, como o WhatsApp.
