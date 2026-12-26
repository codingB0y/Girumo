// React no escopo: o tsx do teste usa o runtime clássico de JSX.
import React from "react";

import { PedirOTamanho, tamanhoEPreco } from "@/components/painel/fora-do-plano";
import { cn } from "@/lib/utils";

/** Por que Publicar está desligado, à vista antes do clique. */
export function MotivoDoModelo({ podePedir, className }: { podePedir?: boolean; className?: string }) {
  return (
    <div data-testid="modelo-fora-do-plano" className={cn("flex flex-wrap items-center gap-2", className)}>
      <p className="text-13 font-semibold text-volt-950">{`Este modelo vem no ${tamanhoEPreco("full_site")}`}</p>
      {podePedir && <PedirOTamanho recurso="full_site" />}
    </div>
  );
}
