"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Alternador } from "@/components/home-shared/alternador";
import { H2, MIOLO, TINTA, TOPO_CENTRO, TRILHO } from "@/components/home-vitrine/ui";
import { cn } from "@/lib/utils";

type Modo = "diferencas" | "tudo";
type Celula = string | boolean;

export interface Linha {
  recurso: string;
  valores: readonly [p: Celula, m: Celula, g: Celula];
}

interface Coluna {
  nome: string;
  preco: string;
}

/** A coluna do plano recomendado, pintada na tabela. */
const RECOMENDADA = 1;

const MODOS = [
  { valor: "diferencas", texto: "Só as diferenças" },
  { valor: "tudo", texto: "Todos os detalhes" },
] as const;

function Valor({ valor }: { valor: Celula }) {
  if (typeof valor === "string") return <>{valor}</>;
  return valor ? (
    <>
      <Check aria-hidden strokeWidth={2.4} className="inline-block size-[18px] align-middle text-[#0C7346]" />
      <span className="sr-only">Incluso</span>
    </>
  ) : (
    <>
      <span aria-hidden className="text-[#84929A]">
        –
      </span>
      <span className="sr-only">Não incluso</span>
    </>
  );
}

function CabecalhoTabela({ colunas }: { colunas: readonly Coluna[] }) {
  return (
    <thead>
      <tr>
        <th scope="col" className="w-[38%] border-b border-[#EDF1EA] lg:w-[34%]">
          <span className="sr-only">Recurso</span>
        </th>
        {colunas.map(({ nome, preco }, i) => (
          <th
            key={nome}
            scope="col"
            className={cn(
              "border-b border-[#EDF1EA] px-1.5 py-3.5 text-center font-brand text-[13.5px] font-bold lg:px-[22px] lg:py-5 lg:text-[17px]",
              i === RECOMENDADA && "bg-[#EEF3FF] text-cobalt-700",
            )}
          >
            {nome}
            <small className="mt-0.5 block font-body text-[11px] font-medium text-slate-600 lg:text-[13px]">
              {preco}
            </small>
          </th>
        ))}
      </tr>
    </thead>
  );
}

function CorpoTabela({ linhas, colunas }: { linhas: readonly Linha[]; colunas: readonly Coluna[] }) {
  return (
    <tbody>
      {linhas.map((linha, i) => {
        const borda = i === linhas.length - 1 ? "" : "border-b border-[#EDF1EA]";
        return (
          <tr key={linha.recurso} className={i % 2 === 0 ? "bg-[#FAFCF8]" : undefined}>
            <th scope="row" className={cn("py-2.5 pl-3 pr-1.5 text-left font-semibold text-[#2F434C] lg:px-[22px] lg:py-[15px]", borda)}>
              {linha.recurso}
            </th>
            {linha.valores.map((valor, coluna) => (
              <td
                key={colunas[coluna].nome}
                className={cn("px-1.5 py-2.5 text-center lg:px-[22px] lg:py-[15px]", borda, coluna === RECOMENDADA && "bg-[#F3F6FF]")}
              >
                <Valor valor={valor} />
              </td>
            ))}
          </tr>
        );
      })}
    </tbody>
  );
}

interface TabelaProps {
  colunas: readonly Coluna[];
  diferencas: readonly Linha[];
  emTodos: readonly Linha[];
}

/** Tabela dos três planos, com o seletor do mockup. Abre só nas diferenças. */
export function TabelaDePlanos({ colunas, diferencas, emTodos }: TabelaProps) {
  const [modo, setModo] = useState<Modo>("diferencas");
  const linhas = [...diferencas, ...(modo === "tudo" ? emTodos : [])];
  return (
    <section data-secao="comparacao" aria-labelledby="comparacao-titulo" className={cn(TINTA, "py-[60px] lg:py-24")}>
      <div className={cn(MIOLO, TOPO_CENTRO)}>
        <h2 id="comparacao-titulo" className={H2}>
          Compare os planos
        </h2>
        <Alternador rotulo="Mostrar" opcoes={MODOS} valor={modo} aoMudar={setModo} className={TRILHO} />
      </div>
      <div className={MIOLO}>
        <table className="mt-6 w-full border-separate border-spacing-0 overflow-hidden rounded-[20px] border border-[#E3EADF] bg-white text-[12.5px] lg:mt-9 lg:text-[14.5px]">
          <caption className="sr-only">Recursos de cada plano</caption>
          <CabecalhoTabela colunas={colunas} />
          <CorpoTabela linhas={linhas} colunas={colunas} />
        </table>
      </div>
    </section>
  );
}
