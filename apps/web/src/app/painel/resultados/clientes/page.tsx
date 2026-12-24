"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { SemVisita } from "@/components/painel/resultados/funil/avisos";
import { SecoesDoResultados } from "@/components/painel/resultados/secoes-do-resultados";
import { useJornada } from "@/components/painel/resultados/use-jornada";

const ROTULO = "Carregando os clientes";

function Esperando() {
  return (
    <div role="status" aria-label={ROTULO} className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
      <div className="pn-skeleton h-96 rounded-xl" />
    </div>
  );
}

const ClientesDaLoja = dynamic(
  () => import("@/components/painel/resultados/clientes/clientes-da-loja").then((m) => m.ClientesDaLoja),
  { ssr: false, loading: Esperando },
);

/** Resultados › Clientes (Jornada T3): só em loja com a Jornada ligada. */
export default function PainelResultadosClientes() {
  const router = useRouter();
  const { estado, falhou, perguntarDeNovo } = useJornada();
  const desligada = estado?.enabled === false && !falhou;

  useEffect(() => {
    if (desligada) router.replace("/painel/resultados");
  }, [desligada, router]);

  if (falhou) {
    return (
      <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
        <ErroDeCarga titulo="Não deu para abrir os clientes." aoTentarDeNovo={perguntarDeNovo} />
      </div>
    );
  }
  if (!estado?.enabled) return <Esperando />;
  if (estado.temVisita) return <ClientesDaLoja />;
  return (
    <div className="mx-auto max-w-[1100px] space-y-5 px-4 py-6 sm:px-8 lg:py-8">
      <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Resultados</h1>
      <div className="border-b border-line-200">
        <SecoesDoResultados atual="clientes" jornada />
      </div>
      <SemVisita />
    </div>
  );
}
