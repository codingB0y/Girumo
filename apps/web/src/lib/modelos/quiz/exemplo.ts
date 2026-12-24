/**
 * O texto de exemplo do quiz. Os produtos ficam por escolher: a loja põe os dela, na ordem que os pontos usam
 * (menor, médio, maior). Nomes, números e lugar são inventados.
 */
import type { Conteudo, ItemDeLista } from "../tipos";

type Pontos = readonly [number, number, number];

const print = (arquivo: "print-curto" | "print-longo", alt: string) => ({ exemplo: `${arquivo}.svg`, alt });

/** `[rotulo, descricao, pontos, extras]`. */
function op(rotulo: string, descricao = "", pontos: Pontos | null = null, extras: ItemDeLista = {}): ItemDeLista {
  const soma = Object.fromEntries((pontos ?? []).flatMap((n, i) => (n ? [[`pontos_${i + 1}`, String(n)]] : [])));
  return { rotulo, ...(descricao ? { descricao } : {}), ...soma, ...extras };
}
const eco = (eco: string, frase?: string): ItemDeLista => ({ eco, ...(frase ? { frase } : {}) });
const meio = (meio_texto: string, arquivo: "print-curto" | "print-longo", meio_legenda: string, meio_titulo?: string): ItemDeLista => ({
  meio_texto,
  meio_foto: print(arquivo, "Mensagem de cliente no WhatsApp"),
  meio_legenda,
  ...(meio_titulo ? { meio_titulo } : {}),
});

/** A mesma pergunta para quem marcou a 1ª resposta (está começando). */
const comecando = (pergunta_outra: string): ItemDeLista => ({ pergunta_outra, outra_para: "1" });

const perguntas: ItemDeLista[] = [
  {
    pergunta: "Pra começar: você já revende roupa?",
    opcoes: [
      op("Tô começando agora", "Vai ser a primeira compra pra revender", [3, 0, 0], {
        ...eco("Primeira Revenda"),
        chave: "comecando",
        res_resumo: "Seu começo: venda {f3}, {r4}, {r5}, mirando {r6} conjuntos no primeiro mês.",
      }),
      op("Já revendo, de casa", "No status, no Instagram ou pras conhecidas", [0, 3, 0], eco("Giro Rápido")),
      op("Tenho loja", "Física ou online", [0, 0, 3], eco("Arara Cheia")),
    ],
  },
  {
    pergunta: "O que mais te tira o sono na revenda?",
    ...comecando("Começando agora, qual é o seu maior receio?"),
    opcoes: [
      op("A cliente pedir um tamanho e eu não ter", "E ela comprar de outra", null, {
        ...eco("não ter o tamanho que a cliente pede.", "Por isso o seu vem separado na idade que ela mais pede."),
        ...meio("Eu separo o seu kit nessa idade, com conjuntos e vestidos sortidos. Quando a cliente pedir, você tem.", "print-curto", "Ana, quando o kit chegou"),
      }),
      op("O kit vir tudo nada a ver", "Estampa que não combina com o short", null, {
        ...eco("o kit vir tudo nada a ver.", "Por isso o seu vem separado nessa idade, com conjunto que combina."),
        ...meio("Eu separo o seu kit nessa idade, com conjunto que combina. Olha o que a Bia contou quando o dela chegou:", "print-longo", "Bia, quando o kit chegou"),
      }),
      op("A peça ficar parada no cabide", "Com o dinheiro do mês junto", null, {
        ...eco("a peça ficar parada no cabide.", "Por isso o seu tem o tamanho do seu ritmo e do seu orçamento."),
        ...meio("Eu separo o seu kit na idade que a sua cliente pede. A Carla mandou isso uma semana depois de receber:", "print-curto", "Carla, uma semana depois"),
      }),
      op("Escolher mal no primeiro pedido", "Ainda não sei o que tem mais saída", null, {
        so_para: "comecando",
        ...eco("escolher mal logo de cara.", "Por isso o seu chega montado, na idade em que você quer começar."),
        ...meio("Você diz a idade e eu monto o kit sortido pra ela. A Fabi escreveu isto quando começou:", "print-curto", "Fabi, começando a revender"),
      }),
    ],
  },
  {
    pergunta: "A sua cliente mais pede roupa de que idade?",
    ...comecando("Você quer vender roupa para qual idade?"),
    dica: "Marca a faixa que mais sai. É por ela que o seu kit é escolhido e separado.",
    colunas: "2",
    opcoes: [
      op("P, M e G", "Bebê", null, eco("P, M e G", "pra bebê, no P, M e G")),
      op("1, 2 e 3 anos", "", null, eco("1, 2 e 3 anos", "pra crianças de 1, 2 e 3 anos")),
      op("4, 6 e 8 anos", "", null, eco("4, 6 e 8 anos", "pra crianças de 4, 6 e 8 anos")),
      op("10 a 16 anos", "Juvenil", null, eco("10 a 16 anos", "pra quem veste do 10 ao 16")),
      op("P a 8 anos", "Do bebê ao 8", null, eco("P a 8 anos", "pra bebê e crianças até 8 anos")),
      op("1 a 8 anos", "", null, eco("1 a 8 anos", "pra crianças de 1 a 8 anos")),
      op("1 a 10 anos", "", null, eco("1 a 10 anos", "pra crianças de 1 a 10 anos")),
    ],
  },
  {
    pergunta: "E ela pede mais de menina ou de menino?",
    ...comecando("Vai puxar mais pra menina ou pra menino?"),
    meio: true,
    meio_de: "2",
    meio_titulo_comum: "Anotado: {r3}, {r4}.",
    opcoes: [
      op("Mais menina", "Vestido, conjunto de saia e short-saia", null, eco("mais menina")),
      op("Mais menino", "Conjunto de bermuda e camiseta", null, eco("mais menino")),
      op("Os dois, meio a meio", "", null, eco("menina e menino")),
    ],
  },
  {
    pergunta: "Onde você mostra a peça pra vender?",
    ...comecando("Por onde você pretende vender?"),
    opcoes: [
      op("No status e nos grupos do WhatsApp", "", [0, 1, 0], eco("pelo WhatsApp")),
      op("No Instagram", "", [0, 1, 0], eco("pelo Instagram")),
      op("Levo na casa das conhecidas", "", [1, 0, 0], eco("pra conhecidas")),
      op("Na arara da minha loja", "", [0, 0, 1], eco("na sua loja")),
    ],
  },
  {
    pergunta: "Quantos conjuntos você vende num mês?",
    ...comecando("Quantos conjuntos dá pra girar logo de cara?"),
    dica: "Pode chutar. É pra acertar o tamanho do kit.",
    opcoes: [
      op("Até 20", "", [3, 0, 0], eco("até 20", "até 20 conjuntos por mês")),
      op("De 20 a 40", "", [0, 3, 0], eco("de 20 a 40", "de 20 a 40 conjuntos por mês")),
      op("De 40 a 80", "", [0, 1, 2], eco("de 40 a 80", "de 40 a 80 conjuntos por mês")),
      op("Mais de 80", "", [0, 0, 3], eco("mais de 80", "mais de 80 conjuntos por mês")),
    ],
  },
  {
    pergunta: "O que te dá frio na barriga antes de pagar?",
    meio: true,
    opcoes: [
      op("Mandar o Pix e o fornecedor sumir", "Nunca fui na loja, é longe daqui", null, meio(
        "A loja tem endereço e CNPJ abertos. Primeira compra? Te chamo de vídeo e mostro a loja antes do Pix.", "print-longo", "Dani, fechando o kit pelo WhatsApp", "Eu sei: Pix pra loja que você nunca viu dá medo.")),
      op("A peça chegar fina, diferente do vídeo", "", null, meio(
        "Os conjuntos são de algodão. Quem recebe abre a caixa e manda foto:", "print-longo", "Elisa, quando abriu o kit", "Eu sei: no vídeo é uma coisa, na mão é outra.")),
      op("Só ver o frete depois de pagar", "", null, meio(
        "No pagamento você escolhe: retirar na loja, mandar por transportadora ou receber no seu CEP, com o frete calculado ali mesmo. Já mandei kit para vários estados.", "print-curto", "Uma lojista, quando o kit chegou", "Você vê o frete antes de pagar.")),
      op("Travar o dinheiro todo num pedido só", "", null, {
        ...meio("Começa no tamanho que cabe e repõe quando girar. O kit do resultado cabe no que você marcar na próxima pergunta.", "print-curto", "Fabi, começando a revender", "Eu sei: travar o dinheiro todo num pedido aperta."),
        meio_escada: true,
      }),
    ],
  },
  {
    pergunta: "Quanto você quer investir neste pedido?",
    // Nas pontas da faixa de idade o orçamento não muda a indicação.
    pula_de: "3",
    pula_r1: "1",
    pula_r2: "4",
    dica: "O kit do resultado cabe no que você marcar. O frete aparece no pagamento.",
    opcoes: [
      op("Até R$ 500", "", [2, 0, 0], { ...eco("até R$ 500"), teto: "1", ate: "1" }),
      op("De R$ 500 a R$ 700", "", [2, 0, 0], { ...eco("de R$ 500 a R$ 700"), teto: "1", ate: "2" }),
      op("De R$ 700 a R$ 1.300", "", [0, 2, 0], { ...eco("de R$ 700 a R$ 1.300"), teto: "2", ate: "3" }),
      op("Mais de R$ 1.300", "", [0, 0, 2], { ...eco("mais de R$ 1.300"), teto: "3" }),
    ],
  },
  {
    pergunta: "Pra onde vai o seu pedido?",
    dica: "É pra te dizer como o kit chega.",
    opcoes: [
      op("Aqui na cidade", "Retira na loja ou recebe no CEP", null, eco("aqui na cidade", "Você retira na loja ou recebe no seu CEP. Escolhe no pagamento.")),
      op("Outra cidade do estado", "Por transportadora ou no CEP", null, eco("outra cidade", "O kit vai pela transportadora que você escolher, ou pro seu CEP. Escolhe no pagamento.")),
      op("Outro estado", "Envio com nota e rastreio", null, eco("outro estado", "Envio pro seu CEP, com nota fiscal e rastreio. O frete aparece no pagamento, antes de você pagar.")),
    ],
  },
];

export const EXEMPLO: Conteudo = {
  capa_titulo: "Qual kit de roupa infantil pra revender é o seu?",
  capa_texto: "A cliente pediu 4 anos e você só tinha 1? Em até 9 perguntas de um toque, você vê o kit separado na idade que ela pede.",
  quem_foto: { exemplo: "rosto.svg", alt: "Cabide" },
  quem_nome: "Marina, da {loja}",
  quem_frase: "Eu separo o seu kit aqui na loja",
  sob: "Leva 1 minuto. Sem cadastro pra começar.",
  perguntas,
  indicados: [
    { produto: [], pecas: "20", unidade: "conjuntos" },
    { produto: [], pecas: "40", unidade: "conjuntos" },
    { produto: [], pecas: "80", unidade: "conjuntos" },
  ],
  cap_titulo: "Última pergunta: qual é o seu WhatsApp?",
  cap_texto: "O seu kit aparece em seguida, aqui na tela. No WhatsApp, a gente te manda o vídeo dele e, na primeira compra, te mostra a loja por chamada de vídeo antes do Pix.",
  cap_placeholder: "(11) 99999-9999",
  cap_botao: "Ver o meu kit",
  cap_fala: "Atendimento atencioso do começo ao fim.",
  cap_autor: "Bia, cliente",
  cap_aviso: "O número fica com a loja, pra falar com você sobre o kit e medir os anúncios. Não quer mais mensagem? É só falar.",
  ana_titulo: "Escolhendo o seu kit...",
  ana_itens: [{ texto: "Idade: {r3}, {r4}" }, { texto: "Ritmo: {f6}" }, { texto: "Orçamento: {r8}" }],
  res_selo_rotulo: "Seu perfil:",
  res_selo_valor: "{r1}",
  res_titulo: "Seu kit é o {produto}",
  res_resumo: "Você vende mais {f3}, {r4}, {r5}, e gira {r6} conjuntos por mês.",
  res_por_peca: "o conjunto",
  res_total_legenda: "o kit",
  res_grade_rotulo: "Pra",
  res_grade_valor: "{r3}",
  res_economia: "Poupa {economia} comparando peça a peça com o kit de {base_pecas}.",
  res_botao: "Pedir meu kit no WhatsApp",
  res_mensagem: "Oi! Fiz o quiz e deu o {produto} ({total}). Quero pedir esse kit.",
  res_botao_sob: "A conversa abre com o seu resultado. A gente confere o estoque e o frete com você antes do Pix.",
  res_botao_comprar: "Comprar este kit por {total}",
  res_botao_sob_comprar: "Você paga em **{pagamento}**, vendo o frete antes de fechar.",
  barra_botao: "Pedir",
  barra_comprar: "Comprar",
  res_diag_titulo: "Você marcou: {r2}",
  res_diag_texto: "{f2}",
  res_porque: [
    { texto: "É o kit da loja pra {r3}, menino e menina, bem sortido." },
    { texto: "No seu ritmo, {r6} conjuntos por mês, o kit de {pecas} acompanha a venda." },
    { texto: "Cada conjunto sai {preco}. O kit inteiro, {total}." },
    { texto: "Cabe no que você quer investir: {r8}." },
    { texto: "Nada de kit no escuro: a gente confere o estoque e o frete com você antes do Pix." },
  ],
  res_outro_texto: "Se der pra chegar a {outro_total}, o {outro} tem {outro_pecas} conjuntos a {outro_preco} cada, {outro_diferenca} a menos por conjunto.",
  res_outro_cabe: "Dentro do que você marcou dá pra levar o {outro}, com {outro_pecas} conjuntos a {outro_preco} cada: {outro_diferenca} a menos em cada um.",
  res_outro_menor: "Prefere um pedido mais enxuto? O {outro} leva {outro_pecas} conjuntos e fica em {outro_total}.",
  res_outro_vendo: "Este não é o indicado pra você. O que o quiz escolheu foi o {outro}.",
  res_outro_botao: "Ver o {outro}",
  res_voltar: "Voltar pro kit do quiz",
  res_entrega: "{f9}",
  sem_titulo: "Vamos montar o seu kit juntos",
  sem_texto: "Chama a gente no WhatsApp: com as suas respostas, separamos o que faz sentido pra você.",
  sem_botao: "Falar no WhatsApp",
  depoimentos: [
    { frase: "Comecei com o menor kit pra testar. Já separei o dinheiro do próximo.", autor: "Fabi, começando a revender", print: print("print-curto", "Print da mensagem"), para: "1" },
    { frase: "Chegou tudo certinho. Postei no mesmo dia e já teve gente perguntando.", autor: "Ana, no dia em que o kit chegou", print: print("print-curto", "Print da mensagem"), para: "1" },
    { frase: "Recebi faz poucos dias e boa parte já saiu. Vou pedir de novo ainda este mês.", autor: "Carla, uma semana depois", print: print("print-curto", "Print da mensagem"), para: "2" },
    { frase: "Ainda estou abrindo a caixa, mas pelo que já vi a qualidade me surpreendeu.", autor: "Elisa, abrindo o kit", print: print("print-longo", "Print da mensagem"), para: "2" },
    { frase: "Veio bem variado e as estampas conversam com os shorts. Era o que eu precisava pra montar a arara.", autor: "Bia, quando o kit chegou", print: print("print-longo", "Print da mensagem"), para: "2" },
    { frase: "O pedido chegou antes do que eu esperava.", autor: "Uma lojista, quando o kit chegou", print: print("print-curto", "Print da mensagem"), para: "3" },
    { frase: "Gostei muito do acabamento. Meu próximo pedido vai ser maior.", autor: "Dani, cliente", print: print("print-curto", "Print da mensagem"), para: "3" },
  ],
  prova_titulo: "Pedidos que saíram da loja, cada um com o nome de quem comprou",
  prova_texto: "Mandamos para vários estados. Todo kit sai com nota fiscal, e o que vai pro seu CEP sai com rastreio.",
  prova_fotos: [
    { foto: { exemplo: "pacote.svg", alt: "Pacote de pedido" }, legenda: "Com o nome de quem comprou" },
    { foto: { exemplo: "pacote.svg", alt: "Pacote de pedido" }, legenda: "Pronto pra viagem" },
    { foto: { exemplo: "pacote.svg", alt: "Pacote de pedido" }, legenda: "Com nota fiscal" },
  ],
  prova_video_botao: "Ver uma cliente abrindo o pedido",
  prova_fala: "Quero vender logo pra voltar a comprar.",
  prova_autor: "A cliente do vídeo, quando o pedido chegou",
  prova_mais: "Ver mais mensagens de clientes",
  prova_prints: [
    { foto: print("print-longo", "Print da mensagem"), legenda: "Bia" },
    { foto: print("print-curto", "Print da mensagem"), legenda: "Ana" },
    { foto: print("print-curto", "Print da mensagem"), legenda: "Carla" },
  ],
  prova_nota: "Mensagens reais do WhatsApp da loja, com o sobrenome, o telefone e o endereço escondidos.",
  loja_titulo: "De onde sai o seu kit",
  loja_extra: "Primeira compra? Te chamo de vídeo e mostro a loja antes do Pix.",
  loja_video_botao: "Ver o caminho até a loja",
  como_titulo: "Como funciona, do botão até o kit na sua mão",
  como_passos: [
    { titulo: "Você toca em Pedir no WhatsApp", texto: "A conversa abre com o seu resultado, e a gente já sabe a idade que você vende." },
    { titulo: "A gente confere o estoque e o frete", texto: "E te manda o Pix ou o link do cartão pra fechar o pedido." },
    { titulo: "O seu pedido sai com o seu nome", texto: "Com nota fiscal. Pro CEP, com rastreio; por transportadora, no dia combinado." },
  ],
  como_passos_compra: [
    { titulo: "Toque em comprar aqui na tela", texto: "O pagamento abre no endereço da própria loja, com CPF ou CNPJ." },
    { titulo: "Depois a gente confirma as idades", texto: "Chamamos no WhatsApp para acertar os tamanhos do seu kit." },
    { titulo: "O pacote vai identificado pra você", texto: "Leva nota fiscal e, quando vai pelos Correios ou transportadora, o código de rastreio." },
  ],
  fecho_titulo: "Seu kit: {produto}",
  fecho_resumo: "{pecas} {unidade} · {total}",
  fecho_sucesso: "Separado na idade que você marcou, com conjunto que combina.",
  fecho_zap: "Falar com a vendedora",
  fecho_zap_mensagem: "Oi! Fiz o quiz e quero tirar uma dúvida antes de comprar.",
  fecho_nota: "Primeira compra? A gente te mostra a loja por vídeo antes do Pix.",
  indica_texto: "Conhece alguém que quer revender roupa infantil? Manda o quiz pra ela.",
  indica_botao: "Mandar o quiz no WhatsApp",
  indica_mensagem: "Fiz um quiz de 1 minuto que mostra o kit certo pra revender roupa infantil. Faz o seu:",
  refazer: "Refazer o quiz",
};
