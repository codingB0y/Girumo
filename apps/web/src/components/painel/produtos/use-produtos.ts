"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Vitrine } from "@/lib/modelos/tipos";
import { criarGravacao, type Textos } from "@/lib/produtos/gravacao";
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
export type SituacaoDaOrdem = { salvando: boolean; feitos: number; total: number; falhas: number };
/** Enquanto a Yampi está sendo lida, a tela relê a lista de vez em quando. */
const RELER_MS = 30_000;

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
  const [ordem, setOrdem] = useState<SituacaoDaOrdem>({ salvando: false, feitos: 0, total: 0, falhas: 0 });
  const gravacao = useRef(criarGravacao());
  const fila = useRef<Promise<unknown>>(Promise.resolve());

  const enfileirar = useCallback(<T,>(faz: () => Promise<T>): Promise<T> => {
    const proxima = fila.current.then(faz);
    fila.current = proxima.catch(() => undefined);
    return proxima;
  }, []);

  /** A vitrine gravada entra na tela, com a ordem que estiver pedida por cima. */
  const redesenhar = useCallback(() => {
    setDados((d) => d && { ...d, produtos: d.produtos.map((p) => ({ ...p, vitrine: gravacao.current.vista(p.sku, p.vitrine) })) });
  }, []);

  /** `false` = não deu para ler, e a tela continua com o que tinha. */
  const ler = useCallback(async (): Promise<boolean> => {
    try {
      const r = await authenticatedFetch("/api/site/produtos", { cache: "no-store", signal: AbortSignal.timeout(PRAZO_MS) });
      if (r.status === 403) {
        setCarga("nao_liberada");
        return false;
      }
      const corpo = (await r.json()) as Resposta;
      if (!r.ok || !Array.isArray(corpo.produtos)) throw new Error("resposta");
      gravacao.current.carregar(corpo.produtos);
      setDados({ ...corpo, produtos: corpo.produtos.map((p) => ({ ...p, vitrine: gravacao.current.vista(p.sku, p.vitrine) })) });
      setCarga("ok");
      return true;
    } catch {
      setCarga((c) => (c === "ok" ? c : "erro"));
      return false;
    }
  }, []);

  useEffect(() => {
    void ler();
  }, [ler]);

  const emAndamento = dados?.atualizacao.emAndamento === true;
  useEffect(() => {
    if (!emAndamento) return;
    const relogio = setInterval(() => void enfileirar(ler), RELER_MS);
    return () => clearInterval(relogio);
  }, [emAndamento, enfileirar, ler]);

  const recarregar = useCallback(() => {
    setCarga("carregando");
    void ler();
  }, [ler]);

  const buscarNaYampi = useCallback(async () => {
    setBuscando(true);
    setFrase(null);
    let status: number | null = null;
    let corpo: unknown = null;
    let demorou = false;
    try {
      // A leitura da Yampi para de pedir página em 120 s.
      const r = await authenticatedFetch("/api/site/produtos/atualizar", { method: "POST", signal: AbortSignal.timeout(180_000) });
      status = r.status;
      corpo = await r.json().catch(() => null);
    } catch (e) {
      demorou = e instanceof Error && e.name === "TimeoutError";
    }
    const recarregou = status === 200 ? await enfileirar(ler) : true;
    setFrase(fraseDaAtualizacao(status, corpo, demorou, recarregou));
    setBuscando(false);
  }, [enfileirar, ler]);

  /** Grava os textos em todas as variações. Devolve os SKUs que falharam. */
  const salvarTextos = useCallback(
    (skus: readonly string[], textos: Textos): Promise<string[]> =>
      enfileirar(async () => {
        const falharam: string[] = [];
        await emLotes(skus, async (sku) => {
          const vitrine = gravacao.current.comTextos(sku, textos);
          if (await gravarNoServidor(sku, vitrine)) gravacao.current.confirmar(sku, vitrine);
          else falharam.push(sku);
        });
        redesenhar();
        return falharam;
      }),
    [enfileirar, redesenhar],
  );

  const gravarOrdem = useCallback(() => {
    setOrdem((o) => ({ ...o, salvando: true, falhas: 0 }));
    void enfileirar(async () => {
      const faltam = gravacao.current.ordensPendentes();
      let feitos = 0;
      let falhas = 0;
      setOrdem({ salvando: true, feitos, total: faltam.length, falhas });
      await emLotes(faltam, async ([sku, v]) => {
        const vitrine = gravacao.current.comOrdem(sku, v);
        if (await gravarNoServidor(sku, vitrine)) gravacao.current.confirmar(sku, vitrine);
        else falhas++;
        feitos++;
        setOrdem({ salvando: true, feitos, total: faltam.length, falhas });
      });
      redesenhar();
      setOrdem({ salvando: false, feitos, total: faltam.length, falhas });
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
        if (nova !== undefined) for (const v of p.variacoes) gravacao.current.pedirOrdem(v.sku, nova);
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
