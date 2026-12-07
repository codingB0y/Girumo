// apps/web/src/components/painel/chat/aba-roteiro.tsx
"use client";

import React from "react";
import { AbaEmBreve, type PropsDaAba } from "./abas";

/** Roteiro: o PR 8 troca este arquivo pelo editor em lista. */
export function AbaRoteiro({ editor }: PropsDaAba) {
  const nome = editor.salvo?.nome ?? "este chat";
  return <AbaEmBreve titulo="Roteiro" texto={`Em breve você edita aqui as mensagens, as perguntas e os finais de ${nome}.`} />;
}
