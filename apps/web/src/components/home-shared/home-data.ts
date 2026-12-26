import { LEGAL_ENTITY, controllerLine } from "@/lib/legal";
import { TAMANHOS, reais, zap, type Letra } from "@/components/home/conteudo";
import { planBySize } from "@/lib/billing/plan-catalog";

/**
 * Dados da home, a Vitrine (V4) em "/". Mockup aprovado no canvas "Girumo Home": V4P, 1440 e 390. Fontes em
 * girumo-design-refs/home-2026-10-15/v3-v4-paginas. Nome, preço e o que vem em cada plano são os de
 * `components/home/conteudo.ts`, a mesma lista de `/lp2` e das páginas de anúncio: aqui nada disso é digitado.
 */

export { reais, zap };
export type { Letra };

/** Cadastro. O teste de 7 dias depende de BILLING_TRIAL_ENABLED (lib/billing/trial.ts), ligada em produção desde 05/10/2026. */
export const SIGNUP_URL = "/signup";

export function plano(letra: Letra): (typeof TAMANHOS)[number] {
  return TAMANHOS.find((tamanho) => tamanho.letra === letra)!;
}

/** "P · Grupos". */
export function nomeDoPlano(letra: Letra): string {
  return `${letra.toUpperCase()} · ${plano(letra).nome}`;
}

/** O que o plano tem além de grupo sem limite e da equipe, que o cartão mostra à parte. */
export function destaquesDoPlano(letra: Letra): readonly string[] {
  return plano(letra).itens.filter((item) => item !== "Quantos grupos você tiver" && !/pessoas na equipe/.test(item));
}

/** `false` = fechado com a gente: não tem teste de 7 dias nem assinatura sozinha. */
export function temTeste(letra: Letra): boolean {
  return planBySize(letra)?.sale === "trial";
}

/** Quem vende, como a lei pede no site em que se contrata. */
export const QUEM_VENDE = `${controllerLine()}. ${LEGAL_ENTITY.jurisdiction}.`;

export type Pergunta = readonly [pergunta: string, resposta: string];

/**
 * As perguntas da home, que publica estas mesmas no JSON-LD de FAQ:
 * o dado estruturado tem que ser o que está visível na página.
 */
export const HOME_FAQ: readonly Pergunta[] = [
  [
    "Preciso trocar de número?",
    "Não. Você lê um QR Code com o seu número de sempre, como no WhatsApp Web. Só tem um celular? A Girumo te dá um código pra digitar nele mesmo.",
  ],
  [
    "Já tenho os grupos cheios. Aproveito?",
    "Aproveita. Conecta o número, marca quais grupos a Girumo organiza e sincroniza. Eles entram com a lotação de cada um.",
  ],
  [
    "Meu número corre algum risco?",
    "A Girumo só posta em grupo que você administra, nunca no privado, e controla o ritmo dos envios sem você configurar nada. Se o celular desconectar, você recebe um e-mail.",
  ],
  [
    "É difícil de montar?",
    "Conectar é ler um QR Code. Depois é colar o link na bio e agendar o primeiro post, e isso cabe na primeira tarde do teste.",
  ],
  [
    "E se eu não gostar?",
    "Você testa o P ou o M por 7 dias. Se cancelar antes do 8º dia, não paga nada. Depois, cancela quando quiser em Configurações. No G, você só paga depois de conferir a montagem e dar o ok.",
  ],
  [
    "Vocês fazem o anúncio pra mim?",
    "Não. No M e no G, a gente mostra o funil do anúncio até a venda e o custo de cada venda. Quem roda o anúncio é você ou a sua agência.",
  ],
  [
    "Serve pro meu ramo?",
    "Se a sua venda acontece em grupo de WhatsApp, serve: suplemento, cosmético, calçado, pet, mercado, eletrônico, atacado.",
  ],
  [
    "Posso pagar no Pix?",
    "Por enquanto, não. A assinatura é mensal, no cartão.",
  ],
];

export interface ImagemHome {
  src: string;
  width: number;
  height: number;
}

/**
 * Prints do painel atual (capturados em produção em 15/10/2026, loja piloto
 * renomeada para "Loja Exemplo" na imagem) e fotos gratuitas do Unsplash
 * (créditos em girumo-design-refs/home-2026-10-15/*\/fotos-unsplash/CREDITOS.txt).
 */
export const IMG = {
  campanhaDesktop: { src: "/home/painel-campanha-desktop.webp", width: 800, height: 783 },
  analiseDesktop: { src: "/home/painel-analise-desktop.webp", width: 800, height: 777 },
  inicioCelular: { src: "/home/painel-inicio-celular.webp", width: 780, height: 1554 },
  campanhaCelular: { src: "/home/painel-campanha-celular.webp", width: 780, height: 1554 },
  disparosCelular: { src: "/home/painel-disparos-celular.webp", width: 780, height: 1554 },
  gruposCelular: { src: "/home/painel-grupos-celular.webp", width: 390, height: 777 },
  hojeCelular: { src: "/home/painel-hoje-celular.webp", width: 390, height: 777 },
  linkRecorte: { src: "/home/painel-link-recorte.webp", width: 780, height: 210 },
  agendarRecorte: { src: "/home/painel-agendar-recorte.webp", width: 780, height: 440 },
  fotoDonaCafe: { src: "/home/foto-dona-cafe.webp", width: 1440, height: 800 },
  fotoMercado: { src: "/home/foto-mercado.webp", width: 440, height: 800 },
  fotoChaves: { src: "/home/foto-chaves.webp", width: 440, height: 802 },
  fotoBalcao: { src: "/home/foto-balcao.webp", width: 720, height: 1128 },
} as const satisfies Record<string, ImagemHome>;

/** Modelos de página (já em public/lp-templates, 780×1280). */
export const MODELOS = [
  { src: "/lp-templates/acesso-vip.jpg", nome: "Acesso VIP" },
  { src: "/lp-templates/lista-de-espera.jpg", nome: "Lista de espera" },
  { src: "/lp-templates/evento-ao-vivo.jpg", nome: "Evento ao vivo" },
] as const;

/** Rótulo único de todo botão que leva ao cadastro (uma intenção, um texto). */
export const CTA_TESTE = "Testar 7 dias grátis";
export const CTA_TESTE_CURTO = "Testar grátis";
