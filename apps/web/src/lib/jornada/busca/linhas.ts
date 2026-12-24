import { caminhoLimpo } from "@/lib/jornada/caminho";
import { temContato } from "@/lib/jornada/sem-contato";

import type { LinhaDoGoogle } from "./api";

/**
 * O que o Search Console devolveu num dia, no formato que `journey_search_save` grava. Puro. A consulta `""` é a parte da
 * página que o Google escondeu (ou que não se guarda por ter dado de pessoa).
 */

const MAX_BYTES_DA_CONSULTA = 800;
const MAX_POSICAO = 9999.99;

export type LinhaDaBusca = { pagina: string; consulta: string; impressoes: number; cliques: number; posicao: number | null };

const semWww = (host: string) => host.replace(/^www\./, "");

/** A mesma página em `journey_visits` é `landing_host` + `landing_path`. */
export function chaveDaPagina(host: string, caminho: string): string {
  return semWww(host) + caminho;
}

/** A chave da URL, ou `null` se ela não é do endereço da loja nem de um subdomínio dele. */
function chaveDaUrl(url: string, host: string): string | null {
  const limpo = caminhoLimpo(url);
  if (!limpo) return null;
  const h = semWww(limpo.host);
  return h === host || h.endsWith(`.${host}`) ? chaveDaPagina(h, limpo.caminho) : null;
}

type Soma = { pagina: string; consulta: string; impressoes: number; cliques: number; peso: number };

function somar(somas: Map<string, Soma>, pagina: string, consulta: string, l: LinhaDoGoogle): void {
  const chave = JSON.stringify([pagina, consulta]);
  const s = somas.get(chave) ?? { pagina, consulta, impressoes: 0, cliques: 0, peso: 0 };
  s.impressoes += Math.round(l.impressions);
  s.cliques += Math.round(l.clicks);
  s.peso += l.position * Math.round(l.impressions);
  somas.set(chave, s);
}

/** `paginas` vem das dimensões `["page"]`; `consultas`, de `["page", "query"]`. */
export function montarDia(paginas: readonly LinhaDoGoogle[], consultas: readonly LinhaDoGoogle[], host: string): LinhaDaBusca[] {
  const totais = new Map<string, Soma>();
  for (const l of paginas) {
    const pagina = chaveDaUrl(l.keys[0], host);
    if (pagina) somar(totais, pagina, "", l);
  }
  const somas = new Map<string, Soma>();
  for (const l of consultas) {
    const [url, consulta] = l.keys;
    const pagina = chaveDaUrl(url, host);
    if (!pagina || !consulta || temContato(consulta) || Buffer.byteLength(consulta) > MAX_BYTES_DA_CONSULTA) continue;
    somar(somas, pagina, consulta, l);
  }
  const guardadas = new Map<string, { impressoes: number; cliques: number }>();
  const linhas: LinhaDaBusca[] = [...somas.values()].map(({ peso, ...s }) => {
    const g = guardadas.get(s.pagina) ?? { impressoes: 0, cliques: 0 };
    guardadas.set(s.pagina, { impressoes: g.impressoes + s.impressoes, cliques: g.cliques + s.cliques });
    const posicao = s.impressoes > 0 ? Math.min(Math.round((peso / s.impressoes) * 100) / 100, MAX_POSICAO) : null;
    return { ...s, posicao };
  });
  for (const t of totais.values()) {
    const g = guardadas.get(t.pagina);
    const impressoes = Math.max(t.impressoes - (g?.impressoes ?? 0), 0);
    const cliques = Math.max(t.cliques - (g?.cliques ?? 0), 0);
    if (impressoes > 0 || cliques > 0) linhas.push({ pagina: t.pagina, consulta: "", impressoes, cliques, posicao: null });
  }
  return linhas;
}
