"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { useJornada } from "@/components/painel/resultados/use-jornada";

function Esperando() {
  return (
    <div role="status" aria-label="Carregando os públicos" className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
      <div className="pn-skeleton h-96 rounded-xl" />
    </div>
  );
}

// Só a loja com a Jornada ligada baixa a tela.
const PublicosDaLoja = dynamic(() => import("@/components/painel/resultados/publicos/tela").then((m) => m.PublicosDaTela), {
  ssr: false,
  loading: Esperando,
});

/** Resultados › Públicos (Jornada C5). */
export default function PainelResultadosPublicos() {
  const router = useRouter();
  const { estado, falhou, perguntarDeNovo } = useJornada();
  const desligada = estado?.enabled === false && !falhou;

  useEffect(() => {
    if (desligada) router.replace("/painel/resultados");
  }, [desligada, router]);

  if (falhou) {
    return (
      <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
        <ErroDeCarga titulo="Não deu para abrir os públicos." aoTentarDeNovo={perguntarDeNovo} />
      </div>
    );
  }
  return estado?.enabled ? <PublicosDaLoja /> : <Esperando />;
}
