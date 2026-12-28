import type { Metadata } from "next";
import type { ReactNode } from "react";

/** A página é `"use client"` e não pode exportar `metadata`: mesmo motivo e mesmas escolhas de `reset-password/layout.tsx`. */
export const metadata: Metadata = {
  title: "Confirmar a troca de e-mail",
  description: "Confirme a troca do e-mail da sua conta Girumo.",
  alternates: { canonical: "/confirm-email" },
  robots: { index: false, follow: true },
};

export default function ConfirmEmailLayout({ children }: { children: ReactNode }) {
  return children;
}
