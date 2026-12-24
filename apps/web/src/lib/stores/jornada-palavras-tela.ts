import "server-only";

import type { PalavrasDoBanco, RespostaDasPalavras } from "@/lib/jornada/palavras";
import { lerPalavras, MAX_DE_LINHAS, montarPalavras } from "@/lib/jornada/palavras";
import type { PedidoDoRelatorio } from "@/lib/jornada/relatorio";
import { somarDias } from "@/lib/resultados/periodo-anuncios";

import { conexaoDaLoja } from "./googleads-conexoes";
import { lerBusca } from "./jornada-busca";
import { motivosSemPalavra } from "./jornada-palavras";
import { chamar } from "./jornada-relatorio";

/**
 * A tela Palavras. `journey_words` é só de `service_role` e recebe a loja por parâmetro: é o `tenantId` da sessão que isola
 * as lojas, aqui e nas outras três leituras.
 */
async function doBanco(tenantId: string, p: PedidoDoRelatorio): Promise<PalavrasDoBanco> {
  return lerPalavras(await chamar("journey_words", {
    p_tenant: tenantId, p_de: p.periodo.de, p_ate: p.periodo.ate, p_credito: p.credito, p_compras: p.compras,
    p_limite: MAX_DE_LINHAS,
  }));
}

/** A meia-noite do dia em São Paulo. */
const meiaNoite = (dia: string) => new Date(`${dia}T00:00:00-03:00`);

export async function palavrasDaLoja(
  tenantId: string,
  p: PedidoDoRelatorio,
  veGasto: boolean,
  agora: Date,
): Promise<RespostaDasPalavras> {
  const [banco, google, busca, semPalavra] = await Promise.all([
    doBanco(tenantId, p),
    conexaoDaLoja(tenantId),
    lerBusca(tenantId),
    motivosSemPalavra(tenantId, meiaNoite(p.periodo.de), meiaNoite(somarDias(p.periodo.ate, 1)), agora),
  ]);
  return montarPalavras(banco, {
    periodo: p.periodo,
    veGasto,
    googleLigado: !!google?.customerId,
    buscaLigada: busca !== null,
    semPalavra,
  });
}
