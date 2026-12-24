"use client";

import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

import type { RespostaDosCortes } from "@/lib/jornada/relatorio";
import {
  consultaDoRelatorio, consultaDosCortes, ehRespostaDoRelatorio, ehRespostaDosCortes, enderecoDaPlanilha,
  enderecoComMudanca, lerFiltros, type FiltrosDoFunil,
} from "@/lib/jornada/tela-funil";
import { buscar } from "@/lib/painel/carregar";
import type { Carga } from "@/lib/painel/types";

import { AbaFunil, type RelatorioCarregado } from "./aba";

/**
 * Uma consulta à Jornada por vez: só a resposta do último pedido escreve na tela, e a anterior continua desenhada
 * enquanto a nova não chega.
 */
function useConsulta<T>(url: string | null, valido: (v: unknown) => v is T) {
  const [dados, setDados] = useState<{ url: string; corpo: T } | null>(null);
  const [carga, setCarga] = useState<Carga>("carregando");
  const ultima = useRef(0);
  const carregar = useCallback(() => {
    if (url === null) return;
    const esta = ++ultima.current;
    void buscar(
      url,
      valido,
      (corpo) => {
        if (esta === ultima.current) setDados({ url, corpo });
      },
      (c) => {
        if (esta === ultima.current) setCarga(c);
      },
    );
  }, [url, valido]);
  useEffect(() => {
    carregar();
  }, [carregar]);
  return { dados, carga, carregar };
}

/** Período, crédito, funil e corte moram na URL: o "voltar" do navegador desfaz a escolha. */
export function FunilDaLoja({ temVisita, children }: { temVisita: boolean; children: ReactNode }) {
  const busca = useSearchParams();
  const filtros = lerFiltros(busca);
  const agora = new Date();

  const relatorio = useConsulta(
    temVisita ? `/api/jornada/relatorio?${consultaDoRelatorio(filtros, agora)}` : null,
    ehRespostaDoRelatorio,
  );
  const cortes = useConsulta<RespostaDosCortes>(
    temVisita ? `/api/jornada/cortes?${consultaDosCortes(filtros, agora)}` : null,
    ehRespostaDosCortes,
  );

  const { dados } = relatorio;
  const carregado: RelatorioCarregado | null = dados && {
    ...dados.corpo,
    funil: lerFiltros(new URL(dados.url, "http://painel").searchParams).funil,
  };

  return (
    <AbaFunil
      temVisita={temVisita}
      filtros={filtros}
      // `pushState` troca a URL na hora (o `useSearchParams` acompanha) e sem rolar a página.
      aoMudar={(muda: Partial<FiltrosDoFunil>) =>
        window.history.pushState(null, "", enderecoComMudanca(window.location.search, muda))
      }
      carga={relatorio.carga}
      dados={carregado}
      aoTentarDeNovo={relatorio.carregar}
      cargaDosCortes={cortes.carga}
      cortes={cortes.dados?.corpo ?? null}
      aoTentarCortes={cortes.carregar}
      planilha={enderecoDaPlanilha(filtros, agora)}
    >
      {children}
    </AbaFunil>
  );
}
