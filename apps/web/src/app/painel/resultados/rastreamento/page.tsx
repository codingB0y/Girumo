"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { perguntarEstado } from "@/lib/jornada/estado-da-tela";

const esqueleto = () => (
  <div role="status" aria-label="Carregando o rastreamento" className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
    <div className="pn-skeleton h-96 rounded-xl" />
  </div>
);

// Só a loja com a Jornada ligada baixa a tela.
const RastreamentoDaLoja = dynamic(
  () => import("@/components/painel/resultados/rastreamento/tela").then((m) => m.RastreamentoDaLoja),
  { ssr: false, loading: esqueleto },
);

export default function PainelResultadosRastreamento() {
  const router = useRouter();
  const [estado, setEstado] = useState<"perguntando" | "ligada" | "falhou">("perguntando");
  const [whatsapp, setWhatsapp] = useState(false);

  const perguntar = useCallback(() => {
    void perguntarEstado().then(({ estado: jornada, falhou }) => {
      if (falhou) setEstado("falhou");
      else if (jornada.enabled) {
        setWhatsapp(jornada.whatsapp === true);
        setEstado("ligada");
      }
      else router.replace("/painel/resultados");
    });
  }, [router]);
  useEffect(() => {
    perguntar();
  }, [perguntar]);

  if (estado === "ligada") return <RastreamentoDaLoja whatsapp={whatsapp} />;
  if (estado === "perguntando") return esqueleto();
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
      <ErroDeCarga
        titulo="Não deu para abrir o rastreamento."
        aoTentarDeNovo={() => {
          setEstado("perguntando");
          perguntar();
        }}
      />
    </div>
  );
}
