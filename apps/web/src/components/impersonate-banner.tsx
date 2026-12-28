"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Shield, ArrowLeft } from "lucide-react";
import { PREVIEW_PATH } from "@/components/pages/editor/preview-protocol";
import { isVisitorPage } from "@/lib/public-pages";
import { onImpersonationChange, setImpersonating } from "@/lib/supabase/troca-no-navegador";

type ImpersonateData = {
  adminEmail: string;
  tenantName: string;
  startedAt: string;
};

export function ImpersonateBanner() {
  // Mesma razão do DevModeBanner: o root layout também alcança o iframe da prévia.
  const pathname = usePathname();
  const [data, setData] = useState<ImpersonateData | null>(null);
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    // Nas telas sem sessão a resposta é 401 — sempre, por definição: impersonar
    // é coisa de admin logado. Até 29/08 este fetch saía em TODA visita anônima
    // à tela de login, gastando uma ida à rede numa conexão que já estava
    // engasgada com 468 KB de JavaScript, e deixando um erro no console que não
    // significava nada. Até 26/12 saía também na página principal e na de
    // captação das lojas: uma função na Vercel por visita, à toa.
    if (isVisitorPage(pathname)) return;

    // Ler cookie dz_impersonate (httpOnly=true, então precisa ler via API)
    // Alternativa: ler do cookie acessível ao client
    // Como o cookie é httpOnly, vou criar um endpoint leve pra checar
    fetch("/api/admin/impersonate/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d?.impersonating) setData(d);
      })
      .catch(() => {});
  }, [pathname]);

  // Salvar nesta aba, sem recarregar, gravaria os dados de uma loja na outra.
  useEffect(() => {
    if (isVisitorPage(pathname)) return;
    return onImpersonationChange(() => window.location.reload());
  }, [pathname]);

  if (!data || pathname === PREVIEW_PATH) return null;

  async function handleEnd() {
    setEnding(true);
    try {
      const res = await fetch("/api/admin/impersonate", { method: "DELETE" });
      const result = await res.json();
      if (res.ok) setImpersonating(false);
      // Recusa sem destino: a sessão já tinha caído (401 do middleware) ou a troca passou das 2 h. Só entrando de novo.
      const destino = result.redirectTo ?? (res.status < 500 ? "/login" : null);
      if (destino) window.location.href = destino;
      else setEnding(false);
    } catch {
      setEnding(false);
    }
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 z-[100] flex items-center justify-between gap-3 border-t border-amber-300 bg-amber-50 px-4 py-2.5 shadow-lg sm:px-6">
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
          <Shield className="h-4 w-4" />
        </span>
        <div>
          <p className="text-sm font-medium text-amber-800">
            Impersonando: <span className="font-bold">{data.tenantName}</span>
          </p>
          <p className="font-data text-[11px] text-amber-600">
            Admin: {data.adminEmail} · Desde {new Date(data.startedAt).toLocaleTimeString("pt-BR")}
          </p>
        </div>
      </div>
      <button
        onClick={handleEnd}
        disabled={ending}
        className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-amber-700 disabled:opacity-50"
      >
        <ArrowLeft className="h-4 w-4" />
        Voltar ao Admin
      </button>
    </div>
  );
}
