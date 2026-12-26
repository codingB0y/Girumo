"use client";

// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de funis-vitrine.tsx).
import React from "react";

import Link from "next/link";
import { Loader2 } from "lucide-react";
import { FalarComAGirumo, PlanoComAGente } from "@/components/painel/plano-com-a-gente";
import { cn } from "@/lib/utils";
import { diaMesBR } from "@/lib/date-br";
import { formatarPreco, planoComAGente, planoNaFrase, planosParaOferecer, type PlanoCatalogo } from "@/lib/billing/plan-display";
import type { SubscriptionState } from "@/lib/billing/subscription-access";
import { estaNoFechado, trocaNoPainel } from "./plano-estado";

export type PlanoNaTela = PlanoCatalogo & { id: string };

export type PropsDoPlano = {
  /**
   * Três valores, não dois: "ainda não voltou" e "voltou com falha" pedem telas
   * diferentes. Tratar o primeiro como o segundo mostra "Não deu para carregar"
   * a quem só esperou meio segundo — e tratá-lo como sucesso afirma "sem plano"
   * a quem tem plano.
   */
  carga: "carregando" | "ok" | "erro";
  nome: string | null;
  codigo: string | null;
  /** Cruzado com o estado da assinatura, não lido do `plan_id`. */
  vigente: boolean;
  /** Frase do estado (`subscriptionNotice`): vale quando a assinatura não concede acesso, quando foi cancelada no portal e com boleto a compensar. */
  recado: string | null;
  renovaEm: string | null;
  /** De `subscriptionAccess`. Teste grátis, cancelamento no portal e boleto a compensar mudam a tela. */
  estado: SubscriptionState | null;
  /** Preço do plano: no teste, é o valor da 1ª cobrança. */
  precoCents: number | null;
  planos: readonly PlanoNaTela[];
  /** A consulta do catálogo é outra: pode falhar sozinha. */
  cargaDosPlanos: "carregando" | "ok" | "erro";
  assinando: string | null;
  abrindoPortal: boolean;
  erro: string | null;
  onAssinar: (codigo: string) => void;
  /** Abre a prévia da troca (`troca-de-plano.tsx`). */
  onTrocar: (codigo: string) => void;
  onPortal: () => void;
};

/**
 * A linha sob o nome: o que a assinatura diz, não o que o `plan_id` aponta.
 *
 * Teste nunca diz "Renova em" — o cliente acharia que já está pagando — e mostra
 * data e valor da 1ª cobrança, o aviso que as bandeiras exigem para teste com
 * cartão. Teste ou assinatura cancelados no portal terminam sem cobrar: a linha
 * é o recado, que diz exatamente isso, e nunca anuncia a cobrança. Boleto emitido
 * também é o recado: libera o plano, mas renovar é promessa de quem já pagou.
 */
function linhaDoEstado(
  estado: SubscriptionState | null,
  vigente: boolean,
  recado: string | null,
  renova: string | undefined,
  precoCents: number | null,
): string {
  if (estado === "trial_canceled") return recado ?? "Teste cancelado — termina sem cobrança.";
  if (estado === "canceling") return recado ?? "Assinatura cancelada — sem nova cobrança.";
  if (estado === "pending_payment") return recado ?? "Boleto emitido — seu acesso já está liberado.";
  if (estado === "trial") {
    if (!renova) return recado ?? "Teste grátis ativo.";
    // "/mês" como a faixa e o modal: "R$ 297" sozinho lê como cobrança única.
    const valor = precoCents ? ` de ${formatarPreco(precoCents)}/mês` : "";
    return `Teste grátis · 1ª cobrança${valor} em ${renova}`;
  }
  if (!vigente) return recado ?? "Assinatura sem cobrança em dia";
  return renova ? `Renova em ${renova}` : "Assinatura ativa";
}

/**
 * O plano como etiqueta de peça (spec 12.6).
 *
 * Os que ela assina sozinha viram linhas de romaneio, sem preço: o preço vive no
 * checkout. O fechado com a gente não tem checkout, então a linha dele traz o valor.
 */
export function AbaPlano({
  carga,
  nome,
  codigo,
  vigente,
  recado,
  renovaEm,
  estado,
  precoCents,
  planos,
  cargaDosPlanos,
  assinando,
  abrindoPortal,
  erro,
  onAssinar,
  onTrocar,
  onPortal,
}: PropsDoPlano) {
  const renova = diaMesBR(renovaEm);
  const emTeste = estado === "trial" || estado === "trial_canceled";
  const outros = planosParaOferecer(planos).filter((p) => p.code !== codigo);
  // Quem está no fechado com a gente também desce com a gente: o checkout recusaria a troca.
  const noFechado = estaNoFechado(codigo, vigente, estado);
  // Com assinatura viva o checkout recusaria: seriam duas cobrando.
  const troca = trocaNoPainel(codigo, estado);
  // Só com a lista na mão: o G sozinho pareceria o único plano que existe.
  const mostraFechado = !noFechado && cargaDosPlanos === "ok";

  if (carga === "carregando") {
    return (
      <div
        className="pn-skeleton h-40 rounded-[var(--radius-control)]"
        data-testid="painel-skeleton"
        role="status"
        aria-label="Carregando o plano"
      />
    );
  }

  if (carga === "erro") {
    return (
      <section className="pn-card rounded-[var(--radius-control)] p-6 lg:p-8" data-testid="configuracoes-plano">
        <p className="text-[14px] text-slate-600">
          Não deu para carregar o plano agora. Atualize a página em alguns instantes.
        </p>
      </section>
    );
  }

  return (
    <section data-testid="configuracoes-plano" className="space-y-6">
      {nome ? (
        <div className="pn-etiqueta-preco">
          <div className="flex flex-wrap items-center gap-3">
            <p className="pn-etiqueta-preco__nome text-[32px]">{nome}</p>
            <span className={cn("pn-chip", vigente ? "text-success-700" : "text-danger-700")}>
              {emTeste ? "Teste grátis" : vigente ? "Ativa" : "Inativa"}
            </span>
          </div>

          <p className="font-data mt-2 text-13 tabular-nums text-slate-600">
            {linhaDoEstado(estado, vigente, recado, renova, precoCents)}
          </p>

          {/* FREE nunca teve Stripe: sem o gate, o POST /api/billing/portal
              devolve 404 "Cliente Stripe nao encontrado" e o cliente ve erro
              tecnico num botao que a casca antiga nem mostrava. */}
          {codigo && codigo !== "FREE" && (
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onPortal}
              disabled={abrindoPortal}
              className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] border border-line-200 bg-paper-0 px-4 text-[14px] text-volt-950 disabled:opacity-50"
            >
              {abrindoPortal && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Gerenciar cobrança
            </button>
            {/* Teste ou assinatura já cancelados terminam sozinhos, sem cobrar: "cancelar"
                de novo confunde. Quem mudar de ideia reativa pelo portal, no botão acima. */}
            {estado !== "trial_canceled" && estado !== "canceling" && (
              <Link href="/painel/configuracoes/cancelar" className="text-13 text-slate-600 hover:text-danger-700">
                {estado === "trial" ? "Cancelar teste (sem cobrança)" : "Cancelar assinatura"}
              </Link>
            )}
          </div>
          )}
        </div>
      ) : (
        <div className="pn-etiqueta-preco">
          <p className="pn-etiqueta-preco__nome text-[32px]">Sem plano</p>
          <p className="mt-2 text-13 text-slate-600">Escolha um plano abaixo para liberar tudo.</p>
        </div>
      )}

      {(outros.length > 0 || mostraFechado) && (
        <div>
          <p className="font-data text-12 uppercase tracking-[0.06em] text-slate-600">
            {nome ? "Trocar de plano" : "Planos"}
          </p>
          <ul className="mt-2">
            {outros.map((p) => (
              <li
                key={p.id}
                className="flex min-h-12 items-center justify-between gap-4 border-b border-line-200 py-2 last:border-b-0"
              >
                <span className="font-data text-13 text-volt-950">{p.name}</span>
                {noFechado ? (
                  <FalarComAGirumo sobre={`o ${planoNaFrase(p.code, p.name)}`} mensagem={`Olá! Quero mudar para o ${planoNaFrase(p.code, p.name)}.`} />
                ) : (
                  <button
                    type="button"
                    onClick={() => (troca ? onTrocar(p.code) : onAssinar(p.code))}
                    disabled={assinando === p.code}
                    className="inline-flex h-10 items-center gap-2 text-13 text-cobalt-500 disabled:opacity-50"
                  >
                    {assinando === p.code && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {troca ? "Ver o que muda" : "Ver o que libera"}
                  </button>
                )}
              </li>
            ))}
            {mostraFechado && (
              <li className="py-3">
                <PlanoComAGente plano={planoComAGente(planos)} />
              </li>
            )}
          </ul>
        </div>
      )}

      {/* "Nenhum outro plano" é sobre a lista já filtrada, não sobre o catálogo
          inteiro — e só vale quando a consulta de planos respondeu: com ela fora
          do ar a lista chega vazia, e a frase seria mentira. */}
      {cargaDosPlanos === "ok" && outros.length === 0 && noFechado && (
        <p className="text-[14px] text-slate-600">Nenhum outro plano disponível agora.</p>
      )}

      {cargaDosPlanos === "erro" && (
        <div className="space-y-3">
          <p className="text-[14px] text-slate-600">Não deu para carregar os outros planos. Atualize a página.</p>
          {noFechado && <FalarComAGirumo sobre="trocar de plano" mensagem="Olá! Estou no plano G e quero trocar de plano." />}
        </div>
      )}

      {erro && (
        <p role="alert" className="text-13 text-danger-700">
          {erro}
        </p>
      )}
    </section>
  );
}
