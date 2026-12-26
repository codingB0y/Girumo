"use client";

import React from "react";
import Link from "next/link";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { useRole } from "@/components/painel/role-provider";
import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import type { ResumoDasConversoes } from "@/lib/jornada/conversoes/painel";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { faixaDoConsentimento } from "@/lib/jornada/publicos/tela";
import { hasPermission } from "@/lib/permissions";

import { useLeitura } from "../rastreamento/comum";
import { SecoesDoResultados } from "../secoes-do-resultados";
import { AvisosDeVenda } from "./avisos";
import { PublicosForaDoPlano } from "./fora-do-plano";
import { PublicosProntos } from "./lista";

const ehPublicos = (v: unknown): v is PublicosDaLoja => Array.isArray((v as Partial<PublicosDaLoja> | null)?.publicos);
const ehAjustes = (v: unknown): v is AjustesDaJornada => !!(v as Partial<AjustesDaJornada> | null)?.aviso;
const ehResumo = (v: unknown): v is ResumoDasConversoes => {
  const r = v as Partial<ResumoDasConversoes> | null;
  return Array.isArray(r?.avisos) && !!r.google;
};

function Esperando({ o, altura }: { o: string; altura: string }) {
  return <div role="status" aria-label={`Carregando ${o}`} className={`pn-skeleton rounded-xl ${altura}`} />;
}

/** Cada bloco lê a sua rota: a falha de um não apaga os outros. */
export function PublicosDaTela() {
  const publicos = useLeitura("/api/jornada/publicos", ehPublicos);
  const ajustes = useLeitura("/api/jornada/ajustes", ehAjustes);
  const resumo = useLeitura("/api/jornada/conversoes", ehResumo);
  const podeMudar = publicos.dados?.podeMudar ?? ajustes.dados?.podeMudar;
  const { role } = useRole();

  return (
    <div className="mx-auto max-w-[1100px] space-y-5 px-4 py-6 sm:px-8 lg:py-8">
      <div>
        <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Resultados</h1>
        <p className="mt-1 text-15 text-slate-600">
          Listas que se atualizam sozinhas todo dia e as vendas que a Girumo avisa para a Meta e para o Google.
        </p>
      </div>
      <div className="border-b border-line-200">
        <SecoesDoResultados atual="publicos" jornada />
      </div>

      {podeMudar === false && (
        <p role="status" className="pn-aviso rounded-[var(--radius-control)] px-4 py-3">
          Você pode ver tudo aqui. Só o dono ou a administração pode mudar.
        </p>
      )}

      {ajustes.falhou ? (
        <ErroDeCarga titulo="Não deu para ler o aviso de cookies." aoTentarDeNovo={ajustes.carregar} />
      ) : ajustes.dados ? (
        <div className="rounded-xl border border-line-200 bg-porta-ativa px-4 py-3 text-13 text-volt-950">
          <p>{faixaDoConsentimento(ajustes.dados.aviso)}</p>
          <Link href="/painel/resultados/rastreamento" className="inline-flex min-h-11 items-center font-semibold text-cobalt-700 underline sm:min-h-9">
            Ver o aviso de cookies
          </Link>
        </div>
      ) : (
        <Esperando o="o aviso de cookies" altura="h-20" />
      )}

      {publicos.falhou ? (
        <ErroDeCarga titulo="Não deu para carregar os públicos." aoTentarDeNovo={publicos.carregar} />
      ) : publicos.dados?.foraDoPlano ? (
        <PublicosForaDoPlano dados={publicos.dados} podePedir={role !== null && hasPermission(role, "billing:view")} aoMudar={publicos.trocar} recarregar={publicos.carregar} />
      ) : publicos.dados ? (
        <PublicosProntos
          dados={publicos.dados}
          aviso={ajustes.dados?.aviso ?? null}
          google={resumo.dados?.google ?? null}
          aoMudar={publicos.trocar}
          aoMudarAjustes={ajustes.carregar}
          recarregar={publicos.carregar}
        />
      ) : (
        <Esperando o="os públicos" altura="h-96" />
      )}

      {resumo.falhou ? (
        <ErroDeCarga titulo="Não deu para carregar os avisos de venda." aoTentarDeNovo={resumo.carregar} />
      ) : resumo.dados ? (
        <AvisosDeVenda resumo={resumo.dados} ajustes={ajustes.dados} aoMudar={() => { ajustes.carregar(); resumo.carregar(); }} />
      ) : (
        <Esperando o="os avisos de venda" altura="h-72" />
      )}
    </div>
  );
}
