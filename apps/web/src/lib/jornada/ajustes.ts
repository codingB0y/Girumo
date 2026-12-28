import { z } from "zod";

import { chaveDoTelefone } from "@/lib/pages/phone";
import type { AvisoDaLoja } from "@/lib/stores/jornada-sites";

import { conversoes, type Conversoes } from "./conversoes/config";
import { lerLinkDaPolitica, TEXTO_MAX, TEXTO_PADRAO } from "./aviso";
import type { FunilPronto } from "./tipos";

/**
 * O que a tela Rastreamento manda e recebe (`/api/jornada/ajustes` e `/paginas`). PURO: a tela importa os tipos e as
 * conversões; a rota recusa qualquer campo a mais.
 */

/**
 * Quem lê o formulário é a etiqueta (`/j/f.js`), só na página que a loja ligou aqui. Em `false`, a tela esconde o
 * interruptor e a API não deixa ligar outra; as já ligadas continuam.
 */
export const ETIQUETA_LE_FORMULARIO: boolean = true;

export const MAX_DOMINIOS = 20;
export const MAX_CHECKOUT = 5;
export const MAX_TELEFONES = 30;
export const MAX_FUNIS = 5;
export const PAGINAS_POR_VEZ = 50;
export const MAX_PAGINAS_DO_FUNIL = 100;

const FUNIS_DA_PAGINA = ["todos", "vip", "x1", "loja", "catalogo", "quiz", "bio"] as const satisfies readonly FunilPronto[];

const endereco = z.string().max(500);
/** `host` + `caminho`, como o relatório compara com `journey_visits.pages`: sem esquema nem o que vem depois do `?`. */
const paginaDoFunil = z.string().max(400).regex(/^[a-z0-9.-]+\/[^\s?#]*$/);

const funilProprio = z.strictObject({
  chave: z.string().regex(/^f_[a-z0-9_-]{1,40}$/),
  nome: z.string().trim().min(1).max(40),
  paginas: z.array(paginaDoFunil).min(1).max(MAX_PAGINAS_DO_FUNIL),
});
export type FunilProprio = z.infer<typeof funilProprio>;

/** `custom_funnels` é jsonb: o que não tiver a forma fica de fora, como no relatório. */
export function funisDaLoja(guardados: readonly unknown[]): FunilProprio[] {
  return guardados.flatMap((f) => {
    const lido = funilProprio.safeParse(f);
    return lido.success ? [lido.data] : [];
  });
}

const corpoDoAviso = z
  .strictObject({
    ligado: z.boolean(),
    texto: z.string().max(2000),
    link: z.string().max(2000),
    /** A loja declara que tem política publicada: exigido para ligar. */
    politica: z.boolean(),
    vendaSemVisita: z.boolean(),
    lista: z.boolean(),
    /** A loja diz que aceitou os termos do Google para listas de clientes: sem isto, nenhuma lista vai a ele. */
    termosDoGoogle: z.boolean(),
    /** O mesmo para os termos de Públicos Personalizados da Meta. */
    termosDaMeta: z.boolean(),
  })
  .partial()
  .refine((c) => Object.values(c).some((v) => v !== undefined));
export type CorpoDoAviso = z.infer<typeof corpoDoAviso>;

export const corpoDosAjustes = z
  .strictObject({
    dominios: z.array(endereco).max(MAX_DOMINIOS),
    checkout: z.array(endereco).max(MAX_CHECKOUT),
    telefones: z.array(z.string().max(40)).max(MAX_TELEFONES),
    funis: z
      .array(funilProprio)
      .max(MAX_FUNIS)
      .refine((f) => new Set(f.map((x) => x.chave)).size === f.length),
    /** O id de um aviso de prejuízo do sino: cala os objetos dele por 7 dias (X2). Vai sozinho no pedido. */
    calar: z.guid(),
    aviso: corpoDoAviso,
    /** O envio de conversões inteiro, ou `null` para desligar. Os ids são conferidos contra o que a loja conectou. */
    conversoes: conversoes.nullable(),
  })
  .partial()
  .refine((c) => Object.values(c).some((v) => v !== undefined) && (c.calar === undefined || Object.keys(c).length === 1));
export type CorpoDosAjustes = z.infer<typeof corpoDosAjustes>;

export const corpoDaPagina = z
  .strictObject({
    host: z.string().min(1).max(253),
    caminho: z.string().min(1).max(200),
    funil: z.enum(FUNIS_DA_PAGINA).optional(),
    ignorada: z.boolean().optional(),
    formulario: z.enum(["ligado", "desligado"]).optional(),
  })
  .refine((c) => c.funil !== undefined || c.ignorada !== undefined || c.formulario !== undefined);
export type CorpoDaPagina = z.infer<typeof corpoDaPagina>;

/** O `consent` que o pedido deixa, ou a recusa (sem repetir o que foi digitado). `quem` vem da sessão. */
export function mudarAviso(
  atual: AvisoDaLoja,
  pedido: CorpoDoAviso,
  quem: { id: string | null; agora: string },
): { ok: true; aviso: AvisoDaLoja } | { ok: false; erro: string } {
  const recusa = (erro: string) => ({ ok: false as const, erro });
  const vale = atual.texto || TEXTO_PADRAO;
  const versao = Number.isInteger(atual.versao) && atual.versao > 1 ? atual.versao : 1;
  const aviso: AvisoDaLoja = {
    modo: atual.modo === "aviso" ? "aviso" : "sem_aviso",
    versao,
    texto: atual.texto ?? null,
    link: atual.link ?? null,
    sem_visita: atual.sem_visita === true,
    declarado_em: atual.declarado_em ?? null,
    declarado_por: atual.declarado_por ?? null,
    ...(atual.termos_google_em ? { termos_google_em: atual.termos_google_em, termos_google_por: atual.termos_google_por ?? null } : {}),
    ...(atual.termos_meta_em ? { termos_meta_em: atual.termos_meta_em, termos_meta_por: atual.termos_meta_por ?? null } : {}),
  };
  if (pedido.texto !== undefined) {
    // Quebra de linha e qualquer outro caractere de controle viram espaço.
    const texto = pedido.texto.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim();
    if (!texto || texto.length > TEXTO_MAX) return recusa(`Escreva o texto do aviso, com até ${TEXTO_MAX} letras.`);
    aviso.texto = texto;
    if (texto !== vale) aviso.versao = versao + 1;
  }
  if (pedido.link !== undefined) {
    const bruto = pedido.link.trim();
    aviso.link = bruto ? lerLinkDaPolitica(bruto) : null;
    if (bruto && !aviso.link) return recusa("O link da política não serve. Use um endereço que começa com https://.");
  }
  const ligar = pedido.ligado === true && aviso.modo !== "aviso";
  if (pedido.ligado !== undefined) aviso.modo = pedido.ligado ? "aviso" : "sem_aviso";
  if (ligar) {
    if (pedido.politica !== true) return recusa("Para ligar, marque que a loja tem uma política de privacidade publicada.");
    // Mudar o padrão no código não pode mudar o texto de quem já ligou.
    aviso.texto ??= TEXTO_PADRAO;
  }
  // A loja nova nasce com o aviso ligado sem link, e muda o resto assim mesmo: só ligar ou apagar o link pede um.
  if (aviso.modo === "aviso" && !aviso.link && (ligar || atual.link)) {
    return recusa("Com o aviso ligado, é preciso o link da política de privacidade.");
  }
  if (pedido.vendaSemVisita !== undefined) aviso.sem_visita = pedido.vendaSemVisita;
  if (pedido.lista === false) Object.assign(aviso, { declarado_em: null, declarado_por: null });
  if (pedido.lista && !aviso.declarado_em) Object.assign(aviso, { declarado_em: quem.agora, declarado_por: quem.id });
  if (pedido.termosDoGoogle === false) {
    delete aviso.termos_google_em;
    delete aviso.termos_google_por;
  }
  if (pedido.termosDoGoogle && !aviso.termos_google_em) Object.assign(aviso, { termos_google_em: quem.agora, termos_google_por: quem.id });
  if (pedido.termosDaMeta === false) {
    delete aviso.termos_meta_em;
    delete aviso.termos_meta_por;
  }
  if (pedido.termosDaMeta && !aviso.termos_meta_em) Object.assign(aviso, { termos_meta_em: quem.agora, termos_meta_por: quem.id });
  return { ok: true, aviso };
}

export type RespostasDoAviso = { pode: number; soMedir: number; semResposta: number };

/** Cada número vira a chave de `chaveDoTelefone`. `posicao` começa em 1; o número nunca sai na recusa. */
export function lerTelefones(lista: readonly string[]): { ok: true; chaves: string[] } | { ok: false; posicao: number } {
  const chaves: string[] = [];
  for (const [i, bruto] of lista.entries()) {
    const chave = chaveDoTelefone(bruto);
    if (!chave || !/^[1-9][0-9]{9}$/.test(chave)) return { ok: false, posicao: i + 1 };
    if (!chaves.includes(chave)) chaves.push(chave);
  }
  return { ok: true, chaves };
}

/** A chave é DDD + 8 finais (o nono dígito não entra). */
export function textoDaChave(chave: string): string {
  return `(${chave.slice(0, 2)}) ${chave.slice(2, 6)}-${chave.slice(6)}`;
}

export type TelefoneDaLoja = { chave: string; texto: string };

/** Corpo de `GET` e `PATCH /api/jornada/ajustes`. */
export type AjustesDaJornada = {
  dominios: string[];
  /** Os hosts em que a visita é contada: os sites autorizados aqui e nos chats, os domínios próprios e o da Girumo. */
  medidos: string[];
  checkout: string[];
  telefones: { salvos: TelefoneDaLoja[]; propostos: (TelefoneDaLoja & { de: "numero_da_loja" | "chat" })[] };
  funis: FunilProprio[];
  instalacao: { temChat: boolean; chave: string; linha: string };
  aviso: {
    ligado: boolean;
    /** O que o visitante lê: o salvo ou o padrão. */
    texto: string;
    link: string | null;
    /** A página de privacidade que a loja publicou, para pôr no aviso com um toque. Só com o aviso ligado e sem link. */
    paginaDaPolitica: string | null;
    vendaSemVisita: boolean;
    listaDeclaradaEm: string | null;
    termosDoGoogleEm: string | null;
    termosDaMetaEm: string | null;
    /** Visitantes dos últimos 30 dias; `null` com o aviso desligado. */
    respostas: RespostasDoAviso | null;
  };
  /** O envio de conversões; `null` = desligado. */
  conversoes: Conversoes | null;
  podeMudar: boolean;
};

export type PaginaAchada = {
  host: string;
  caminho: string;
  funil: FunilPronto;
  fonte: "auto" | "manual" | "modelo";
  ignorada: boolean;
  formulario: "nenhum" | "achado" | "ligado" | "desligado";
  /** Servida pela Girumo: já grava o próprio cadastro, e a leitura do formulário não liga. */
  daGirumo: boolean;
  vistaEm: string;
};

/** Corpo de `GET /api/jornada/paginas`. */
export type PaginasAchadas = { paginas: PaginaAchada[]; total: number; podeMudar: boolean; leFormulario: boolean };
