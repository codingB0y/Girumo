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

/** O que o primeiro script da página tem de fazer (`doTeste`, em `render.ts`). */
export type ConferenciaDoCookie = {
  /** `nome=valor` que o navegador tem de ter guardado. */
  cookie: string;
  /**
   * Só com chave sorteada agora: o cookie pode ter vencido com a chave antiga ainda no `localStorage` (Safari). `aviso`
   * é a resposta ao aviso que esta mesma resposta apagou, para voltar junto com a chave.
   */
  restaurar?: { nome: string; local: string; atributos: string; aviso?: string };
};

export type SorteioDaPagina = {
  /** O campo trocado; null = a publicada. */
  texto: { campo: string; valor: string } | null;
  /** Os `Set-Cookie`. */
  cookies: string[];
  confere?: ConferenciaDoCookie;
  /** O `?gv=` da URL não valeu aqui: sai dela antes de a etiqueta ler, para as duas pontas usarem a mesma chave. */
  tirarGv?: boolean;
  /** Viu a publicada sem ter como ser a mesma pessoa na conta: fica fora dela. */
  semMedidor?: boolean;
};

const FORA: SorteioDaPagina = { texto: null, cookies: [], semMedidor: true };
/** A resposta ao aviso como a etiqueta a guarda (`medidor/chave.ts`). */
const RESPOSTA_RE = /^1\.\d{1,9}(\.[0-9a-z]{1,8})?$/;

/** `null` = robô ou `HEAD`: a página sai como sempre. */
export async function sortearNaPagina(
  req: Request, tenantId: string, teste: TesteNoAr, hostsDaLoja: (tenantId: string) => Promise<string[]>,
): Promise<SorteioDaPagina | null> {
  if (req.method !== "GET" || isBotUserAgent(req.headers.get("user-agent"))) return null;
  const busca = new URL(req.url).searchParams;
  // O navegador negou o cookie e voltou (`doTeste`).
  if (busca.get("gsem") === "1") return FORA;

  const host = hostnameFromHostHeader(req.headers.get("host"));
  const loja = marcaDaLoja(tenantId);
  const naGirumo = isFirstPartyHost(host);
  const sufixo = naGirumo ? sufixoDaLoja(host, true, loja) : "";
  const nome = `_gj${sufixo}`;
  const cookies = req.headers.get("cookie") ?? "";
  const guardada = lerCookie(cookies, nome);
  const veio = busca.get("gv");
  const gv = lerGv(veio ?? "", loja, new Date());
  const valida = guardada && CHAVE_RE.test(guardada) ? guardada : null;
  const chave = gv?.visitante ?? valida ?? novaChave(randomBytes);
  const tirarGv = veio !== null && !gv;

  const opcao = opcaoDoSorteio(chave, teste.id, teste.options.length);
  const texto = opcao ? { campo: teste.field, valor: teste.options[opcao] } : null;
  if (guardada === chave) return { texto, cookies: [], tirarGv };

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
  const atributos = `; path=/; max-age=${CHAVE_S}; samesite=lax; secure${dominio ? `; domain=${dominio}` : ""}`;
  const postos = [`${nome}=${chave}${atributos}`];
  // O "pode" guardado era de outro visitante (a etiqueta só o apagaria se a chave ainda fosse a antiga).
  const resposta = lerCookie(cookies, `_gjc${sufixo}`);
  if (resposta?.startsWith("1")) postos.push(`_gjc${sufixo}=0${atributos}`);
  const restaurar = gv || valida
    ? undefined
    : {
        nome, local: `girumo_g${sufixo}`, atributos,
        aviso: resposta && RESPOSTA_RE.test(resposta) ? `_gjc${sufixo}=${resposta}` : undefined,
      };
  return { texto, cookies: postos, confere: { cookie: `${nome}=${chave}`, restaurar }, tirarGv };
}
