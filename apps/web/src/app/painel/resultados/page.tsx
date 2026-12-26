"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { TelaDeResultados } from "@/components/painel/resultados/tela-de-resultados";
import { useJornada } from "@/components/painel/resultados/use-jornada";
import { buscar, buscarLista } from "@/lib/painel/carregar";
import type { carregarContagemDeLeads } from "@/lib/painel/inicio-carga";
import type { Group } from "@/lib/mock-data";
import { ehVendasDaLoja, type VendasDaLoja } from "@/lib/painel/resultados";
import type { Carga } from "@/lib/painel/types";

// Só a loja com a Jornada ligada baixa o funil (e o zod que vem com ele).
const FunilDaLoja = dynamic(
  () => import("@/components/painel/resultados/funil/funil-da-loja").then((m) => m.FunilDaLoja),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-label="Carregando o funil" className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 lg:py-8">
        <div className="pn-skeleton h-96 rounded-xl" />
      </div>
    ),
  },
);

type Campanha = { id: string; name: string; groupIds: string[]; slug?: string; createdAt: string };
type TrackedLink = { campaignName?: string; clicks: number };
type ContagemDeLeads = Awaited<ReturnType<typeof carregarContagemDeLeads>>;
type Order = { id: string; value: number; group_name?: string | null };

function ehContagemDeLeads(corpo: unknown): corpo is ContagemDeLeads {
  const c = corpo as Partial<ContagemDeLeads> | null;
  return typeof c?.total === "number" && typeof c.clientes === "number";
}

export default function PainelResultados() {
  const { estado: jornada, perguntarDeNovo } = useJornada();
  const [campanhas, setCampanhas] = useState<Campanha[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [links, setLinks] = useState<TrackedLink[]>([]);
  const [contagem, setContagem] = useState<ContagemDeLeads>({ total: 0, clientes: 0, novos: 0, ativos: 0 });
  const [orders, setOrders] = useState<Order[]>([]);
  const [vendas, setVendas] = useState<VendasDaLoja>({ total: 0, vendas: 0, campanhas: [] });
  const [cargaDasCampanhas, setCargaDasCampanhas] = useState<Carga>("carregando");
  const [cargaDosGrupos, setCargaDosGrupos] = useState<Carga>("carregando");
  const [cargaDosLinks, setCargaDosLinks] = useState<Carga>("carregando");
  const [cargaDosLeads, setCargaDosLeads] = useState<Carga>("carregando");
  const [cargaDosPedidos, setCargaDosPedidos] = useState<Carga>("carregando");
  const [cargaDasVendas, setCargaDasVendas] = useState<Carga>("carregando");

  /**
   * Uma carga por rota. Antes as consultas caíam num `.catch(() => [])`
   * e o erro virava lista vazia — uma falha em /api/orders imprimia
   * "R$ 0,00" em Vendas desde o início, com cara de caixa fechado.
   */
  const carregar = useCallback(() => {
    void buscarLista<Campanha>("/api/campanhas", setCampanhas, setCargaDasCampanhas);
    void buscarLista<Group>("/api/groups", setGroups, setCargaDosGrupos);
    void buscarLista<TrackedLink>("/api/links", setLinks, setCargaDosLinks);
    // Contados no servidor: a lista de /api/leads para em 1000 linhas, e contar
    // ela aqui subcontava a loja grande.
    void buscar("/api/leads/contagem", ehContagemDeLeads, setContagem, setCargaDosLeads);
    void buscarLista<Order>("/api/orders", setOrders, setCargaDosPedidos);
    // Somadas no banco, pelo mesmo motivo dos leads.
    void buscar("/api/resultados/vendas", ehVendasDaLoja, setVendas, setCargaDasVendas);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const totalClicks = useMemo(() => links.reduce((a, l) => a + (l.clicks ?? 0), 0), [links]);

  // PR 11 da Vitrine Aberta: o quadro de giz do balcão. Cada número sabe de
  // qual consulta veio, e quem não respondeu mostra travessão em vez de zero.
  return (
    <TelaDeResultados
      jornada={jornada}
      vitrine={{
        links: { cliques: totalClicks, carga: cargaDosLinks },
        grupos: { lista: groups, carga: cargaDosGrupos },
        leads: { entradas: contagem.total, clientes: contagem.clientes, carga: cargaDosLeads },
        pedidos: { lista: orders, carga: cargaDosPedidos },
        vendas: { dados: vendas, carga: cargaDasVendas },
        campanhas: { lista: campanhas, carga: cargaDasCampanhas },
        aoTentarDeNovo: () => {
          carregar();
          perguntarDeNovo();
        },
      }}
      funil={(temVisita, visaoGeral) => (
        <FunilDaLoja temVisita={temVisita}>{visaoGeral}</FunilDaLoja>
      )}
    />
  );
}
