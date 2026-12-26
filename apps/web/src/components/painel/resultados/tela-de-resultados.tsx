// React no escopo: o tsx do teste usa o runtime clássico de JSX.
import React, { type ReactNode } from "react";

import { ResultadosVitrine, type PropsDaVitrine } from "@/components/painel/resultados/vitrine/resultados-vitrine";
import type { EstadoDaTela } from "@/lib/jornada/estado-da-tela";

/**
 * Qual Resultados desenhar. Jornada desligada: a Vitrine de sempre, sem nada a mais. Ligada: o funil em cima e os
 * blocos da Vitrine embaixo. Enquanto não se sabe: o esqueleto que a Vitrine já mostra.
 */
export function TelaDeResultados({
  jornada,
  vitrine,
  funil,
}: {
  jornada: EstadoDaTela | null;
  vitrine: PropsDaVitrine;
  funil: (temVisita: boolean, visaoGeral: ReactNode) => ReactNode;
}) {
  if (jornada === null) {
    return (
      <ResultadosVitrine
        {...vitrine}
        links={{ ...vitrine.links, carga: "carregando" }}
        grupos={{ ...vitrine.grupos, carga: "carregando" }}
        leads={{ ...vitrine.leads, carga: "carregando" }}
        pedidos={{ ...vitrine.pedidos, carga: "carregando" }}
        vendas={{ ...vitrine.vendas, carga: "carregando" }}
        campanhas={{ ...vitrine.campanhas, carga: "carregando" }}
      />
    );
  }
  if (!jornada.enabled) return <ResultadosVitrine {...vitrine} />;
  return funil(
    jornada.temVisita,
    <section aria-labelledby="visao-geral" className="space-y-4">
      <h2 id="visao-geral" className="font-brand text-20 font-bold text-volt-950">Visão geral</h2>
      <ResultadosVitrine {...vitrine} somenteBlocos />
    </section>,
  );
}
