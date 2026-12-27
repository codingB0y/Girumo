/**
 * O endereço antigo que continua abrindo (`site_redirects.keep`, F16): em vez de levar ao de baixo (`/produto/<slug>`), ele o
 * abre no lugar, e é o de baixo que leva a ele. A regra inteira mora aqui, e a rota, os links, a sacola e o sitemap só
 * perguntam. Puro.
 */
import { caminhoValido } from "./caminho";
import type { MapaDoSite } from "./leitura";
import type { Modelo } from "./tipos";

export type EnderecosMantidos = {
  /** Mantido → o caminho de dentro, que ele abre no lugar (ou responde como ele responderia: 404, pausada). */
  abre: ReadonlyMap<string, string>;
  /** Caminho de dentro → o mantido, que é o endereço que a visita vê. Só com a página de cima no ar. */
  visto: ReadonlyMap<string, string>;
  /** Mantido que não abre nada no lugar e só leva: ao destino que é página por si, ou ao produto que mudou de slug. */
  leva: ReadonlyMap<string, string>;
  /** O fim de um redirecionamento para `para`: nunca dois saltos. */
  destino(para: string): string;
};

const NENHUM: ReadonlyMap<string, string> = new Map();
const SEM_MANTIDOS: EnderecosMantidos = { abre: NENHUM, visto: NENHUM, leva: NENHUM, destino: (para) => para };

const de = <T>(mapa: Readonly<Record<string, T>>, chave: string): T | null => (Object.hasOwn(mapa, chave) ? mapa[chave] : null);

type Morada = {
  onde: string;
  /** `filho` = a página de cima está no ar e atende filhos; `nada` = ninguém atende. */
  tipo: "pagina" | "filho" | "nada";
  /** Passou por um redirecionamento do próprio caminho, e não só pela mudança da página de cima. */
  saltou: boolean;
};

export function enderecosMantidos(
  mapa: MapaDoSite, modelo: (id: string) => { modelo: Pick<Modelo, "filhos"> } | null | undefined,
): EnderecosMantidos {
  // Página no próprio caminho, no ar ou pausada, vence o mantido.
  const mantidos = Object.entries(mapa.mantidos ?? {}).filter(([m, para]) => caminhoValido(m) && caminhoValido(para) && !Object.hasOwn(mapa.paginas, m));
  if (!mantidos.length) return SEM_MANTIDOS;
  const deUmMantido = new Set(mantidos.map(([m]) => m));

  /**
   * Onde `caminho` mora hoje, seguindo o que mudou de endereço: ele mesmo ou a página de cima. `mantido` = de quem se quer saber:
   * redirecionar para ele é o que ele já faz, e não o que muda o destino dele.
   */
  function morada(caminho: string, mantido: string | null = null): Morada {
    const vistos = new Set<string>();
    let onde = caminho;
    let saltou = false;
    // Repetiu: os redirecionamentos da loja dão a volta. Fica onde estava.
    while (!vistos.has(onde)) {
      vistos.add(onde);
      if (Object.hasOwn(mapa.paginas, onde)) return { onde, tipo: "pagina", saltou };
      const novo = de(mapa.redirecionamentos, onde);
      if (caminhoValido(novo) && novo !== mantido) {
        onde = novo;
        saltou = true;
        // Já é o endereço que a visita vê.
        if (deUmMantido.has(onde)) return { onde, tipo: "nada", saltou };
        continue;
      }
      const corte = onde.lastIndexOf("/");
      const deCima = onde.slice(0, corte);
      const situacao = corte > 0 ? de(mapa.paginas, deCima) : null;
      if (situacao) {
        const atende = situacao === "no_ar" && modelo(de(mapa.modelos, deCima) ?? "")?.modelo.filhos;
        return { onde, tipo: atende ? "filho" : "nada", saltou };
      }
      const paraOnde = corte > 0 ? de(mapa.redirecionamentos, deCima) : null;
      // A página inicial não atende filhos.
      if (!caminhoValido(paraOnde) || paraOnde === "/" || de(mapa.paginas, paraOnde) !== "no_ar") return { onde, tipo: "nada", saltou };
      onde = `${paraOnde}${onde.slice(corte)}`;
    }
    return { onde: caminho, tipo: "nada", saltou: false };
  }

  const abre = new Map<string, string>();
  const visto = new Map<string, string>();
  const leva = new Map<string, string>();
  // Dois mantidos podem chegar ao mesmo filho (um pelo caminho velho da página de cima): vale o que diz o de hoje.
  const lidos = mantidos.map(([m, para]) => ({ m, para, ...morada(para, m) }));
  for (const { m, para, onde, tipo, saltou } of [...lidos.filter((l) => l.onde === l.para), ...lidos.filter((l) => l.onde !== l.para)]) {
    // A página de cima mudou justamente para lá: ele já é o endereço de verdade.
    if (onde === m) continue;
    if (tipo === "pagina" || saltou) {
      leva.set(m, onde);
    } else if (tipo === "nada") {
      abre.set(m, onde);
    } else {
      const dono = visto.get(onde) ?? m;
      if (dono === m) abre.set(m, onde);
      else leva.set(m, onde);
      visto.set(onde, dono).set(para, dono);
    }
  }
  for (const [m, primeiro] of leva) {
    const vistos = new Set([m]);
    let fim = primeiro;
    while (leva.has(fim) && !vistos.has(fim)) {
      vistos.add(fim);
      fim = leva.get(fim) as string;
    }
    if (leva.has(fim)) {
      // Um leva ao outro e volta. O banco não vê a volta que passa pela página de cima: 404 no lugar do laço.
      leva.delete(m);
      abre.set(m, m);
    } else {
      leva.set(m, abre.has(fim) ? fim : (visto.get(fim) ?? fim));
    }
  }
  return {
    abre,
    visto,
    leva,
    destino(para) {
      const pronto = visto.get(para) ?? leva.get(para);
      if (pronto || abre.has(para)) return pronto ?? para;
      const { onde } = morada(para);
      return visto.get(onde) ?? leva.get(onde) ?? (abre.has(onde) ? onde : para);
    },
  };
}
