"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, Loader2, LogIn } from "lucide-react";

import { setImpersonating } from "@/lib/supabase/troca-no-navegador";

import { ApagarLoja } from "./apagar-loja";

type Props = {
  tenantId: string;
  tenantName: string;
  currentStatus: string;
};

export function TenantActions({ tenantId, tenantName, currentStatus }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [result, setResult] = useState<{ type: "success" | "error"; message: string } | null>(null);

  async function handleAction(action: "suspend" | "activate") {
    setLoading(action);
    setResult(null);

    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });

      const data = await res.json();

      if (!res.ok) {
        setResult({ type: "error", message: data.error ?? "Erro desconhecido" });
      } else {
        setResult({ type: "success", message: data.message });
        router.refresh();
      }
    } catch {
      setResult({ type: "error", message: "Falha na requisição" });
    } finally {
      setLoading(null);
    }
  }

  async function handleImpersonate() {
    setLoading("impersonate");
    setResult(null);

    try {
      const res = await fetch("/api/admin/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId }),
      });

      const data = await res.json();

      if (!res.ok) {
        setResult({ type: "error", message: data.error ?? "Erro ao impersonar" });
      } else {
        setImpersonating(true);
        setResult({ type: "success", message: data.message });
        setTimeout(() => {
          window.location.href = data.redirectTo ?? "/painel";
        }, 800);
      }
    } catch {
      setResult({ type: "error", message: "Falha na requisição" });
    } finally {
      setLoading(null);
    }
  }

  // Cancelada também volta por "Reativar".
  const isSuspended = (currentStatus ?? "active") !== "active";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {/* Impersonate */}
        <button
          onClick={handleImpersonate}
          disabled={loading !== null}
          className="inline-flex items-center gap-2 rounded-xl border border-cobalt-500/20 bg-cobalt-500/5 px-4 py-2.5 text-sm font-medium text-cobalt-500 transition hover:bg-cobalt-500/10 disabled:opacity-50"
        >
          {loading === "impersonate" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <LogIn className="h-4 w-4" />
          )}
          Logar como tenant
        </button>

        {/* Suspend / Activate */}
        {isSuspended ? (
          <button
            onClick={() => handleAction("activate")}
            disabled={loading !== null}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
          >
            {loading === "activate" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Reativar tenant
          </button>
        ) : (
          <button
            onClick={() => handleAction("suspend")}
            disabled={loading !== null}
            className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-700 transition hover:bg-amber-100 disabled:opacity-50"
          >
            {loading === "suspend" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Ban className="h-4 w-4" />
            )}
            Suspender tenant
          </button>
        )}

        <ApagarLoja
          tenantId={tenantId}
          nome={tenantName}
          ativa={!isSuspended}
          aoComecar={() => {
            setLoading("delete");
            setResult(null);
          }}
          aoTerminar={(r) => {
            setLoading(null);
            setResult(r);
            // Com algo para desligar à mão, a mensagem precisa ficar na tela.
            if (r.type === "success" && !r.faltou) setTimeout(() => router.push("/admin/tenants"), 1500);
          }}
        />
      </div>

      {/* Feedback */}
      {result && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-sm font-medium ${
            result.type === "success"
              ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {result.message}
        </div>
      )}
    </div>
  );
}
