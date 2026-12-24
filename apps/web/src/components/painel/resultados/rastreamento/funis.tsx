"use client";

import React, { useState } from "react";

import { MAX_FUNIS, MAX_PAGINAS_DO_FUNIL, type AjustesDaJornada, type FunilProprio } from "@/lib/jornada/ajustes";
import { chaveDoFunilNovo } from "@/lib/jornada/tela-rastreamento";
import { cn } from "@/lib/utils";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Aviso, CAMPO, Cartao, gravar, PRINCIPAL, useAtrasado, useLeitura, type Recado } from "./comum";
import { ehPaginas, urlDasPaginas } from "./paginas";

export function FunisProprios({ ajustes, aoSalvar }: { ajustes: AjustesDaJornada; aoSalvar: (a: AjustesDaJornada) => void }) {
  const [editando, setEditando] = useState<FunilProprio | "novo" | null>(null);
  const [recado, setRecado] = useState<Recado>(null);
  const { funis, podeMudar } = ajustes;

  /** A lista é relida antes: outra aba ou outra pessoa pode ter criado um funil. */
  async function salvar(muda: (atuais: FunilProprio[]) => FunilProprio[]) {
    const agora = await fetch("/api/jornada/ajustes", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<AjustesDaJornada>) : null))
      .catch(() => null);
    if (!agora || !Array.isArray(agora.funis)) return setRecado({ erro: true, texto: "Não deu para salvar. Tente de novo." });
    const r = await gravar("/api/jornada/ajustes", { funis: muda(agora.funis) });
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    setRecado({ erro: false, texto: "Salvo." });
    setEditando(null);
    aoSalvar(r.corpo as AjustesDaJornada);
  }

  return (
    <Cartao titulo="Seus funis" ajuda={`Junte páginas num funil só seu, como uma data comemorativa. Até ${MAX_FUNIS}.`}>
      {funis.length === 0 ? (
        <p className="text-15 text-slate-600">Nenhum funil próprio ainda.</p>
      ) : (
        <ul>
          {funis.map((f) => (
            <li key={f.chave} className="flex flex-wrap items-center justify-between gap-2 border-b border-line-200 py-2 last:border-b-0">
              <span className="text-15 text-volt-950">
                {f.nome} <span className={AJUDA}>({f.paginas.length} {f.paginas.length === 1 ? "página" : "páginas"})</span>
              </span>
              {podeMudar && (
                <span className="flex gap-2">
                  <button type="button" aria-label={`Editar o funil ${f.nome}`} onClick={() => setEditando(f)} className={cn(BOTAO, "text-13")}>
                    Editar
                  </button>
                  <button
                    type="button"
                    aria-label={`Apagar o funil ${f.nome}`}
                    onClick={() => window.confirm(`Apagar o funil ${f.nome}?`) && void salvar((atuais) => atuais.filter((x) => x.chave !== f.chave))}
                    className={cn(BOTAO, "text-13")}
                  >
                    Apagar
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <Aviso recado={recado} />
      {podeMudar && !editando && funis.length < MAX_FUNIS && (
        <button type="button" onClick={() => setEditando("novo")} className={BOTAO}>
          Criar funil
        </button>
      )}
      {podeMudar && editando && (
        <Editor
          key={editando === "novo" ? "novo" : editando.chave}
          inicial={editando === "novo" ? null : editando}
          aoCancelar={() => setEditando(null)}
          aoGuardar={(nome, paginas) => {
            const chaveAtual = editando === "novo" ? null : editando.chave;
            void salvar((atuais) => {
              const chave = chaveAtual ?? chaveDoFunilNovo(nome, atuais.map((f) => f.chave));
              const funil = { chave, nome, paginas };
              return atuais.some((f) => f.chave === chave) ? atuais.map((f) => (f.chave === chave ? funil : f)) : [...atuais, funil];
            });
          }}
        />
      )}
    </Cartao>
  );
}

function Editor({
  inicial, aoGuardar, aoCancelar,
}: {
  inicial: FunilProprio | null;
  aoGuardar: (nome: string, paginas: string[]) => void;
  aoCancelar: () => void;
}) {
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const [marcadas, setMarcadas] = useState<string[]>(inicial?.paginas ?? []);
  const [q, setQ] = useState("");
  const achadas = useLeitura(urlDasPaginas(useAtrasado(q), false, 0), ehPaginas);
  const cheio = marcadas.length >= MAX_PAGINAS_DO_FUNIL;
  // As já marcadas ficam à vista mesmo quando a busca não as traz.
  const enderecos = [...new Set([...marcadas, ...(achadas.dados?.paginas.map((p) => p.host + p.caminho) ?? [])])];
  const pronto = nome.trim().length > 0 && marcadas.length > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (pronto) aoGuardar(nome.trim(), marcadas);
      }}
      className="space-y-2 border-t border-line-200 pt-3"
    >
      <input aria-label="Nome do funil" placeholder="Nome do funil" maxLength={40} value={nome} onChange={(e) => setNome(e.target.value)} className={CAMPO} />
      <input type="search" aria-label="Buscar página para o funil" placeholder="Buscar página" value={q} onChange={(e) => setQ(e.target.value)} className={CAMPO} />
      {achadas.falhou && <p role="alert" className="text-13 text-danger-700">Não deu para carregar as páginas.</p>}
      <ul className="max-h-56 overflow-y-auto">
        {enderecos.map((e) => (
          <li key={e}>
            <label className="flex min-h-11 items-center gap-2 text-13 text-volt-950">
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0"
                checked={marcadas.includes(e)}
                disabled={cheio && !marcadas.includes(e)}
                onChange={(ev) => setMarcadas(ev.target.checked ? [...marcadas, e] : marcadas.filter((m) => m !== e))}
              />
              <span className="font-data min-w-0 break-all">{e}</span>
            </label>
          </li>
        ))}
      </ul>
      {cheio && <p role="status" className={AJUDA}>Um funil vai até {MAX_PAGINAS_DO_FUNIL} páginas. Desmarque uma para escolher outra.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!pronto} className={PRINCIPAL}>
          Salvar funil
        </button>
        <button type="button" onClick={aoCancelar} className={BOTAO}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
