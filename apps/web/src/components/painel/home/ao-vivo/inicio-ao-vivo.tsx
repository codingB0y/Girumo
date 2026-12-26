"use client";

import { useCallback, useState } from "react";
import { CelebrationModal } from "@/components/painel/celebration-modal";
import { ActivationChecklist } from "@/components/painel/home/activation-checklist";
import { AvisoParcial, BannerDesconectado, useAtivacaoNoInicio } from "@/components/painel/home/avisos";
import type { Campanha, Disparo, Order, Schedule, TenantSettings, TrackedLink } from "@/components/painel/home/types";
import { LinhaDaMontagem } from "@/components/painel/montagem/linha-da-montagem";
import type { Group } from "@/lib/mock-data";
import type { Activation } from "@/lib/onboarding-steps";
import type { AtividadeDaCampanha } from "@/lib/painel/atividade";
import { abaDaUrl, abaInicial, buscaComAba, contadoresDasAbas, type Aba } from "@/lib/painel/ao-vivo/abas";
import { estaSaindo } from "@/lib/painel/ao-vivo/postando";
import { postDaTabela } from "@/lib/painel/entrega";
import { cn } from "@/lib/utils";
import { AbasDoCelular } from "./abas-do-celular";
import { EntradasESaidas } from "./entradas-e-saidas";
import { FaixaDeStatus } from "./faixa-de-status";
import { MapaDosGrupos } from "./mapa-dos-grupos";
import { PostandoAgora } from "./postando-agora";
import { useRecarga } from "./use-recarga";

const RECARGA_MS = 60_000;
const RELOGIO_MS = 30_000;

type Props = {
  groups: Group[];
  campanhas: Campanha[];
  links: TrackedLink[];
  leadCount: number;
  orders: Order[];
  disparos: Disparo[];
  schedules: Schedule[];
  disparosOk: boolean;
  schedulesOk: boolean;
  settings: TenantSettings;
  settingsOk: boolean;
  ordersOk: boolean;
  linksOk: boolean;
  isConnected: boolean;
  partial: boolean;
  activation: Activation;
  atividade: AtividadeDaCampanha | null;
  onAtualizar: () => void;
  /** Settings recém-salvas (a meta do mês) entram no estado da tela sem refazer a carga. */
  onSettingsSaved: (settings: TenantSettings) => void;
  onDismissOnboarding: () => void;
  onOnboardingComplete: () => void;
};

/**
 * Início "Ao vivo" (spec 2026-10-02, mockup F): a sala de controle da loja.
 * PR 1 a faixa, PR 2 o mapa, PR 3 o gráfico, PR 4 o postando agora, PR 6 o celular (faixa rolável e abas), PR 7 a tela padrão de /painel
 * (com o editor da meta na faixa). A coluna da Oferta Relâmpago (PR 5) saiu com o módulo em 20/12/2026.
 */
export function InicioAoVivo({
  groups,
  campanhas,
  links,
  leadCount,
  orders,
  disparos,
  schedules,
  disparosOk,
  schedulesOk,
  settings,
  settingsOk,
  ordersOk,
  linksOk,
  isConnected,
  partial,
  activation,
  atividade,
  onAtualizar,
  onSettingsSaved,
  onDismissOnboarding,
  onOnboardingComplete,
}: Props) {
  // Relógio próprio: a hora da faixa e o "atualizado há" andam mesmo quando a recarga falha ou não traz nada novo.
  const [agora, setAgora] = useState(() => new Date());
  const tick = useCallback(() => setAgora(new Date()), []);
  useRecarga(tick, RELOGIO_MS);
  useAtivacaoNoInicio({ activation, settings, settingsOk, onOnboardingComplete });
  useRecarga(onAtualizar, RECARGA_MS);
  const postAtual = postDaTabela(disparos, agora);
  const postSaindo = postAtual !== null && estaSaindo(postAtual, null);
  // A tela só monta depois do skeleton, então a URL já existe; ?aba= inválido cai na regra da aba inicial.
  const [aba, setAba] = useState<Aba>(
    () =>
      (typeof window === "undefined" ? null : abaDaUrl(new URLSearchParams(window.location.search).get("aba"))) ??
      abaInicial({ postSaindo }),
  );
  const escolherAba = (nova: Aba) => {
    setAba(nova);
    // Sem navegação nem recarga: só a barra de endereço acompanha, deixando chaves sem valor (o `?ao-vivo` de links antigos) nuas, sem "=".
    window.history.replaceState(null, "", `${window.location.pathname}${buscaComAba(window.location.search, nova)}`);
  };
  // Abaixo de 768 px só a aba escolhida aparece; de 768 px para cima as duas ficam juntas (a lista de abas some).
  const painel = (a: Aba) => (a === aba ? "" : "max-md:hidden");
  const mostrarChecklist = settingsOk && settings.onboardingDismissedAt == null && !activation.complete;

  return (
    <div data-testid="inicio-ao-vivo" className="space-y-6 px-4 py-5 lg:px-8 lg:py-6">
      <CelebrationModal groups={groups} contacts={leadCount} monthlyGoal={settings.monthlyGoalContacts} />
      <h1 className="sr-only">Início ao vivo</h1>
      {!isConnected && <BannerDesconectado />}
      {partial && <AvisoParcial />}
      <LinhaDaMontagem />
      {mostrarChecklist && <ActivationChecklist activation={activation} onDismiss={onDismissOnboarding} />}
      <FaixaDeStatus
        atividade={atividade}
        campanhas={campanhas}
        links={links}
        orders={orders}
        metaDoMes={settings.monthlyGoalRevenue}
        agora={agora}
        ordersOk={ordersOk}
        linksOk={linksOk}
        settingsOk={settingsOk}
        onMetaSalva={(valor) => onSettingsSaved({ ...settings, monthlyGoalRevenue: valor })}
        onAtualizar={onAtualizar}
      />
      <AbasDoCelular
        aba={aba}
        onEscolher={escolherAba}
        contadores={contadoresDasAbas({
          post: postAtual ? { entregues: postAtual.sent, total: postAtual.total, saindo: postSaindo } : null,
          grupos: groups.length,
        })}
      />
      {/*
        Duas colunas a partir de 1280 px (Postando | mapa + gráfico); abaixo disso, empilhado.
        Abaixo de 768 px só o painel da aba escolhida aparece.
      */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 min-[80rem]:grid-cols-[340px_minmax(0,1fr)] min-[80rem]:items-start">
        <div
          id="painel-postando"
          role="tabpanel"
          aria-labelledby="aba-postando"
          className={cn("min-w-0", painel("postando"))}
        >
          <PostandoAgora
            posts={disparos}
            agendamentos={schedules}
            agora={agora}
            disparosOk={disparosOk}
            schedulesOk={schedulesOk}
          />
        </div>
        <div
          id="painel-grupos"
          role="tabpanel"
          aria-labelledby="aba-grupos"
          className={cn("min-w-0 space-y-6 max-md:space-y-2", painel("grupos"))}
        >
          <MapaDosGrupos grupos={groups} campanhas={campanhas} atividade={atividade} />
          <EntradasESaidas atividade={atividade} posts={disparos} />
        </div>
      </div>
    </div>
  );
}
