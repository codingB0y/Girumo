/**
 * O corpo de `POST /api/p/j`: text/plain com JSON, até 8 KB. É texto da internet: o que não for exatamente o formato é
 * recusado inteiro, sem dizer por quê. A etiqueta importa daqui **só os tipos** (o zod não cabe nela).
 */
import { z } from "zod";

import { SUPERFICIES, TIPOS_DE_EVENTO, type Superficie } from "./tipos";

export type Pacote = {
  v: 1;
  /** gs_… (loja) ou gw_… (chat da loja). */
  k: string;
  /** Chave do visitante. */
  g: string;
  /** Chave da visita (mesmo formato). */
  s: string;
  /** 0 sem resposta, 1 pode, 2 só medir. */
  c: 0 | 1 | 2;
  /** Versão do aviso respondido. */
  cv?: number;
  /** Quando ele foi respondido, em segundos desde 1970. Sem ela (GPC, etiqueta antiga), vale a hora do pacote. */
  ct?: number;
  /** Celular, computador, tablet. */
  d: "c" | "p" | "t";
  /** No primeiro pacote da visita; vai de novo se `fbp` ou `fbc` aparecerem depois. */
  o?: EntradaDaVisita;
  /** De 1 a 20. */
  e: EventoDoPacote[];
};
export type EntradaDaVisita = {
  /** Host, caminho sem query e host do referrer (nunca o da própria loja). */
  w: Superficie; h: string; p: string; r?: string;
  /** utm source, medium, campaign, term, content; `i` é o `utm_id`. */
  u?: { s?: string; m?: string; c?: string; t?: string; n?: string; i?: string };
  /** `ad_id` da URL: só dígitos, até 25. */
  a?: string;
  x?: Partial<Record<"fbclid" | "gclid" | "gbraid" | "wbraid" | "ttclid" | "fbc" | "fbp", string>>;
};
export type EventoDoPacote = {
  /** 16 caracteres; repetir não conta de novo. */
  i: string;
  t: (typeof TIPOS_DE_EVENTO)[number];
  /** Quando, em ms. `lerPacote` aceita qualquer hora; `tempoDoEvento` limita. */
  a: number;
  h: string; p: string;
  /** Rótulo (até 120), produto (até 80), valor. */
  l?: string; r?: string; n?: number;
};

/**
 * O corpo de `POST /api/p/j/contato`: o envio de um formulário que a loja ligou. `o` vai quando a etiqueta ainda a tem:
 * o contato pode ser gravado antes do primeiro pacote, e a origem do cadastro sai da visita.
 */
export type PacoteDeContato = Pick<Pacote, "v" | "k" | "g" | "s" | "c" | "cv" | "ct" | "o"> & {
  /** O id do envio, 16 caracteres; repetir não cria outro cadastro. */
  i: string;
  /** A página do formulário. */
  h: string; p: string;
  /** Telefone, e-mail e nome, como a pessoa digitou. */
  t?: string; m?: string; n?: string;
};

export const BYTES_MAX = 8192;
const EVENTOS_MAX = 20;
// Os tetos de `LIMITES_DA_MENSAGEM` do chat do site.
const UTM_MAX = 200;
const CLIQUE_MAX = 300;
const CONTATO_MAX = 254;
/** `journey_events.value` é `numeric(12,2)`. */
const VALOR_MAX = 9_999_999_999.99;
const INTEIRO_MAX = 2_147_483_647;

/** Controle (C0, DEL, C1) ou metade de um par UTF-16, que o Postgres não guarda. */
export const PROIBIDO_RE = /[\u0000-\u001f\u007f-\u009f]|[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/;

const texto = (max: number) => z.string().max(max).refine((t) => !PROIBIDO_RE.test(t));
/** `zzzzz…` é do servidor: o lugar da visita que nasceu de um anúncio no WhatsApp. Nenhum sorteio dá isso. */
const chave = z.string().regex(/^(?!zzzzz)[0-9a-hjkmnp-tv-z]{26}$/);
const host = z.string().regex(/^[a-z0-9._-]{1,253}$/);
const caminho = texto(200).regex(/^\/[^?#]*$/);
const utm = texto(UTM_MAX).optional();
const clique = texto(CLIQUE_MAX).optional();

const entradaSchema = z.strictObject({
  // Conversa quem grava é o servidor (`journey_talk_link`), e ela não vale como visita ao site.
  w: z.enum(SUPERFICIES).exclude(["whatsapp"]),
  h: host,
  p: caminho,
  r: host.optional(),
  u: z.strictObject({ s: utm, m: utm, c: utm, t: utm, n: utm, i: utm }).optional(),
  a: z.string().regex(/^\d{1,25}$/).optional(),
  x: z
    .strictObject({ fbclid: clique, gclid: clique, gbraid: clique, wbraid: clique, ttclid: clique, fbc: clique, fbp: clique })
    .optional(),
});

const id = z.string().regex(/^[A-Za-z0-9_-]{16}$/);
const daVisita = {
  v: z.literal(1),
  k: z.string().regex(/^g[sw]_[a-z0-9]{16}$/),
  g: chave,
  s: chave,
  c: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  cv: z.number().int().min(0).max(INTEIRO_MAX).optional(),
  // Torta é como se não viesse: o relógio do aparelho não pode custar o pacote.
  ct: z.number().int().min(1).optional().catch(undefined),
  o: entradaSchema.optional(),
};

const eventoSchema = z.strictObject({
  i: id,
  t: z.enum(TIPOS_DE_EVENTO),
  a: z.number(),
  h: host,
  p: caminho,
  l: texto(120).optional(),
  r: texto(80).optional(),
  n: z.number().min(0).max(VALOR_MAX).optional(),
});

const pacoteSchema: z.ZodType<Pacote> = z.strictObject({
  ...daVisita,
  d: z.enum(["c", "p", "t"]),
  e: z.array(eventoSchema).min(1).max(EVENTOS_MAX),
});

const contatoSchema: z.ZodType<PacoteDeContato> = z.strictObject({
  ...daVisita,
  i: id,
  h: host,
  p: caminho,
  t: texto(CONTATO_MAX).optional(),
  m: texto(CONTATO_MAX).optional(),
  n: texto(CONTATO_MAX).optional(),
});

function lerJson<T>(texto: string, schema: z.ZodType<T>): T | null {
  // Um caractere ocupa ao menos um byte: o texto gigante nem chega a ser codificado.
  if (texto.length > BYTES_MAX || new TextEncoder().encode(texto).length > BYTES_MAX) return null;
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto, (nome, valor) => {
      // O zod pula `__proto__` em vez de recusar; aqui é chave a mais como qualquer outra.
      if (nome === "__proto__") throw new SyntaxError("chave recusada");
      return valor;
    });
  } catch {
    return null;
  }
  const lido = schema.safeParse(bruto);
  return lido.success ? lido.data : null;
}

export function lerPacote(texto: string): { ok: true; pacote: Pacote } | { ok: false } {
  const pacote = lerJson(texto, pacoteSchema);
  return pacote ? { ok: true, pacote } : { ok: false };
}

export function lerContato(texto: string): { ok: true; contato: PacoteDeContato } | { ok: false } {
  const contato = lerJson(texto, contatoSchema);
  return contato ? { ok: true, contato } : { ok: false };
}

/** A hora do evento dentro de [agora − 24 h, agora + 5 min], em ms inteiros: relógio errado não perde o evento. */
export function tempoDoEvento(a: number, agora: number): number {
  return Math.floor(Math.min(Math.max(a, agora - 24 * 3_600_000), agora + 5 * 60_000));
}
