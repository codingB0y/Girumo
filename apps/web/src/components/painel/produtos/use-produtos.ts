"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Vitrine } from "@/lib/modelos/tipos";
import {
  agruparProdutos, fraseDaAtualizacao, moverProduto, type FraseDaAtualizacao, type LinhaDoProduto, type Produto, type Variacao,
} from "@/lib/produtos/tela";
import type { PaginaQueUsa } from "@/lib/produtos/uso";
import { authenticatedFetch } from "@/lib/supabase/client";

const PRAZO_MS = 30_000;
/** Gravações ao mesmo tempo: um produto com muitos tamanhos não espera um de cada vez. */
const DE_UMA_VEZ = 4;

export type Atualizacao = { atualizadoEm: string | null; emAndamento: boolean; pulados: number; erro: string | null };
export type CargaDosProdutos = "carregando" | "ok" | "erro" | "nao_liberada";
export type SituacaoDaOrdem = { salvando: boolean; falhas: number };

type Resposta = { conectada: boolean; atualizacao: Atualizacao; produtos: Variacao[]; paginas?: PaginaQueUsa[] };

async function gravarNoServidor(sku: string, vitrine: Vitrine): Promise<boolean> {
  try {
    const r = await authenticatedFetch(`/api/site/produtos/${encodeURIComponent(sku)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(vitrine),
      signal: AbortSignal.timeout(PRAZO_MS),
    });
    return r.ok;
  } catch {
    return false;
  }
}

async function emLotes<T>(itens: readonly T[], faz: (item: T) => Promise<void>): Promise<void> {
  let proximo = 0;
  await Promise.all(
    Array.from({ length: Math.min(DE_UMA_VEZ, itens.length) }, async () => {
      while (proximo < itens.length) await faz(itens[proximo++]);
    }),
  );
}

/**
 * A lista, o "buscar agora" e o salvar da tela Produtos. Texto e ordem gravam a vitrine inteira de cada SKU, então os
 * dois passam pela mesma fila: um nunca apaga o que o outro acabou de gravar.
 */
export function useProdutos() {
  const [carga, setCarga] = useState<CargaDosProdutos>("carregando");
  const [dados, setDados] = useState<Resposta | null>(null);
  const [frase, setFrase] = useState<FraseDaAtualizacao | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [ordem, setOrdem] = useState<SituacaoDaOrdem>({ salvando: false, falhas: 0 });
  /** O que o servidor tem, por SKU. */
  const gravadas = useRef(new Map<string, Vitrine>());
  /** A ordem pedida na tela que talvez ainda não tenha chegado lá. */
  const ordens = useRef(new Map<string, number>());
  const fila = useRef<Promise<unknown>>(Promise.resolve());

  const enfileirar = useCallback(<T,>(faz: () => Promise<T>): Promise<T> => {
    const proxima = fila.current.then(faz);
    fila.current = proxima.catch(() => undefined);
    return proxima;
  }, []);

  /** A vitrine gravada entra na tela, com a ordem que estiver pedida por cima. */
  const redesenhar = useCallback(() => {
    setDados((d) =>
      d && {
        ...d,
        produtos: d.produtos.map((p) => {
          const vitrine = gravadas.current.get(p.sku) ?? p.vitrine;
          const pedida = ordens.current.get(p.sku);
          return { ...p, vitrine: pedida === undefined ? vitrine : { ...vitrine, ordem: pedida } };
        }),
      },
    );
  }, []);

  const ler = useCallback(async () => {
    try {
      const r = await authenticatedFetch("/api/site/produtos", { cache: "no-store", signal: AbortSignal.timeout(PRAZO_MS) });
      if (r.status === 403) return setCarga("nao_liberada");
      const corpo = (await r.json()) as Resposta;
      if (!r.ok || !Array.isArray(corpo.produtos)) return setCarga((c) => (c === "ok" ? c : "erro"));
      gravadas.current = new Map(corpo.produtos.map((p) => [p.sku, p.vitrine]));
      setDados(corpo);
      redesenhar();
      setCarga("ok");
    } catch {
      setCarga((c) => (c === "ok" ? c : "erro"));
    }
  }, [redesenhar]);

  useEffect(() => {
    void ler();
  }, [ler]);

  const recarregar = useCallback(() => {
    setCarga("carregando");
    void ler();
  }, [ler]);

  const buscarNaYampi = useCallback(async () => {
    setBuscando(true);
    setFrase(null);
    let status: number | null = null;
    let corpo: unknown = null;
    try {
      // A leitura da Yampi para de pedir página em 120 s.
      const r = await authenticatedFetch("/api/site/produtos/atualizar", { method: "POST", signal: AbortSignal.timeout(180_000) });
      status = r.status;
      corpo = await r.json().catch(() => null);
    } catch {
      status = null;
    }
    if (status === 200) await enfileirar(ler);
    setFrase(fraseDaAtualizacao(status, corpo));
    setBuscando(false);
  }, [enfileirar, ler]);

  /** Grava os textos em todas as variações. Devolve os SKUs que falharam. */
  const salvarTextos = useCallback(
    (skus: readonly string[], textos: Vitrine): Promise<string[]> =>
      enfileirar(async () => {
        const falharam: string[] = [];
        await emLotes(skus, async (sku) => {
          const vitrine = { ...textos, ordem: ordens.current.get(sku) ?? gravadas.current.get(sku)?.ordem ?? null };
          if (await gravarNoServidor(sku, vitrine)) gravadas.current.set(sku, vitrine);
          else falharam.push(sku);
        });
        redesenhar();
        return falharam;
      }),
    [enfileirar, redesenhar],
  );

  const gravarOrdem = useCallback(() => {
    setOrdem({ salvando: true, falhas: 0 });
    void enfileirar(async () => {
      const faltam = [...ordens.current].filter(([sku, v]) => gravadas.current.has(sku) && gravadas.current.get(sku)!.ordem !== v);
      let falhas = 0;
      await emLotes(faltam, async ([sku, v]) => {
        const vitrine = { ...gravadas.current.get(sku)!, ordem: v };
        if (await gravarNoServidor(sku, vitrine)) gravadas.current.set(sku, vitrine);
        else falhas++;
      });
      redesenhar();
      setOrdem({ salvando: false, falhas });
    });
  }, [enfileirar, redesenhar]);

  const produtos = useMemo(() => agruparProdutos(dados?.produtos ?? []), [dados]);

  /** Move o produto da posição `de` para `para` na lista inteira. */
  const mover = useCallback(
    (lista: readonly Produto[], de: number, para: number) => {
      const mudancas = moverProduto(lista, de, para);
      if (!mudancas.size) return;
      for (const p of lista) {
        const nova = mudancas.get(p.id);
        if (nova !== undefined) for (const v of p.variacoes) ordens.current.set(v.sku, nova);
      }
      redesenhar();
      gravarOrdem();
    },
    [gravarOrdem, redesenhar],
  );

  return {
    carga, recarregar, produtos, conectada: dados?.conectada ?? false, atualizacao: dados?.atualizacao ?? null,
    paginas: dados?.paginas ?? [], frase, buscando, buscarNaYampi, salvarTextos, ordem, mover, gravarOrdem,
  };
}

/** Visto e vendido por produto, dos últimos 30 dias. Só pergunta com a Jornada ligada. `null` = sem resposta ainda. */
export function useNumerosDaJornada(ligada: boolean): { linhas: LinhaDoProduto[] | null; falhou: boolean } {
  const [lido, setLido] = useState<{ linhas: LinhaDoProduto[] | null; falhou: boolean }>({ linhas: null, falhou: false });
  useEffect(() => {
    if (!ligada) return;
    let vale = true;
    authenticatedFetch("/api/jornada/cortes?por=produto", { cache: "no-store", signal: AbortSignal.timeout(PRAZO_MS) })
      .then(async (r) => {
        const corpo = (await r.json()) as { linhas?: LinhaDoProduto[] };
        if (!r.ok || !Array.isArray(corpo.linhas)) throw new Error("corte");
        if (vale) setLido({ linhas: corpo.linhas, falhou: false });
      })
      .catch(() => {
        if (vale) setLido({ linhas: null, falhou: true });
      });
    return () => {
      vale = false;
    };
  }, [ligada]);
  return lido;
}
