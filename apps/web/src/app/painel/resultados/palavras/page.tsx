"use client";

import { Suspense, useEffect } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { useJornada } from "@/components/painel/resultados/use-jornada";

const ROTULO = "Carregando as palavras";

function Esperando() {
  return (
    <div role="status" aria-label={ROTULO} className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
      <div className="pn-skeleton h-96 rounded-xl" />
    </div>
  );
}

const PalavrasDaLoja = dynamic(
  () => import("@/components/painel/resultados/palavras/palavras-da-loja").then((m) => m.PalavrasDaLoja),
  { ssr: false, loading: Esperando },
);

/** Resultados › Palavras (Jornada G4): só em loja com a Jornada ligada. */
export default function PainelResultadosPalavras() {
  const router = useRouter();
  const { estado, falhou, perguntarDeNovo } = useJornada();
  const desligada = estado?.enabled === false && !falhou;

  useEffect(() => {
    if (desligada) router.replace("/painel/resultados");
  }, [desligada, router]);

  if (falhou) {
    return (
      <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
        <ErroDeCarga titulo="Não deu para abrir as palavras." aoTentarDeNovo={perguntarDeNovo} />
      </div>
    );
  }
  if (!estado?.enabled) return <Esperando />;
  return (
    <Suspense fallback={<Esperando />}>
      <PalavrasDaLoja temVisita={estado.temVisita} />
    </Suspense>
  );
}
