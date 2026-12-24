/**
 * O sorteio na página pública: de quem é o navegador, que texto ele vê e o que a resposta leva. A chave é a mesma que a
 * etiqueta usa (`jornada/medidor/{chave,visita}.ts`): o `?gv=`, o cookie ou uma nova, posta aqui, que a etiqueta adota.
 */
import "server-only";

import { randomBytes } from "node:crypto";

import { hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import { CHAVE_RE, lerGv, novaChave } from "@/lib/jornada/codigo";
import { dominioDoCookie, lerCookie, sufixoDaLoja } from "@/lib/jornada/medidor/chave";
import { isBotUserAgent } from "@/lib/pages/analytics";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";
import type { TesteNoAr } from "@/lib/stores/site-testes";

import { opcaoDoSorteio } from "./sorteio";

/** 400 dias, como a etiqueta (`medidor/chave.ts`). */
const CHAVE_S = 34_560_000;

export type SorteioDaPagina = {
  /** O campo trocado; null = a publicada. */
  texto: { campo: string; valor: string } | null;
  /** O `Set-Cookie` da chave. */
  cookie?: string;
  /** `nome=valor` que o navegador tem de ter guardado (ver `doTeste` em `render.ts`). */
  confere?: string;
  /** Viu a publicada sem ter como ser a mesma pessoa na conta: fica fora dela. */
  semMedidor?: boolean;
};

const PUBLICADA: SorteioDaPagina = { texto: null };
const FORA: SorteioDaPagina = { texto: null, semMedidor: true };

/** `null` = robô ou `HEAD`: a página sai como sempre. */
export async function sortearNaPagina(
  req: Request, tenantId: string, teste: TesteNoAr, hostsDaLoja: (tenantId: string) => Promise<string[]>,
): Promise<SorteioDaPagina | null> {
  if (req.method !== "GET" || isBotUserAgent(req.headers.get("user-agent"))) return null;
  const busca = new URL(req.url).searchParams;
  // O navegador negou o cookie e voltou (`doTeste`).
  if (busca.get("gsem") === "1") return FORA;
  if (/prefetch/i.test(`${req.headers.get("sec-purpose") ?? ""} ${req.headers.get("purpose") ?? ""}`)) return FORA;

  const host = hostnameFromHostHeader(req.headers.get("host"));
  const loja = marcaDaLoja(tenantId);
  const naGirumo = isFirstPartyHost(host);
  const nome = `_gj${naGirumo ? sufixoDaLoja(host, true, loja) : ""}`;
  const guardada = lerCookie(req.headers.get("cookie") ?? "", nome);
  const gv = lerGv(busca.get("gv") ?? "", loja, new Date());
  const chave = gv?.visitante ?? (guardada && CHAVE_RE.test(guardada) ? guardada : novaChave(randomBytes));

  const opcao = opcaoDoSorteio(chave, teste.id, teste.options.length);
  const texto = opcao ? { campo: teste.field, valor: teste.options[opcao] } : null;
  if (guardada === chave) return { texto };

  let dominio: string | null = null;
  if (!naGirumo) {
    try {
      dominio = dominioDoCookie(host, await hostsDaLoja(tenantId));
    } catch {
      // Sem saber onde o cookie vale, a etiqueta criaria outra chave: a publicada, e fora da conta.
      console.error("[site] endereços da loja não lidos para o teste");
      return FORA;
    }
  }
  // Sem `HttpOnly`: a etiqueta lê e adota.
  const cookie = `${nome}=${chave}; path=/; max-age=${CHAVE_S}; samesite=lax; secure${dominio ? `; domain=${dominio}` : ""}`;
  return { ...PUBLICADA, texto, cookie, confere: `${nome}=${chave}` };
}
