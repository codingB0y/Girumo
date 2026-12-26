import type { Letra } from "@/components/home/conteudo";
import { reais } from "@/components/home/reais";

/** As contas da página, sem React: minutos, horas na mão, grupo que lota, venda por grupo, tamanho e mensagem. */

type Faixa = readonly [min: number, max: number];

/**
 * O que a página recebe pronto do servidor (`NUMEROS`, em `textos.ts`). Preço, teste e tetos saem do código que os cumpre, e
 * esse código puxa o catálogo de planos, os roteiros de disparo e a validação das campanhas: importado daqui, iria tudo para o
 * celular da visitante.
 */
export interface Numeros {
  preco: Readonly<Record<Letra, number>>;
  /** GB para fotos e vídeos. */
  espaco: Readonly<Record<Letra, number>>;
  instagramMes: number;
  instagramMontar: number;
  diasDeTeste: number;
  diaDaCobranca: number;
  /** Pessoas num grupo: quantas cabem, com quantas o próximo abre e com quantas o link passa para ele. */
  cabe: number;
  abre: number;
  teto: number;
  limites: Readonly<Record<"grupos" | "posts" | "minutos", Faixa>>;
  /** O WhatsApp de vendas, sem a mensagem. */
  zap: string;
}

/**
 * O ritmo do post em muitos grupos: 20 a 60 s entre um e outro, sorteado no banco (`app.record_send`). Não há constante em
 * TypeScript para ele; `textos.test.ts` lê a migração.
 */
export const RITMO = { grupos: 35, minutos: 23 } as const;

export const NOME_DE_EXEMPLO = "Loja Exemplo";

export const POST_DE_EXEMPLO =
  "Chegou reposição, meninas! 🧡 Conjunto menino, do 1 ao 8.\nMínimo de 10 peças, pode misturar cor e tamanho.\nPedido no link 👇";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const mil = (n: number) => Math.round(n).toLocaleString("pt-BR");
export { mil, plural };

/** Quanto a Girumo leva de verdade para passar por `n` grupos. */
export const deVerdade = (n: number) => Math.max(1, Math.round((n * RITMO.minutos) / RITMO.grupos));

export function extenso(m: number): string {
  if (m < 60) return plural(m, "minuto", "minutos");
  const h = Math.floor(m / 60);
  const r = m % 60;
  return plural(h, "hora", "horas") + (r ? ` e ${plural(r, "minuto", "minutos")}` : "");
}

const vai = (m: number) => `${(m < 60 ? m : Math.floor(m / 60)) === 1 ? "vai " : "vão "}${extenso(m)}`;

export function textoDoResultado(grupos: number, minutos: number) {
  return {
    destaque: `Na simulação, saiu nos ${grupos} grupos. `,
    resto: `De verdade levaria perto de ${extenso(deVerdade(grupos))}, com o seu celular livre. Na mão, colando de um em um, ${vai(grupos * minutos)} sem largar dele.`,
  };
}

/** Segundos do dia em "14:43". */
export function hhmm(segundos: number): string {
  const doDia = ((segundos % 86_400) + 86_400) % 86_400;
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${dois(Math.floor(doDia / 3600))}:${dois(Math.floor((doDia % 3600) / 60))}`;
}

/** A hora em que o post chega no grupo `k`, um a cada 40 s. */
export const quando = (inicio: number, k: number) => hhmm(inicio + (k - 1) * 40);

export const slug = (texto: string) =>
  texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") ||
  "loja-exemplo";

export const nomeDaLoja = (loja: string) => loja.trim() || NOME_DE_EXEMPLO;

export const entre = (valor: number, [min, max]: Faixa) => Math.min(max, Math.max(min, valor));

/** De segunda a sábado são 26 dias por mês; um dia de trabalho, 8 horas. */
export function naMao(grupos: number, posts: number, minutos: number) {
  const total = grupos * posts * minutos * 26;
  const horas = total / 60;
  const dias = horas / 8;
  const numero = horas >= 10 ? String(Math.round(horas)) : `${Math.floor(horas)}h${String(total % 60).padStart(2, "0")}`;
  return {
    numero,
    /** O número encolhe quando ganha letras, para caber na coluna. */
    escala: numero.length > 3 ? 0.68 : numero.length > 2 ? 0.86 : 1,
    legenda:
      `${horas >= 10 ? "horas por mês" : "por mês"} colando o mesmo post, de grupo em grupo.` +
      (dias >= 1.5 ? ` É\u00a0perto de\u00a0${Math.round(dias)} dias de\u00a0trabalho.` : ""),
  };
}

/* ---------- lotou, abriu outro ---------- */
export interface Lotacao {
  atual: number;
  gente: number;
  nasceu: boolean;
  novos: number;
  fala: string;
}

export function comecaLotacao(grupos: number): Lotacao {
  return { atual: grupos, gente: 724, nasceu: false, novos: 0, fala: `O ${grupos} está com 724 pessoas.` };
}

export function chegamCem(l: Lotacao, grupos: number, { abre, teto }: Pick<Numeros, "abre" | "teto">): Lotacao {
  const n = l.atual;
  if (l.nasceu) {
    const cabem = teto - l.gente;
    const vao = 100 - cabem;
    return {
      atual: n + 1,
      gente: vao,
      nasceu: false,
      novos: l.novos + 1,
      fala: `${cabem} entraram no ${n}. As outras ${vao} já foram para o ${n + 1}, pelo mesmo link.`,
    };
  }
  const gente = l.gente + 100;
  if (gente >= abre) return { ...l, gente, nasceu: true, fala: `Perto de lotar. O ${n + 1} já abriu, com foto e descrição.` };
  const fala =
    l.novos && gente < 260
      ? `Agora são ${grupos + l.novos} grupos, e o preço continua o mesmo.`
      : `O ${n} está com ${mil(gente)} pessoas.`;
  return { ...l, gente, fala };
}

/* ---------- quem vendeu mais ---------- */
export const CLIENTES = [
  { nome: "Rosana Prado", final: "4417" },
  { nome: "Boutique Dona Zélia", final: "0932" },
  { nome: "Cleide Ramos", final: "7105" },
] as const;

const VALORES = [12456, 9180, 8340, 7630, 5612, 3390];

export interface Vendas {
  grupos: { g: number; v: number }[];
  /** O grupo de cada cliente e o valor que o campo sugere. */
  clientes: { g: number; v: number }[];
  subiu: number;
  achou: string;
}

export function comecaVendas(total: number): Vendas {
  const grupos = [12, 3, 7, 5, 9, 1, 2, 4, 6, 8, 10, 11]
    .filter((g) => g <= total)
    .slice(0, 6)
    .map((g, i) => ({ g, v: VALORES[i] }));
  const ultimo = grupos.length - 1;
  const em = [1, 3, ultimo];
  const valores = [4300, 2460, 1280];
  return {
    grupos,
    clientes: CLIENTES.map((_, i) => ({ g: grupos[Math.min(em[i], ultimo)].g, v: valores[i] })),
    subiu: 0,
    achou: "",
  };
}

/* ---------- o tamanho ---------- */
export interface Chaves {
  anuncio: boolean;
  insta: boolean;
  bling: boolean;
  monta: boolean;
}

export const recomendado = (c: Chaves): Letra => (c.monta || c.bling ? "g" : c.anuncio ? "m" : "p");

/** O G não tem teste: quando ele é o recomendado, o botão geral de teste leva o M. */
export const planoDeTeste = (letra: Letra): "p" | "m" => (letra === "p" ? "p" : "m");

/** O Instagram vem no G; no P e no M é à parte. */
export const aparte = (c: Chaves) => c.insta && recomendado(c) !== "g";

export function recomendacao(c: Chaves, grupos: number, { preco, instagramMes, instagramMontar }: Numeros) {
  const tamanho = recomendado(c);
  const letra = tamanho.toUpperCase();
  const comInsta = aparte(c);
  const soma = reais(preco[tamanho] + instagramMes);
  const junto = c.insta ? " O Instagram já vem junto." : "";
  return {
    tamanho,
    frase: c.monta
      ? `O seu é o G: a gente monta em uma semana, e a primeira cobrança só vem depois do seu ok.${junto}`
      : c.bling
        ? `O seu é o G: só nele o pedido do Bling entra sozinho.${junto}`
        : comInsta
          ? `Para isso sai melhor o ${letra} com o Instagram à parte: ${soma} por mês.`
          : c.anuncio
            ? "O seu é o M: mostra de qual anúncio veio cada pedido e quanto a campanha voltou."
            : `Com ${grupos} grupos, o P dá conta: posta, abre o próximo grupo e mostra quanto cada um vendeu.`,
    instagram: comInsta
      ? `O Instagram vem junto no G, de ${reais(preco.g)}. No P ou no M ele é à parte: mais ${reais(instagramMes)} por mês e ${reais(instagramMontar)} para montar, uma vez, cobrados na hora, fora do teste.`
      : "",
    comInstagram: comInsta
      ? `Com o Instagram: ${soma} por mês, mais ${reais(instagramMontar)} para montar, uma vez.`
      : "",
  };
}

export function notaDoTeste(comInstagram: boolean, diaDaCobranca: number): string {
  return `Cadastra o cartão e só paga no ${diaDaCobranca}º dia.${comInstagram ? " O Instagram é cobrado na hora." : ""}`;
}

export function mensagem({ loja, grupos, ...c }: Chaves & { loja: string; grupos: number }): string {
  const l = loja.trim();
  const fatos: string[] = [];
  if (c.anuncio) fatos.push("faço anúncio");
  if (c.bling) fatos.push("uso o Bling");
  if (c.insta) fatos.push("quero que quem comenta no Instagram receba o link do grupo");
  const ultimo = fatos.pop();
  const quem = l ? `Aqui é da ${/^(loja|boutique|butique)\b/i.test(l) ? "" : "loja "}${l}. ` : "";
  const resto = fatos.length ? `, ${fatos.join(", ")} e ${ultimo}` : ultimo ? ` e ${ultimo}` : "";
  const pede = c.monta
    ? "Quero que vocês montem para mim, no G."
    : `Quero ver a Girumo funcionando neles. Acho que o meu é o ${recomendado(c).toUpperCase()}${aparte(c) ? " com o Instagram à parte" : ""}.`;
  return `Oi! ${quem}Tenho ${grupos} grupos no WhatsApp${resto}. ${pede}`;
}
