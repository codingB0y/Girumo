"use client";

import { useId, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";

import { mesmoNome } from "@/lib/encerramento/mesmo-nome";

/** `faltou`: a loja saiu, e a mensagem diz o que ainda precisa ser desligado à mão. */
export type Resultado = { type: "success" | "error"; message: string; faltou?: boolean };
type Props = { tenantId: string; nome: string; ativa: boolean; aoComecar: () => void; aoTerminar: (r: Resultado) => void };

/**
 * O servidor confere o nome de novo, e recusa a loja que voltou depois que a página abriu: `ativa` é o que a página mostra.
 * Nome vazio, só para terminar a exclusão de uma loja que já saiu.
 */
export async function pedirExclusao(tenantId: string, nome: string, ativa: boolean): Promise<Resultado> {
  try {
    const res = await fetch(`/api/admin/tenants/${tenantId}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", nome, ativa }),
    });
    const data = await res.json();
    return res.ok ? { type: "success", message: data.message, faltou: data.faltou } : { type: "error", message: data.error ?? "Erro desconhecido" };
  } catch {
    return { type: "error", message: "A resposta não chegou, e a exclusão pode ter parado no meio. Atualize a página e tente de novo." };
  }
}

/** Pede o nome da loja digitado antes de apagar. */
export function ApagarLoja({ tenantId, nome, ativa, aoComecar, aoTerminar }: Props) {
  const campo = useId();
  const [estado, setEstado] = useState<"inicio" | "aberto" | "fechado">("inicio");
  const [digitado, setDigitado] = useState("");
  const [apagando, setApagando] = useState(false);

  function fechar() {
    setEstado("fechado");
    setDigitado("");
  }

  async function apagar(e: React.FormEvent) {
    e.preventDefault();
    setApagando(true);
    aoComecar();
    const resultado = await pedirExclusao(tenantId, digitado, ativa);
    setApagando(false);
    if (resultado.type === "success") fechar();
    aoTerminar(resultado);
  }

  if (estado !== "aberto") {
    return (
      <button
        type="button"
        onClick={() => setEstado("aberto")}
        // Quem cancelou pelo teclado volta para onde estava.
        autoFocus={estado === "fechado"}
        className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-medium text-red-600 transition hover:bg-red-50"
      >
        <Trash2 className="h-4 w-4" />
        Excluir
      </button>
    );
  }

  return (
    <form onSubmit={apagar} className="w-full space-y-3 rounded-xl border border-red-300 bg-red-50 p-4">
      <p className="text-sm text-red-700">
        Apaga os dados, os arquivos e os logins desta loja, e desliga os parceiros. <strong>Não tem volta.</strong> Fica só o que a lei
        manda guardar: os registros de acesso, por 6 meses, e as notas, no Stripe.
      </p>
      <label htmlFor={campo} className="block text-sm text-red-700">
        Para confirmar, digite o nome da loja: <strong className="select-all">{nome}</strong>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={campo}
          value={digitado}
          onChange={(e) => setDigitado(e.target.value)}
          disabled={apagando}
          autoComplete="off"
          autoFocus
          className="min-w-0 flex-1 basis-full sm:basis-0 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm text-volt-950 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-500/10 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={apagando || !mesmoNome(digitado, nome)}
          className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700 disabled:opacity-50"
        >
          {apagando && <Loader2 className="h-4 w-4 animate-spin" />}
          {apagando ? "Apagando…" : "Apagar para sempre"}
        </button>
        <button
          type="button"
          onClick={fechar}
          disabled={apagando}
          className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 transition hover:bg-white disabled:opacity-50"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
