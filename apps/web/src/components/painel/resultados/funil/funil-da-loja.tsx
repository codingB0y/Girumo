"use client";

import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

import type { RespostaDosCortes } from "@/lib/jornada/relatorio";
import {
  consultaDoRelatorio, consultaDosCortes, ehRespostaDoRelatorio, ehRespostaDosCortes, enderecoDaPlanilha,
  enderecoComMudanca, lerFiltros, mensagemDoErro, type FiltrosDoFunil,
} from "@/lib/jornada/tela-funil";
import type { Carga } from "@/lib/painel/types";

import { AbaFunil, type RelatorioCarregado } from "./aba";

/**
 * Uma consulta à Jornada por vez: só a resposta do último pedido escreve na tela, e a anterior continua desenhada
 * enquanto a nova não chega.
 */
export function useConsulta<T>(url: string | null, valido: (v: unknown) => v is T) {
  const [dados, setDados] = useState<{ url: string; corpo: T } | null>(null);
  const [carga, setCarga] = useState<Carga>("carregando");
  const [erro, setErro] = useState<string | null>(null);
  const ultima = useRef(0);
  const carregar = useCallback(() => {
    if (url === null) return;
    const esta = ++ultima.current;
    const falhar = (mensagem: string | null) => {
      if (esta !== ultima.current) return;
      setErro(mensagem);
      setCarga("erro");
    };
    setCarga("carregando");
    // Não é o `buscar` das outras telas: ele descarta o corpo do erro, e o da Jornada diz o que fazer.
    void fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const corpo: unknown = await r.json().catch(() => null);
        if (!r.ok || !valido(corpo)) return falhar(mensagemDoErro(r.status, corpo));
        if (esta !== ultima.current) return;
        setDados({ url, corpo });
        setCarga("ok");
      })
      .catch(() => falhar(null));
  }, [url, valido]);
  useEffect(() => {
    carregar();
  }, [carregar]);
  return { dados, carga, erro, carregar };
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
      erro={relatorio.erro}
      erroDosCortes={cortes.erro}
      cargaDosCortes={cortes.carga}
      cortes={cortes.dados?.corpo ?? null}
      aoTentarCortes={cortes.carregar}
      planilha={enderecoDaPlanilha(filtros, agora)}
    >
      {children}
    </AbaFunil>
  );
}
