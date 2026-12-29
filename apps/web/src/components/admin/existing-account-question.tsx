"use client";

import { useEffect, useRef } from "react";

import type { ContaExistente } from "@/lib/auth/conta-do-email";
import { dayBROf } from "@/lib/date-br";

const lista = new Intl.ListFormat("pt-BR", { type: "conjunction" });
const data = (iso: string | null) => dayBROf(iso)?.split("-").reverse().join("/");

/** De quando é a conta e quando entraram nela, numa linha. */
export function historiaDaConta({ createdAt, lastSignInAt, entered }: ContaExistente): string {
  const aberta = data(createdAt);
  const entrada = data(lastSignInAt);
  return [
    aberta && `Conta aberta em ${aberta}.`,
    entrada ? `Última entrada em ${entrada}.` : entered ? "Já entrou na Girumo." : "Ninguém entrou nela ainda.",
  ].filter(Boolean).join(" ");
}

export function lojasDaConta(stores: string[]): string {
  if (stores.length === 0) return "Ainda sem loja.";
  if (stores.length === 1) return `Loja: ${stores[0]}. O painel vai continuar abrindo essa loja.`;
  return `Lojas: ${lista.format(stores)}. O painel vai continuar abrindo a mais antiga.`;
}

/** Conta em que ninguém entrou pode ter nascido aqui, com uma loja: a pessoa diria que não abriu, e o e-mail está certo. */
export function comoConferir(entered: boolean): string {
  return entered
    ? "O cadastro não confere de quem é o e-mail. Antes de entregar a loja, pergunte à pessoa se foi ela que abriu essa conta. Se não foi, use outro e-mail."
    : "Esta conta pode ter nascido aqui, quando criamos uma loja para este e-mail. Se não foi isso, pergunte à pessoa se foi ela que abriu: o cadastro não confere de quem é o e-mail. Se não foi, use outro e-mail.";
}

/** No lugar do botão de criar, quando o e-mail já tem conta: quem cria a loja confere com a pessoa antes de ela nascer. */
export function ExistingAccountQuestion({ account, loading, disabled, onConfirm, onBack }: {
  account: ContaExistente;
  loading: boolean;
  disabled: boolean;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const titulo = useRef<HTMLHeadingElement>(null);
  // O botão que tinha o foco sumiu: o foco vem para cá uma vez, e a janela rola até a pergunta inteira, com os botões.
  useEffect(() => {
    titulo.current?.focus({ preventScroll: true });
    titulo.current?.parentElement?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div role="group" aria-labelledby="conta-existente" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-volt-950">
      <h3 id="conta-existente" tabIndex={-1} ref={titulo} className="font-semibold focus:outline-none">
        Este e-mail já tem conta na Girumo
      </h3>
      <p>{historiaDaConta(account)}</p>
      <p className="break-words">{lojasDaConta(account.stores)}</p>
      <p>{comoConferir(account.entered)}</p>
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading || disabled}
          className="rounded-xl bg-cobalt-500 px-4 py-3 font-medium text-white transition disabled:opacity-50 sm:flex-1"
        >
          {loading ? "Criando a loja..." : account.entered ? "Foi ela: criar a loja" : "Conferi: criar a loja"}
        </button>
        <button
          type="button"
          onClick={onBack}
          disabled={loading}
          className="rounded-xl border border-volt-950/[0.12] bg-white px-4 py-3 font-medium transition hover:bg-canvas-100 disabled:opacity-50"
        >
          Voltar
        </button>
      </div>
    </div>
  );
}
