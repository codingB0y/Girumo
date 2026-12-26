"use client";

import { Loader2 } from "lucide-react";
import React, { useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { useRole } from "@/components/painel/role-provider";
import { formatarPreco } from "@/lib/billing/plan-display";
import type { ResultadoDoOk, ValorDoOk } from "@/lib/billing/setup-ok";
import { G_PLAN } from "@/lib/billing/setup-order-rule";
import { hasPermission } from "@/lib/permissions";
import { authenticatedFetch } from "@/lib/supabase/client";

const VALEU = "Seu ok foi registrado. O G é seu.";

async function pedir<T>(corpo: unknown): Promise<T> {
  const r = await authenticatedFetch("/api/billing/montagem", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const lido = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !lido) throw new Error(lido?.error ?? "Não deu certo. Tente de novo.");
  return lido;
}

/** O que ela lê antes de confirmar: quanto sai hoje e quanto sai todo mês. */
export function textoDoOk(v: Exclude<ValorDoOk, { jeito: "paga" }>): string {
  const mes = `${formatarPreco(v.porMesCents)} por mês`;
  if (v.jeito === "checkout") return `Hoje você paga ${formatarPreco(v.hojeCents)}, na página de pagamento. Depois, ${mes}.`;
  if (v.jeito === "teste") return `Seu teste grátis acaba agora, e hoje saem ${formatarPreco(v.hojeCents)} no seu cartão. Depois, ${mes}.`;
  return `Hoje saem ${formatarPreco(v.hojeCents)} no cartão da sua assinatura, já com o desconto do que você pagou e não usou. Depois, ${mes}. Se você paga o Instagram à parte, ele passa a vir no G, e o que sobrou vira crédito.`;
}

/** O botão do ok. Só a dona vê: é ela quem paga. */
export function OkDaMontagem() {
  const { role } = useRole();
  const [rodando, setRodando] = useState(false);
  const [recado, setRecado] = useState<{ ok: boolean; texto: string } | null>(null);
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();

  async function dar() {
    setRodando(true);
    setRecado(null);
    try {
      const valor = await pedir<ValorDoOk>({ etapa: "ver" });
      if (valor.jeito === "paga") return setRecado({ ok: true, texto: VALEU });
      const sim = await pedirConfirmacao({ titulo: "Dar o ok na montagem", texto: textoDoOk(valor), rotulo: valor.jeito === "checkout" ? "Dar o ok e ir pagar" : "Dar o ok e pagar" });
      if (!sim) return;
      const r = await pedir<ResultadoDoOk>({ etapa: "ok", hojeCents: valor.hojeCents, vistoEm: valor.vistoEm });
      if ("url" in r) return window.location.assign(r.url);
      setRecado({ ok: true, texto: VALEU });
    } catch (e) {
      setRecado({ ok: false, texto: e instanceof TypeError ? "Sem conexão. Tente de novo." : (e as Error).message });
    } finally {
      setRodando(false);
    }
  }

  if (role === null) return null;
  if (!hasPermission(role, "billing:manage")) return <p className="mt-3 text-13 text-slate-600">Quem dá o ok é a dona da conta.</p>;
  return (
    <div className="mt-4">
      {!recado?.ok && (
        <p className="mb-3 text-15 text-volt-950">
          O G custa <strong>{formatarPreco(G_PLAN.priceCents)} por mês</strong> e se repete todo mês, até você cancelar. Ao dar o ok, você aceita os{" "}
          <a href="/termos" target="_blank" rel="noreferrer" className="text-cobalt-500 underline">
            Termos
          </a>
          .
        </p>
      )}
      {!recado?.ok && (
        <button
          type="button"
          disabled={rodando}
          onClick={() => void dar()}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] bg-cobalt-500 px-5 text-15 font-semibold text-white hover:bg-cobalt-700 disabled:opacity-60 sm:w-auto"
        >
          {rodando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Conferi, dar o meu ok
        </button>
      )}
      {recado && (
        <p role={recado.ok ? "status" : "alert"} className={`mt-3 text-15 ${recado.ok ? "text-success-700" : "text-danger-700"}`}>
          {recado.texto}
        </p>
      )}
      {folhaDeConfirmacao}
    </div>
  );
}
