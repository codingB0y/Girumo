"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";

import { setupDeadline } from "@/lib/billing/setup-order-rule";
import { hasPermission } from "@/lib/permissions";
import { useRole } from "@/components/painel/role-provider";
import { authenticatedFetch } from "@/lib/supabase/client";

/** Uma linha que leva à lista da montagem enquanto ela estiver aberta. Não leu, ou não há montagem: nada na tela. */
export function LinhaDaMontagem() {
  const { role } = useRole();
  const [venceEm, setVenceEm] = useState<string | null>(null);
  const podeVer = role !== null && hasPermission(role, "billing:view");

  useEffect(() => {
    if (!podeVer) return;
    let vale = true;
    void (async () => {
      try {
        const r = await authenticatedFetch("/api/billing/montagem");
        const corpo = r.ok ? ((await r.json()) as { montagem: { venceEm: string } | null }) : null;
        if (vale) setVenceEm(corpo?.montagem?.venceEm ?? null);
      } catch {
        // A linha é um atalho: sem ela a tela segue inteira.
      }
    })();
    return () => {
      vale = false;
    };
  }, [podeVer]);

  if (!venceEm) return null;
  return (
    <Link
      href="/painel/montagem"
      data-testid="linha-da-montagem"
      className="pn-card flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[var(--radius-control)] px-4 py-3 text-15 text-volt-950 hover:bg-canvas-100"
    >
      <span>Sua loja está sendo montada. Você tem até {setupDeadline(venceEm)} para dar o ok.</span>
      <span className="font-semibold text-cobalt-500">Ver a lista</span>
    </Link>
  );
}
