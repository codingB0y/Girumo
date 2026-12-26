"use client";

/**
 * "Ganhe 7 dias grátis" — a oferta ao entrar no painel sem plano (spec 2026-10-03,
 * 4.7; mockup v4, tela 1).
 *
 * Só abre quando `/api/billing/trial` diz `elegivel`, e o checkout aplica o teste
 * sozinho: este modal escolhe o plano, não decide teste. O link do boleto é o
 * único jeito de pedir "sem teste".
 */

import { useCallback, useEffect, useState } from "react";

import { abrirCheckout } from "@/lib/billing/checkout-client";
import { formatarPreco, planoComAGente, planoNaFrase, planosParaOferecer, type PlanoCatalogo, type PlanoFechado } from "@/lib/billing/plan-display";
import { guardarPlano, lerPlanoGuardado, planoInicial } from "@/lib/billing/plano-escolhido";
import { datasDoTeste } from "@/lib/billing/trial-copy";

import { PlanoComAGente } from "../plano-com-a-gente";
import { useFocusTrap } from "../use-focus-trap";

interface TrialOfferProps {
  onClose: () => void;
}

const FOCO =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

export function TrialOffer({ onClose }: TrialOfferProps) {
  const [planos, setPlanos] = useState<PlanoCatalogo[]>([]);
  const [fechado, setFechado] = useState<PlanoFechado | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  // Qual botão levou ao Checkout: só ele mostra "Abrindo…".
  const [abrindo, setAbrindo] = useState<"teste" | "boleto" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // O foco entra no primeiro tabulável (o Fechar), fica preso no modal e volta a
  // quem abriu: aria-modal só promete isso, quem cumpre é a trava.
  const dialogoRef = useFocusTrap<HTMLDivElement>(true);
  const datas = datasDoTeste(new Date());

  useEffect(() => {
    fetch("/api/plans")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        const catalogo: PlanoCatalogo[] = Array.isArray(d) ? d : [];
        const lista = planosParaOferecer(catalogo);
        setFechado(planoComAGente(catalogo));
        setPlanos(lista);
        // O da letra com que ela chegou; sem isso, o do meio, como no mockup aprovado.
        setEscolhido(planoInicial(lista, lerPlanoGuardado()));
      })
      .catch(() => setPlanos([]))
      .finally(() => setCarregando(false));
  }, []);

  // A caminho do Stripe, fechar não cancela nada: a navegação já foi pedida e o
  // cliente cairia no Checkout depois de dizer "Agora não". Por isso Esc, fundo, ×
  // e "Agora não" ficam mudos enquanto `abrindo`.
  const fechar = abrindo ? undefined : onClose;

  // Só o Esc depende de `fechar`. O foco fica fora deste efeito: quem monta passa
  // uma arrow nova a cada render, e refocar aqui arrancaria o foco da escolha do
  // plano e o jogaria no Fechar.
  useEffect(() => {
    if (!fechar) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar();
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [fechar]);

  // Voltar do Stripe pelo botão Voltar restaura a página do bfcache com o estado de
  // antes da navegação: sem isto o modal ficaria em "Abrindo…", e mudo, para sempre.
  useEffect(() => {
    const aoVoltar = (e: PageTransitionEvent) => {
      if (e.persisted) setAbrindo(null);
    };
    window.addEventListener("pageshow", aoVoltar);
    return () => window.removeEventListener("pageshow", aoVoltar);
  }, []);

  const comecar = useCallback(
    async (botao: HTMLButtonElement, semTeste: boolean) => {
      // O botão que abre fica só `aria-disabled` (desabilitado, perderia o foco):
      // quem barra o segundo clique é esta guarda.
      if (!escolhido || abrindo) return;
      // O Safari não foca botão no clique: o foco ficaria no ×, que desabilita
      // agora, e cairia no <body>.
      botao.focus();
      setAbrindo(semTeste ? "boleto" : "teste");
      setErro(null);
      try {
        await abrirCheckout(escolhido, { semTeste });
      } catch (e) {
        // A mensagem é a do servidor (inclusive o 409 de quem já está em teste):
        // engolir deixaria o botão girar, parar, e a tela igual a antes do clique.
        setErro(e instanceof Error ? e.message : "Não foi possível abrir o checkout.");
        setAbrindo(null);
      }
    },
    [escolhido, abrindo],
  );

  const plano = planos.find((p) => p.code === escolhido) ?? null;
  // Montado desde o 1º render: região viva que nasce já com texto não é anunciada.
  // Depois de um erro fica calada — o alerta já fala, e "N planos" de novo seria ruído.
  const status = abrindo
    ? "Abrindo o checkout seguro…"
    : erro || carregando || planos.length === 0
      ? ""
      : `${planos.length} ${planos.length === 1 ? "plano carregado" : "planos carregados"}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-volt-950/70 p-4 sm:py-14"
      onClick={fechar}
    >
      <div
        ref={dialogoRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="oferta-teste-titulo"
        aria-describedby="oferta-teste-resumo"
        className="w-full max-w-3xl rounded-xl bg-paper-0 p-6 shadow-xl sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="oferta-teste-titulo" className="text-2xl font-bold text-volt-950">
              Ganhe 7 dias grátis no Girumo
            </h2>
            <p id="oferta-teste-resumo" className="mt-1 text-sm text-volt-950/70">
              Escolha o plano, cadastre o cartão e use por 7 dias. Hoje você não paga nada.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={abrindo !== null}
            aria-label="Fechar"
            className={`min-h-11 min-w-11 shrink-0 rounded-[var(--radius-control)] px-2 py-1 text-xl leading-none text-volt-950/50 transition-colors hover:text-volt-950 disabled:opacity-50 ${FOCO}`}
          >
            ×
          </button>
        </div>

        <p role="status" className="sr-only">
          {status}
        </p>

        {erro && (
          <p role="alert" className="mt-4 rounded-xl bg-alerta/10 px-4 py-3 text-sm text-alerta">
            {erro}
          </p>
        )}

        {/* Trocar o plano depois de "Começar" mudaria a 1ª cobrança na tela, mas o
            Stripe recebe o plano do clique: travado enquanto `abrindo`. */}
        <fieldset className="mt-5" disabled={abrindo !== null}>
          <legend className="sr-only">Plano</legend>
          {carregando && <p className="text-sm text-volt-950/60">Carregando planos…</p>}

          {!carregando && planos.length === 0 && (
            // Mesmo texto do PlanPaywall, e pelo mesmo motivo: a tela não sabe se o
            // catálogo falhou ou veio sem plano vendável (o banco de dev).
            <p className="text-sm text-volt-950/70">
              Não consegui listar os planos aqui. Abra{" "}
              <a className="font-medium underline" href="/painel/configuracoes?secao=plano">
                Configurações
              </a>{" "}
              pra escolher.
            </p>
          )}

          {planos.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {planos.map((p) => {
                const marcado = escolhido === p.code;
                return (
                  <label
                    key={p.code}
                    className={`block cursor-pointer rounded-xl border p-4 text-volt-950 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt-500 has-[:disabled]:cursor-default has-[:disabled]:opacity-60 ${
                      marcado ? "border-cobalt-500 ring-2 ring-cobalt-500" : "border-volt-950/[0.12]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="plano-teste"
                      value={p.code}
                      checked={marcado}
                      onChange={() => {
                        setEscolhido(p.code);
                        // Quem volta do checkout encontra o que tinha marcado.
                        guardarPlano(p.code);
                      }}
                      className="sr-only"
                    />
                    {/* O plano escolhido não pode ser só a cor da borda (WCAG 1.4.1): o
                        ponto do rádio marca a escolha também pela forma. */}
                    <span className="flex items-start justify-between gap-2">
                      <span className="block font-semibold">{p.name}</span>
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2 ${
                          marcado ? "border-cobalt-500" : "border-volt-950/50"
                        }`}
                      >
                        {marcado && <span className="size-2 rounded-full bg-cobalt-500" />}
                      </span>
                    </span>
                    <span className="font-data mt-1 block text-lg tabular-nums">
                      {formatarPreco(p.price_cents ?? 0)}
                      <span className="text-sm text-volt-950/60"> /mês</span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        {fechado && <PlanoComAGente plano={fechado} className="mt-3 rounded-xl border border-volt-950/[0.12] px-4 py-3" />}

        <ol
          aria-label="Como funciona a cobrança"
          className="mt-5 grid gap-3 rounded-xl bg-volt-950/[0.04] px-4 py-3 sm:grid-cols-3"
        >
          <li>
            <span className="font-data block text-sm font-semibold">Hoje</span>
            <span className="text-sm text-volt-950/70">R$ 0 · cartão cadastrado</span>
          </li>
          <li>
            <span className="font-data block text-sm font-semibold">{datas.aviso}</span>
            <span className="text-sm text-volt-950/70">te avisamos por e-mail</span>
          </li>
          <li>
            <span className="font-data block text-sm font-semibold">{datas.cobranca}</span>
            <span className="text-sm text-volt-950/70">
              1ª cobrança{plano ? `: ${formatarPreco(plano.price_cents ?? 0)}/mês` : ""}
            </span>
          </li>
        </ol>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          {/* Boleto não renova sozinho: quem não tem cartão assina sem teste (spec 2). */}
          {/* Quem abre o Checkout fica focável (`aria-disabled`, sem esmaecer): com
              `disabled` o foco caía no <body> e o "Abrindo…" nunca era lido. */}
          <button
            type="button"
            onClick={(e) => void comecar(e.currentTarget, true)}
            disabled={(abrindo !== null && abrindo !== "boleto") || !escolhido}
            aria-disabled={abrindo === "boleto" || undefined}
            className={`min-h-11 rounded-[var(--radius-control)] text-sm font-medium text-cobalt-700 underline disabled:opacity-50 ${FOCO}`}
          >
            {abrindo === "boleto" ? "Abrindo…" : "Prefere boleto? Assine sem teste grátis"}
          </button>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={abrindo !== null}
              className={`min-h-11 rounded-[var(--radius-control)] border border-volt-950/[0.12] px-4 text-sm font-semibold text-volt-950 disabled:opacity-50 ${FOCO}`}
            >
              Agora não
            </button>
            <button
              type="button"
              onClick={(e) => void comecar(e.currentTarget, false)}
              disabled={(abrindo !== null && abrindo !== "teste") || !escolhido}
              aria-disabled={abrindo === "teste" || undefined}
              className={`min-h-11 rounded-[var(--radius-control)] bg-cobalt-500 px-5 text-sm font-semibold text-white transition-colors duration-[var(--duration-micro)] hover:bg-cobalt-700 disabled:opacity-50 ${FOCO}`}
            >
              {abrindo === "teste" ? "Abrindo…" : `Começar 7 dias grátis${plano ? ` no ${planoNaFrase(plano.code, plano.name)}` : ""}`}
            </button>
          </div>
        </div>

        <p className="mt-4 text-xs text-volt-950/60">
          Cancele antes de {datas.cobranca} em Configurações › Plano e não paga nada. Um teste por conta e por cartão.
        </p>
      </div>
    </div>
  );
}
