/* O que a página principal, as páginas de anúncio e o painel dividem: o WhatsApp de vendas e as dúvidas comuns.
   Nome, preço e o que vem em cada plano moram em `lib/billing/plan-catalog.ts`. */

export const WHATSAPP_URL =
  process.env.NEXT_PUBLIC_SALES_WHATSAPP_URL ||
  "https://wa.me/5562998191314?text=Ol%C3%A1!%20Quero%20saber%20mais%20sobre%20a%20Girumo.";

export const LP3_FAQ: ReadonlyArray<readonly [string, string]> = [
  [
    "Preciso trocar de número?",
    "Não. Funciona com o seu número de sempre, lendo um QR Code. Sem chip novo, sem app extra.",
  ],
  [
    "É difícil de usar?",
    "Se você usa WhatsApp, usa a Girumo. Painel em português e modelos prontos de página e de mensagem — você quase não configura nada.",
  ],
  [
    "Quantos grupos consigo gerenciar?",
    "Quantos você tiver, todos num painel só. O preço não sobe. E quando um enche, o próximo nasce sozinho.",
  ],
  [
    "E se eu não gostar?",
    "Você testa o P ou o M por 7 dias grátis: cadastra o cartão e, se cancelar antes do 8º dia, não paga nada. A gente avisa por e-mail antes da primeira cobrança. Depois disso você cancela quando quiser, sem multa e sem fidelidade, na própria tela de configurações: o acesso vale até o fim do período já pago. Os grupos e os contatos são seus de qualquer jeito.",
  ],
  [
    "Meus contatos ficam comigo se eu cancelar?",
    "Sim. O número é seu, os grupos são seus, os contatos são seus. Sem fidelidade, sem multa.",
  ],
];
