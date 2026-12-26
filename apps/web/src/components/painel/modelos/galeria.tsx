"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { ForaDoPlano, PedirOTamanho } from "@/components/painel/fora-do-plano";
import { montarContexto } from "@/lib/modelos/contexto";
import type { ModeloDaGaleria } from "@/lib/modelos/painel-api";
import { modeloPronto } from "@/lib/modelos/registro";
import { renderPagina } from "@/lib/modelos/render";
import type { Marca, Modelo } from "@/lib/modelos/tipos";
import { cn } from "@/lib/utils";

import { SECUNDARIO } from "./formulario";
import { grupoDosFunis, nomeDoFunil } from "./prontas";

const LARGURA = 390;
const ALTURA = 600;
const ESCALA = 0.5;

/** O conteúdo de exemplo do modelo com os dados da loja. */
function htmlDoExemplo(modelo: Modelo, marca: Marca): string {
  const contexto = montarContexto({
    modelo,
    modo: "previa",
    conteudo: modelo.exemplo,
    marca,
    lugar: { uso: "girumo", loja: "loja" },
    escondidas: [],
  });
  const busca = { titulo: modelo.nome, descricao: "", imagem: null, indexar: false, canonica: null };
  return renderPagina({ modelo, contexto, busca, medidor: null, rastreio: { pixel: null, ga4: null } }, { modo: "previa", nonce: null });
}

/** Figura parada do começo da página: `sandbox=""` (nada roda, nada se clica) e só o topo aparece. */
function Miniatura({ modelo, marca }: { modelo: Modelo; marca: Marca }) {
  const html = useMemo(() => htmlDoExemplo(modelo, marca), [modelo, marca]);
  return (
    <div aria-hidden="true" className="relative overflow-hidden rounded-lg bg-canvas-100" style={{ height: ALTURA * ESCALA }}>
      <iframe
        title={`Exemplo do modelo ${modelo.nome}`}
        srcDoc={html}
        sandbox=""
        tabIndex={-1}
        loading="lazy"
        scrolling="no"
        className="pointer-events-none absolute left-1/2 top-0 block origin-top border-0"
        style={{ width: LARGURA, height: ALTURA, transform: `translateX(-50%) scale(${ESCALA})` }}
      />
    </div>
  );
}

type Props = {
  modelos: readonly ModeloDaGaleria[];
  marca: Marca;
  criando: string | null;
  erro: string | null;
  aoUsar: (modelo: string) => void;
  /** Dono e administração: quem vê o link para pedir o tamanho maior. */
  podePedir?: boolean;
};

/** A seção "Modelos" da tela Páginas. */
export function GaleriaDeModelos({ modelos, marca, criando, erro, aoUsar, podePedir = false }: Props) {
  const [filtro, setFiltro] = useState<string | null>(null);
  const funis = grupoDosFunis(modelos);
  const mostrados = filtro ? modelos.filter((m) => m.funil === filtro) : modelos;

  return (
    <section aria-labelledby="paginas-modelos" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* "Nova página" leva até aqui (`#paginas-modelos`) e o foco vem junto. */}
        <h2 id="paginas-modelos" tabIndex={-1} className="scroll-mt-20 font-brand text-20 font-bold text-volt-950">Modelos</h2>
        <Link href="/painel/pages/site/dados" className={SECUNDARIO}>Dados da loja</Link>
      </div>
      <p className="text-13 text-slate-600">O desenho já vem pronto. Você troca os textos e as opções.</p>
      {funis.length > 1 && (
        <div role="group" aria-label="Filtrar os modelos por funil" className="flex flex-wrap gap-2">
          {[null, ...funis].map((funil) => (
            <button
              key={funil ?? ""}
              type="button"
              aria-pressed={filtro === funil}
              onClick={() => setFiltro(funil)}
              className={cn(SECUNDARIO, "aria-pressed:border-volt-950 aria-pressed:bg-volt-950 aria-pressed:text-paper-0")}
            >
              {funil ? nomeDoFunil(funil) : "Todos"}
            </button>
          ))}
        </div>
      )}
      {erro && <p role="alert" className="pn-aviso rounded-[var(--radius-control)] px-4 py-3">{erro}</p>}
      {modelos.some((m) => m.foraDoPlano) && <ForaDoPlano recurso="full_site" podePedir={podePedir} />}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {mostrados.map((m) => {
          const modelo = modeloPronto(m.id)?.modelo;
          return (
            <li key={m.id} className="pn-card flex flex-col gap-2 rounded-xl p-3">
              {modelo && <Miniatura modelo={modelo} marca={marca} />}
              <h3 className="font-brand text-15 font-bold text-volt-950">{m.nome}</h3>
              <p className="text-13 text-slate-600">{m.descricao}</p>
              <p className="text-13 text-slate-600">Conta no funil {nomeDoFunil(m.funil)}</p>
              {m.foraDoPlano ? (
                <div className="mt-auto grid gap-2">
                  <p className="text-13 font-semibold text-volt-950">{`Vem no ${m.foraDoPlano.toUpperCase()}`}</p>
                  {podePedir && <PedirOTamanho recurso="full_site" className="border border-line-200 bg-paper-0 text-volt-950 hover:border-slate-600 hover:bg-paper-0" />}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={criando !== null}
                  onClick={() => aoUsar(m.id)}
                  aria-label={criando === m.id ? undefined : `Usar este modelo: ${m.nome}`}
                  className={cn(SECUNDARIO, "mt-auto")}
                >
                  {criando === m.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {criando === m.id ? "Criando…" : "Usar este modelo"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <Link href="/painel/pages/nova" className="inline-flex min-h-11 items-center text-15 font-semibold text-cobalt-700 underline underline-offset-2">
        Só quer uma página simples de captação? Criar uma
      </Link>
    </section>
  );
}
