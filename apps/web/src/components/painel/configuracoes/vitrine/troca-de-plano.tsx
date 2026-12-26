"use client";

// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de aba-plano.tsx).
import React, { useCallback, useEffect, useRef, useState } from "react";

import { Loader2 } from "lucide-react";
import { Folha } from "@/components/painel/folha";
import { FalarComAGirumo } from "@/components/painel/plano-com-a-gente";
import { planByCode, planShortLabel, type CatalogPlan } from "@/lib/billing/plan-catalog";
import {
  botaoDaTroca,
  ehRecusaDaTroca,
  frasesDoValor,
  oQueCabe,
  oQueContinua,
  SOLTA_CONEXOES,
  tituloDaTroca,
  type LinhaDaTroca,
  type RecusaDaTroca,
  type RespostaDaPrevia,
} from "@/lib/billing/trocar-plano-texto";
import { authenticatedFetch } from "@/lib/supabase/client";

type PreviaDaTela = Extract<RespostaDaPrevia, { mudou: true }>;
export type EtapaDaTroca =
  | { etapa: "calculando" }
  | { etapa: "erro"; error: string }
  | { etapa: "recusa"; recusa: RecusaDaTroca }
  | { etapa: "previa"; previa: PreviaDaTela; trocando: boolean }
  /** O Stripe trocou; falta o aviso dele chegar ao painel. */
  | { etapa: "esperando" }
  | { etapa: "pronto" }
  /** O Stripe já cobra este plano e a tela ainda não sabia: ela não trocou nada. */
  | { etapa: "ja_e_dela" }
  | { etapa: "demorando" };

const PRAZO_MS = 30_000;
const LEITURAS = 15;
const INTERVALO_MS = 2_000;
const NAO_CONFIRMOU = "Não deu para confirmar a troca. Atualize a página e veja qual é o seu plano antes de tentar de novo.";

const PRINCIPAL =
  "inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500 aria-disabled:opacity-60";
const SECUNDARIO =
  "inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line-200 px-4 text-15 font-semibold text-volt-950 transition-colors hover:bg-canvas-100 disabled:opacity-50";

type Acoes = { onFechar: () => void; onAssinar: () => void; onPortal: () => void; onConfirmar: () => void; onRefazer: () => void };

function Lista({ titulo, linhas }: { titulo: string; linhas: readonly (LinhaDaTroca | string)[] }) {
  if (linhas.length === 0) return null;
  return (
    <div>
      <h3 className="text-15 font-semibold text-volt-950">{titulo}</h3>
      <ul className="mt-1">
        {linhas.map((l, i) => {
          if (typeof l === "string") return <li key={l} className="py-1 text-15 text-volt-950">{l}</li>;
          const anterior = linhas[i - 1];
          const mesmoGrupo = typeof anterior === "object" && anterior.grupo === l.grupo;
          return (
            <li key={l.texto} className="py-1 text-15 text-volt-950">
              {!mesmoGrupo && <span className="mt-1 block text-12 text-slate-600">{l.grupo}</span>}
              {l.texto}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** O corpo da folha, só desenho: o que cada etapa mostra. */
export function CorpoDaTroca({ para, estado, onFechar, onAssinar, onPortal, onConfirmar, onRefazer }: { para: CatalogPlan; estado: EtapaDaTroca } & Acoes) {
  if (estado.etapa === "calculando" || estado.etapa === "esperando") {
    return (
      <p role="status" className="flex items-center gap-2 text-15 text-volt-950">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {estado.etapa === "calculando" ? "Fazendo a conta…" : "Troca feita. Atualizando o painel…"}
      </p>
    );
  }
  if (estado.etapa === "pronto" || estado.etapa === "demorando" || estado.etapa === "ja_e_dela") {
    return (
      <div className="space-y-4">
        <p role="status" className="text-15 text-volt-950">
          {estado.etapa === "pronto"
            ? `Pronto. Você está no ${planShortLabel(para)}.`
            : estado.etapa === "ja_e_dela"
              ? `Você já está no ${planShortLabel(para)}. Nada mudou agora.`
              : "A troca foi feita. O painel mostra o plano novo em alguns minutos."}
        </p>
        <button type="button" onClick={onFechar} className={PRINCIPAL}>
          Voltar ao painel
        </button>
      </div>
    );
  }
  if (estado.etapa === "erro") {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-15 text-danger-700">
          {estado.error}
        </p>
        <button type="button" onClick={onRefazer} className={SECUNDARIO}>
          Conferir de novo
        </button>
      </div>
    );
  }
  if (estado.etapa === "recusa") {
    const { saida, error } = estado.recusa;
    return (
      <div className="space-y-4">
        <p role="alert" className="text-15 text-volt-950">
          {error}
        </p>
        {saida === "whatsapp" && <FalarComAGirumo sobre={`o ${planShortLabel(para)}`} mensagem={`Olá! Quero mudar para o ${planShortLabel(para)}.`} />}
        {saida === "portal" && (
          <button type="button" onClick={onPortal} className={PRINCIPAL}>
            Gerenciar cobrança
          </button>
        )}
        {saida === "assinar" && (
          <button type="button" onClick={onAssinar} className={PRINCIPAL}>
            {`Assinar o ${planShortLabel(para)}`}
          </button>
        )}
        {saida === "previa" && (
          <button type="button" onClick={onRefazer} className={PRINCIPAL}>
            Conferir de novo
          </button>
        )}
      </div>
    );
  }

  const { previa, trocando } = estado;
  const de = planByCode(previa.de) ?? para;
  return (
    <div className="space-y-5" data-testid="troca-previa">
      {previa.sentido === "subir" ? (
        <Lista titulo="Você passa a ter" linhas={previa.ganha} />
      ) : (
        <>
          <Lista titulo="Para de funcionar" linhas={previa.perde} />
          <Lista titulo="Página nova, só no M e no G" linhas={previa.semCriar} />
          {previa.soltaConexoes && <p className="text-13 text-slate-600">{SOLTA_CONEXOES}</p>}
          <Lista titulo="Continua com você" linhas={[...oQueContinua(para), ...previa.fica]} />
        </>
      )}
      <p className="text-13 text-slate-600">{`${oQueCabe(para)} A troca vale na hora.`}</p>
      <div className="rounded-[var(--radius-control)] bg-canvas-100 p-4 text-15 text-volt-950" data-testid="troca-valor">
        {frasesDoValor(previa.previa, de, para).map((f) => (
          <p key={f}>{f}</p>
        ))}
      </div>
      <div className="flex flex-wrap justify-end gap-2 pb-2">
        <button type="button" onClick={onFechar} disabled={trocando} className={SECUNDARIO}>
          Agora não
        </button>
        {/* `aria-disabled`: com `disabled` o foco cairia fora da folha. Quem segura o segundo clique é `confirmar`. */}
        <button type="button" onClick={onConfirmar} aria-disabled={trocando || undefined} className={PRINCIPAL}>
          {trocando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {trocando ? "Trocando…" : botaoDaTroca(para)}
        </button>
      </div>
    </div>
  );
}

/** `fetch` com prazo. `AbortSignal.any` e `.timeout` faltam em celular mais antigo. */
async function pedir(url: string, init: RequestInit = {}, corte = new AbortController()): Promise<Response> {
  const timer = setTimeout(() => corte.abort(), PRAZO_MS);
  try {
    return await authenticatedFetch(url, { ...init, signal: corte.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** A linha do banco já está no plano novo? Leitura que falha conta como "ainda não". */
async function jaChegou(codigo: string): Promise<boolean> {
  try {
    const res = await pedir("/api/subscription");
    if (!res.ok) return false;
    return ((await res.json()) as { plans?: { code?: string } | null } | null)?.plans?.code === codigo;
  } catch {
    return false;
  }
}

/**
 * Trocar entre P e M (`/api/billing/trocar`): a prévia primeiro, e só com ela na tela o botão de confirmar. Depois espera o
 * webhook gravar; daqui não sai escrita no plano.
 */
export function TrocaDePlano({ codigo, onFechar, onAssinar, onPortal }: { codigo: string; onFechar: () => void; onAssinar: () => void; onPortal: () => void }) {
  const para = planByCode(codigo);
  const [estado, setEstado] = useState<EtapaDaTroca>({ etapa: "calculando" });
  const [pedido, setPedido] = useState(0);
  const enviando = useRef(false);

  useEffect(() => {
    const corte = new AbortController();
    let vivo = true;
    void (async () => {
      try {
        const res = await pedir(`/api/billing/trocar?plano=${encodeURIComponent(codigo)}`, {}, corte);
        const corpo: unknown = await res.json().catch(() => null);
        if (!vivo) return;
        if (res.ok) {
          const r = corpo as RespostaDaPrevia;
          return setEstado(r.mudou ? { etapa: "previa", previa: r, trocando: false } : { etapa: "ja_e_dela" });
        }
        if (ehRecusaDaTroca(corpo)) return setEstado({ etapa: "recusa", recusa: corpo });
        throw new Error((corpo as { error?: string } | null)?.error);
      } catch (e) {
        if (!vivo) return;
        const dela = e instanceof Error && e.name === "Error" && e.message;
        setEstado({ etapa: "erro", error: dela || "Não deu para calcular a troca agora. Tente de novo." });
      }
    })();
    return () => {
      vivo = false;
      corte.abort();
    };
  }, [codigo, pedido]);

  const esperando = estado.etapa === "esperando";
  useEffect(() => {
    if (!esperando) return;
    let vivo = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let leituras = 0;
    const ler = async () => {
      leituras += 1;
      const chegou = await jaChegou(codigo);
      if (!vivo) return;
      if (chegou) return setEstado({ etapa: "pronto" });
      if (leituras >= LEITURAS) return setEstado({ etapa: "demorando" });
      timer = setTimeout(() => void ler(), INTERVALO_MS);
    };
    void ler();
    return () => {
      vivo = false;
      clearTimeout(timer);
    };
  }, [esperando, codigo]);

  const refazer = useCallback(() => {
    setEstado({ etapa: "calculando" });
    setPedido((n) => n + 1);
  }, []);

  async function confirmar() {
    if (estado.etapa !== "previa" || enviando.current) return;
    const { previa } = estado;
    enviando.current = true;
    setEstado({ ...estado, trocando: true });
    try {
      const res = await pedir("/api/billing/trocar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plano: codigo, prorationDate: previa.prorationDate, totalCents: previa.previa.totalCents }),
      });
      const corpo: unknown = await res.json().catch(() => null);
      if (res.ok) setEstado({ etapa: "esperando" });
      else if (ehRecusaDaTroca(corpo)) setEstado({ etapa: "recusa", recusa: corpo });
      else setEstado({ etapa: "erro", error: (corpo as { error?: string } | null)?.error || NAO_CONFIRMOU });
    } catch {
      setEstado({ etapa: "erro", error: NAO_CONFIRMOU });
    } finally {
      enviando.current = false;
    }
  }

  // O botão que tinha o foco some quando a etapa muda: sem isto ele cairia fora da folha.
  const corpoRef = useRef<HTMLDivElement>(null);
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) primeira.current = false;
    else corpoRef.current?.focus();
  }, [estado.etapa]);

  const trocou = estado.etapa === "esperando" || estado.etapa === "pronto" || estado.etapa === "demorando" || estado.etapa === "ja_e_dela";
  const fechar = () => {
    if (enviando.current) return;
    // A faixa do teste e o resto do painel leram o plano de antes.
    if (trocou) window.location.reload();
    else onFechar();
  };

  if (!para) return null;
  return (
    <Folha aberta aoFechar={fechar} titulo={tituloDaTroca(para)} testId="troca-de-plano" emQualquerLargura>
      <div ref={corpoRef} tabIndex={-1} className="outline-none">
        <CorpoDaTroca para={para} estado={estado} onFechar={fechar} onAssinar={onAssinar} onPortal={onPortal} onConfirmar={() => void confirmar()} onRefazer={refazer} />
      </div>
    </Folha>
  );
}
