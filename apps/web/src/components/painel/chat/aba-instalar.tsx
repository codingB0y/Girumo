// apps/web/src/components/painel/chat/aba-instalar.tsx
"use client";

import React from "react";
import { AbaEmBreve, type PropsDaAba } from "./abas";

/** Instalar: o PR 9 troca este arquivo. */
export function AbaInstalar({ editor }: PropsDaAba) {
  const nome = editor.salvo?.nome ?? "este chat";
  return <AbaEmBreve titulo="Instalar" texto={`Em breve você pega aqui a linha para colar no site e escolhe onde ${nome} pode abrir.`} />;
}
