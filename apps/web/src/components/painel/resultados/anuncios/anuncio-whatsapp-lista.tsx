"use client";

import React, { useRef, useState } from "react";

import { mensagemComCodigo, type CodigoComVendas } from "@/lib/jornada/anuncio-codigo";
import { contagem, custo } from "@/lib/resultados/anuncios-tela";

import { FormularioDeEditar, type MudancaDoCodigo } from "./anuncio-whatsapp-formulario";
import { Copiar, FOCO, MensagemParaOAnuncio, NOME_DA_PLATAFORMA, SECUNDARIO } from "./anuncio-whatsapp-pecas";

export type AcoesDoCodigo = {
  /** Devolvem o erro, ou `null` quando deu certo. */
  mudar: (codigo: string, mudanca: MudancaDoCodigo) => Promise<string | null>;
  arquivar: (codigo: string, arquivado: boolean) => Promise<string | null>;
};

function Vendas({ rotulo, vendas, valor }: { rotulo: string; vendas: number; valor: number }) {
  return (
    <div className="flex min-w-0 flex-wrap gap-x-1.5">
      <dt className="text-slate-600">{rotulo}:</dt>
      <dd className="tabular-nums text-volt-950">
        {contagem(vendas, "venda", "vendas")} · {custo(valor)}
      </dd>
    </div>
  );
}

function Item({ codigo: c, acoes }: { codigo: CodigoComVendas; acoes: AcoesDoCodigo }) {
  const [editando, setEditando] = useState(false);
  const [erro, setErro] = useState("");
  const ocupado = useRef(false);
  const editar = useRef<HTMLButtonElement>(null);
  const arquivado = c.archived_at !== null;

  async function arquivar() {
    if (ocupado.current) return;
    ocupado.current = true;
    setErro("");
    const falha = await acoes.arquivar(c.code, !arquivado);
    ocupado.current = false;
    if (falha) setErro(falha);
  }

  function fechar() {
    setEditando(false);
    // O formulário sai da tela: o foco volta para o botão que o abriu.
    requestAnimationFrame(() => editar.current?.focus());
  }

  return (
    <li data-testid={`codigo-${c.code}`} className="grid min-w-0 gap-2 rounded-lg border border-line-200 px-3.5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="text-15 font-semibold text-volt-950">{c.campaign}</p>
          <p className="text-13 text-slate-600">
            {NOME_DA_PLATAFORMA[c.platform]}
            {c.adset ? ` · ${c.adset}` : ""} · {c.ad ?? "sem nome de anúncio"}
          </p>
        </div>
        <p className="flex items-center gap-2">
          {arquivado && <span className="rounded-md bg-canvas-100 px-2 py-0.5 text-13 text-slate-600">Arquivado</span>}
          <span className="font-data text-20 font-bold text-volt-950">{c.code}</span>
        </p>
      </div>
      <dl className="grid gap-x-5 gap-y-0.5 text-13 sm:grid-cols-2">
        <Vendas rotulo="30 dias" vendas={c.vendas30} valor={c.valor30} />
        <Vendas rotulo="90 dias" vendas={c.vendas90} valor={c.valor90} />
      </dl>
      <div className="flex flex-wrap gap-2">
        <Copiar texto={mensagemComCodigo(c.message, c.code)} rotulo="Copiar" descricao={`Copiar a mensagem com o código ${c.code}`} />
        <button ref={editar} type="button" aria-expanded={editando} onClick={() => setEditando((v) => !v)} className={SECUNDARIO}>
          Editar
        </button>
        <button type="button" onClick={() => void arquivar()} className={SECUNDARIO}>
          {arquivado ? "Desarquivar" : "Arquivar"}
        </button>
      </div>
      <p role="alert" className="text-13 font-medium text-danger-700 empty:hidden">{erro}</p>
      {editando ? (
        <FormularioDeEditar codigo={c} aoSalvar={(mudanca) => acoes.mudar(c.code, mudanca)} aoFechar={fechar} />
      ) : (
        <details className="min-w-0">
          <summary className={`flex min-h-11 cursor-pointer items-center text-13 font-semibold text-cobalt-500 ${FOCO}`}>
            Ver a mensagem e onde colar
          </summary>
          <MensagemParaOAnuncio plataforma={c.platform} mensagem={c.message} codigo={c.code} />
        </details>
      )}
    </li>
  );
}

export function ListaDosCodigos({ codigos, acoes }: { codigos: CodigoComVendas[]; acoes: AcoesDoCodigo }) {
  const ativos = codigos.filter((c) => c.archived_at === null);
  const arquivados = codigos.filter((c) => c.archived_at !== null);
  return (
    <>
      {ativos.length > 0 && (
        <ul aria-label="Códigos de anúncio" className="grid min-w-0 gap-2.5">
          {ativos.map((c) => (
            <Item key={c.code} codigo={c} acoes={acoes} />
          ))}
        </ul>
      )}
      {arquivados.length > 0 && (
        <div className="grid min-w-0 gap-2">
          <h3 className="text-15 font-semibold text-volt-950">Arquivados</h3>
          <p className="text-13 text-slate-600">Código arquivado continua valendo: a venda que chegar com ele ainda é contada.</p>
          <ul aria-label="Códigos arquivados" className="grid min-w-0 gap-2.5">
            {arquivados.map((c) => (
              <Item key={c.code} codigo={c} acoes={acoes} />
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
