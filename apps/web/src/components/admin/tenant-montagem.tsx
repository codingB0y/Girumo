"use client";

import { Check, Copy, Loader2, PackageCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { daysLeft, setupDeadline } from "@/lib/billing/setup-order-rule";
import { ITENS_DA_MONTAGEM, type ItemDaMontagem } from "@/lib/montagem/itens";

export type SituacaoDaMontagem =
  | { aberta: true; semPlano: boolean; venceEm: string; itens: ItemDaMontagem[]; link: string; mensagem: string }
  | { aberta: false; porDesfazer?: boolean; ultima?: { motivo: string; em: string } | null };

const MOTIVO: Record<string, string> = { paga: "paga", sem_ok: "acabou sem ok", cancelada: "encerrada por aqui" };
const BOTAO = "inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-line-200 px-4 text-15 font-semibold disabled:opacity-60";

function diasQueFaltam(venceEm: string): string {
  const dias = daysLeft(venceEm, new Date());
  if (dias === 0) return "O prazo passou: a passada de amanhã encerra.";
  return dias === 1 ? "Falta 1 dia." : `Faltam ${dias} dias.`;
}

/** Montagem do G: abrir, ver o que falta, mandar o link à dona e encerrar. Nada aqui cobra. */
export function TenantMontagem({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [situacao, setSituacao] = useState<SituacaoDaMontagem | null>(null);
  const [rodando, setRodando] = useState(false);
  const [recado, setRecado] = useState<{ ok: boolean; texto: string } | null>(null);
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();

  const chamar = useCallback(
    async (method: "GET" | "POST" | "DELETE"): Promise<boolean> => {
      try {
        const r = await fetch(`/api/admin/tenants/${tenantId}/montagem`, { method });
        const corpo = (await r.json().catch(() => null)) as (SituacaoDaMontagem & { error?: string }) | null;
        if (r.ok && corpo) {
          setSituacao(corpo);
          return true;
        }
        setRecado({ ok: false, texto: corpo?.error ?? "Não deu certo. Tente de novo." });
      } catch {
        setRecado({ ok: false, texto: "Sem conexão. Tente de novo." });
      }
      return false;
    },
    [tenantId],
  );
  useEffect(() => void chamar("GET"), [chamar]);

  async function agir(method: "POST" | "DELETE", feito: string) {
    setRodando(true);
    setRecado(null);
    if (await chamar(method)) setRecado({ ok: true, texto: feito });
    setRodando(false);
    router.refresh();
  }

  async function encerrar() {
    const sim = await pedirConfirmacao({
      titulo: "Encerrar a montagem",
      texto: "A loja volta ao plano e às funções que tinha antes. O que o G ligou desliga, e nada é cobrado.",
      rotulo: "Encerrar a montagem",
      destrutivo: true,
    });
    if (sim) await agir("DELETE", "Montagem encerrada. A loja voltou ao que era.");
  }

  async function copiar(texto: string, feito: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setRecado({ ok: true, texto: feito });
    } catch {
      setRecado({ ok: false, texto: "O navegador não deixou copiar. Selecione o texto e copie à mão." });
    }
  }

  return (
    <section className="pn-card p-4" data-testid="admin-montagem">
      <h2 className="flex items-center gap-1.5 text-15 font-semibold">
        <PackageCheck className="h-4 w-4 text-cobalt-500" aria-hidden="true" /> Montagem do G
      </h2>
      <p className="mt-1 text-13 text-neutral-600">
        Liga o G por 30 dias para montar a loja. A primeira cobrança só vem depois do ok da dona. Sem ok, a loja volta ao que era.
      </p>

      {situacao?.aberta && (
        <div className="mt-3 space-y-3 border-t border-line-200 pt-3">
          <p className="text-15">
            Aberta até <strong>{setupDeadline(situacao.venceEm)}</strong>. {diasQueFaltam(situacao.venceEm)}
          </p>
          {situacao.semPlano && (
            <div className="space-y-2">
              <p className="text-13 text-danger-700">A assinatura desta loja acabou, e ela está sem plano. Complete para o G valer até o fim da montagem.</p>
              <button type="button" className={BOTAO} disabled={rodando} onClick={() => void agir("POST", "Pronto. O G vale até o fim da montagem.")}>
                Completar a montagem
              </button>
            </div>
          )}
          <ul className="space-y-1 text-13" aria-label="O que está montado">
            {ITENS_DA_MONTAGEM.map(({ id, titulo }) => {
              const estado = situacao.itens.find((i) => i.id === id)?.estado;
              return (
                <li key={id} className="flex items-center justify-between gap-3">
                  <span>{titulo}</span>
                  <span className={estado === "pronto" ? "inline-flex items-center gap-1 text-success-700" : "text-neutral-600"}>
                    {estado === "pronto" && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    {estado === "pronto" ? "Pronto" : estado === "falta" ? "Falta" : "Não deu para conferir"}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="whitespace-pre-line rounded-[var(--radius-control)] bg-canvas-100 p-3 text-13">{situacao.mensagem}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BOTAO} onClick={() => void copiar(situacao.mensagem, "Mensagem copiada.")}>
              <Copy className="h-4 w-4" aria-hidden="true" /> Copiar mensagem
            </button>
            <button type="button" className={BOTAO} onClick={() => void copiar(situacao.link, "Link copiado.")}>
              Copiar link
            </button>
            <button type="button" className={`${BOTAO} text-danger-700`} disabled={rodando} onClick={() => void encerrar()}>
              Encerrar
            </button>
          </div>
        </div>
      )}

      {situacao?.aberta === false && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {situacao.porDesfazer ? (
            <>
              <p className="text-13 text-danger-700">A última montagem fechou, mas a loja ainda não voltou ao que era.</p>
              <button type="button" className={BOTAO} disabled={rodando} onClick={() => void agir("DELETE", "Pronto. A loja voltou ao que era.")}>
                Terminar de encerrar
              </button>
            </>
          ) : (
            <button type="button" className={BOTAO} disabled={rodando} onClick={() => void agir("POST", "Montagem aberta. O G já está ligado nesta loja.")}>
              {rodando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Abrir montagem
            </button>
          )}
          {situacao.ultima && (
            <p className="text-13 text-neutral-600">
              Última: {MOTIVO[situacao.ultima.motivo] ?? situacao.ultima.motivo} em {setupDeadline(situacao.ultima.em)}.
            </p>
          )}
        </div>
      )}
      {recado && (
        <p role={recado.ok ? "status" : "alert"} className={`mt-2 text-13 ${recado.ok ? "text-success-700" : "text-danger-700"}`}>
          {recado.texto}
        </p>
      )}
      {folhaDeConfirmacao}
    </section>
  );
}
