"use client";

import type { CSSProperties } from "react";
import { k } from "./css";
import { useEstado } from "./estado";

/** O placar da simulação, no menu, quando o celular já saiu da tela. */
export function Voo() {
  const { estado } = useEstado();
  const { fase, feitos, grupos } = estado;
  return (
    <a
      className={k("voo", (fase === "postando" || fase === "saiu") && "tem")}
      href="#topo"
      aria-label="Voltar para a simulação"
      style={{ "--v": feitos / grupos } as CSSProperties}
    >
      <span>
        {feitos}/{grupos}
      </span>
      <i />
    </a>
  );
}
