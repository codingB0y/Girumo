"use client";

import { Loader2, Mail } from "lucide-react";
import { useState } from "react";

/** Só aparece enquanto quem é dono da loja nunca entrou: o e-mail leva o link para criar a senha. */
export function TenantOwnerInvite({ tenantId }: { tenantId: string }) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function mandar() {
    setLoading(true);
    setResult(null);
    try {
      const r = await fetch(`/api/admin/tenants/${tenantId}/owner-invite`, { method: "POST" });
      const corpo = (await r.json().catch(() => null)) as { message?: string; error?: string } | null;
      setResult({ ok: r.ok, message: (r.ok ? corpo?.message : corpo?.error) ?? "Não deu certo. Tente de novo." });
    } catch {
      setResult({ ok: false, message: "Sem conexão. Tente de novo." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-volt-950/[0.06] px-5 py-4" data-testid="convite-do-dono">
      <div>
        <p className="flex items-center gap-1.5 text-sm font-semibold text-volt-950">
          <Mail className="h-4 w-4 text-cobalt-500" aria-hidden="true" />
          Convite
        </p>
        <p className="mt-0.5 text-xs text-aco/60">A pessoa ainda não entrou. O e-mail leva um botão para ela criar a senha, que vale por 7 dias.</p>
      </div>
      <button
        type="button"
        onClick={() => void mandar()}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-xl border border-cobalt-500/30 bg-cobalt-500/[0.06] px-4 py-2 text-sm font-medium text-cobalt-500 transition hover:bg-cobalt-500/[0.1] disabled:opacity-50"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Mail className="h-4 w-4" aria-hidden="true" />}
        Mandar convite
      </button>
      {result && (
        <p role="status" className={`text-xs ${result.ok ? "text-emerald-700" : "text-red-600"}`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
