"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { monthBR } from "@/lib/date-br";
import type { Carga } from "@/lib/painel/types";
import { ehVendasPorGrupo, type VendasPorGrupo } from "@/lib/resultados/vendas-por-grupo";

import type { PropsDosGrupos } from "./quanto-cada-grupo-vendeu";

/** As vendas por grupo do mês escolhido. Trocar de mês depressa cruza respostas: só a do último pedido escreve na tela. */
export function useVendasPorGrupo(): PropsDosGrupos {
  const [agora] = useState(() => monthBR());
  const [mes, setMes] = useState(agora);
  const [dados, setDados] = useState<VendasPorGrupo | null>(null);
  const [carga, setCarga] = useState<Carga>("carregando");
  const ultima = useRef(0);

  const carregar = useCallback(async () => {
    const esta = ++ultima.current;
    setCarga("carregando");
    let corpo: unknown = null;
    try {
      const r = await fetch(`/api/resultados/por-grupo?mes=${mes}`, { cache: "no-store" });
      if (r.ok) corpo = await r.json();
    } catch {
      corpo = null;
    }
    if (esta !== ultima.current) return;
    if (!ehVendasPorGrupo(corpo)) return setCarga("erro");
    setDados(corpo);
    setCarga("ok");
  }, [mes]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  return { dados, carga, mes, agora, aoEscolherMes: setMes, aoTentarDeNovo: () => void carregar() };
}
