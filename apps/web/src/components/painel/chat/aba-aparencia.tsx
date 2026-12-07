// apps/web/src/components/painel/chat/aba-aparencia.tsx
"use client";

import React from "react";
import { AbaEmBreve, type PropsDaAba } from "./abas";

/** Aparência: o PR 9 troca este arquivo. */
export function AbaAparencia({ editor }: PropsDaAba) {
  const nome = editor.salvo?.nome ?? "este chat";
  return <AbaEmBreve titulo="Aparência" texto={`Em breve você escolhe aqui o nome, a foto, as cores e o balão de ${nome}.`} />;
}
