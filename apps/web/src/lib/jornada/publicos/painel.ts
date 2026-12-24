import { z } from "zod";

import type { Publico } from "@/lib/stores/jornada-publicos";

import type { Regra, UsoDoPublico } from "./regra";

/** O que `GET|PATCH /api/jornada/publicos` recebe e devolve. Puro: a tela usa os tipos. */

/** A Meta entra com o C4. */
export const pedidoDePublico = z.strictObject({ id: z.guid(), plataforma: z.enum(["google"]), ligado: z.boolean() });

export type EnvioNaTela = {
  ligado: boolean;
  situacao: "pequena" | "enviando" | "pronta" | "erro" | null;
  /** `so_excluir`: a conta só pode observar e excluir com a lista. `null` = não sabemos. */
  uso: "so_excluir" | "completo" | null;
  /** O piso da faixa de reconhecidos que a plataforma informou, em %. */
  casadosAPartirDe: number | null;
  ultimoEnvio: string | null;
  erro: string | null;
};
export type PublicoNaTela = {
  id: string; pronta: string | null; nome: string; regra: Regra; uso: UsoDoPublico; ativa: boolean;
  /** Quem cumpre a regra, e quem pode sair. `null` = ainda não contada. */
  achadas: number | null; liberadas: number | null; contadaEm: string | null;
  google: EnvioNaTela | null;
};
export type PublicosDaLoja = {
  publicos: PublicoNaTela[];
  /** A loja declarou que pode usar a lista, e aceitou os termos do Google (`PATCH /api/jornada/ajustes`, `aviso`). */
  listaDeclaradaEm: string | null; termosDoGoogleEm: string | null;
  podeMudar: boolean;
};

/** O código guardado em `last_error` → a frase para a loja. Código que não está aqui sai com a frase geral. */
const FRASES: Record<string, string> = {
  sem_termos: "Falta aceitar os termos do Google para listas de clientes.",
  "google sem conexao": "O Google Ads não está conectado.",
  "google sem conta": "Falta escolher a conta do Google Ads.",
  "google sem resposta": "O Google não respondeu. Tentamos de novo na próxima hora.",
  "google limite": "O Google pediu para esperar. Tentamos de novo na próxima hora.",
  "google sem token": "Não deu para entrar no Google agora. Tentamos de novo na próxima hora.",
  "google TERMS_AND_CONDITIONS_NOT_SIGNED": "A conta do Google Ads ainda não aceitou os termos de listas de clientes.",
  "google PERMISSION_DENIED": "O Google não deixou mexer nas listas desta conta.",
};
const frase = (codigo: string | null): string | null => (codigo === null ? null : (FRASES[codigo] ?? "O Google recusou a lista. Tentamos de novo em algumas horas."));

export function publicoNaTela(p: Publico): PublicoNaTela {
  const e = p.envios.find((x) => x.plataforma === "google");
  return {
    id: p.id, pronta: p.pronta, nome: p.nome, regra: p.regra, uso: p.uso, ativa: p.ativa, achadas: p.achadas, liberadas: p.liberadas, contadaEm: p.contadaEm,
    google: e ? { ligado: e.ligado, situacao: e.situacao, uso: e.uso, casadosAPartirDe: e.casados, ultimoEnvio: e.ultimoEnvio, erro: frase(e.erro) } : null,
  };
}
