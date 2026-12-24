import { z } from "zod";

/** `journey_sites.conversions`: o que a loja escolheu mandar, e para onde. Puro. `null` = desligado. */

const ACAO = z.string().regex(/^\d{1,20}$/);
export const conversoes = z.strictObject({
  /** A Yampi já avisa esta plataforma das vendas dela: a venda com pedido da Yampi não sai daqui para ela. */
  yampi_ja_avisa: z.union([
    z.strictObject({ meta: z.boolean(), google: z.boolean() }),
    // A forma antiga, uma resposta para as duas: ainda se lê, e grava-se a nova.
    z.boolean().transform((v) => ({ meta: v, google: v })),
  ]),
  /** A campanha de onde sai o pixel; `null` = o único que a loja tiver. */
  meta_campaign_id: z.guid().nullable(),
  google: z
    .strictObject({ account_id: z.string().regex(/^\d{10}$/), contato_bom: ACAO.nullable(), venda: ACAO.nullable() })
    .refine((g) => g.venda === null || g.venda !== g.contato_bom)
    .nullable(),
});
export type Conversoes = z.infer<typeof conversoes>;

/** O que está no banco e não tem a forma vale como desligado: a fila não anda, e os emissores de antes seguem. */
export function lerConversoes(bruto: unknown): Conversoes | null {
  const lido = conversoes.safeParse(bruto);
  return lido.success ? lido.data : null;
}

/** `dest_ref` do Google: conta e ação. O da Meta é o id do pixel. */
export const destinoDoGoogle = (conta: string, acao: string): string => `${conta}/${acao}`;
export function lerDestinoDoGoogle(destino: string | null): { conta: string; conversao: string } | null {
  const m = /^(\d{10})\/(\d{1,20})$/.exec(destino ?? "");
  return m ? { conta: m[1], conversao: m[2] } : null;
}
