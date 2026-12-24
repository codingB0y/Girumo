import type { DadosDaPagina } from "@/lib/bio/cache";
import type { JornadaDaPagina } from "@/lib/bio/render/script";
import type { LinkVisivel } from "@/lib/bio/render/modelo";
import { linksVisiveis } from "@/lib/bio/render/partes";
import { montarGv } from "@/lib/jornada/codigo";
import { lerLink, semGv } from "@/lib/jornada/medidor/links";
import type { EventoDoServidor, PedidoDeVisita, VisitaDoServidor } from "@/lib/jornada/servidor";

/** A visita da Jornada na página do link da bio (o índice da Jornada, "Superfícies da Girumo (J5)"). */

/** `caminho`: o da página, `/bio/<slug>` no host da Girumo e `/` no domínio da loja. */
export function pedidoDaBio(tenantId: string, caminho: string): PedidoDeVisita {
  return { tenantId, superficie: "bio", funil: "bio", caminho };
}

/** O que o script da página precisa: os links que mudam com a visita, e se o endereço trouxe `gv`. */
export function trechoDaVisita(dados: DadosDaPagina, visita: VisitaDoServidor | null, agora: Date, urlDaReq: string): JornadaDaPagina {
  const links: Record<string, string> = {};
  if (visita) {
    const contexto = {
      pagina: dados.origem,
      ...visita.enderecos,
      visitante: visita.visitante,
      gv: montarGv(visita.visitante, visita.visita, visita.loja, agora),
    };
    for (const { link, href } of linksVisiveis(dados)) {
      const novo = lerLink(href, contexto)?.href;
      if (novo) links[link.id] = novo;
    }
  }
  // Mesmo sem visita (loja que não respondeu no prazo): o Pixel manda o endereço, e o `gv` leva a chave do visitante.
  return { links, tirarGv: semGv(urlDaReq) !== null };
}

/** O `clique` com o título do botão, e junto o que o link é: WhatsApp, pagamento ou grupo. */
export function eventosDoToque({ link, href }: LinkVisivel, origem: string, { enderecos }: VisitaDoServidor): EventoDoServidor[] {
  const tipo = lerLink(href, { pagina: origem, ...enderecos, visitante: "", gv: "" })?.tipo ?? "clique";
  const clique = { tipo: "clique" as const, rotulo: link.titulo };
  return tipo === "clique" ? [clique] : [clique, { ...clique, tipo }];
}
