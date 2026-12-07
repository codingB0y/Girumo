// apps/web/src/components/painel/chat/aba-conversas.tsx
"use client";

import React from "react";
import { AbaEmBreve, type PropsDaAba } from "./abas";

/** Conversas: o PR 10 troca este arquivo. */
export function AbaConversas({ editor }: PropsDaAba) {
  const nome = editor.salvo?.nome ?? "este chat";
  return <AbaEmBreve titulo="Conversas" texto={`Em breve você vê aqui quem conversou com ${nome}, quem passou e quem parou.`} />;
}
