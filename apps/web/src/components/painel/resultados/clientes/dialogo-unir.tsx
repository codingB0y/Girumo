"use client";

import { useEffect, useRef, useState } from "react";

import { Folha } from "@/components/painel/folha";
import { BOTAO, CARTAO } from "@/components/painel/resultados/funil/alternar";
import { CLASSE_DO_CAMPO, CLASSE_DO_ROTULO } from "@/components/painel/vendas/itens-da-venda";
import { dayBROf, diaMesBR } from "@/lib/date-br";
import type { FichaDaPessoa, PessoaNaLista } from "@/lib/jornada/pessoas";
import { AVISO_DE_UNIR, nomeDaPessoa, resumoDaPessoa } from "@/lib/jornada/tela-clientes";
import { mensagemDeErro } from "@/lib/painel/vendas";
import { formatPhoneBR } from "@/lib/phone";
import { contagem } from "@/lib/resultados/anuncios-tela";
import { cn } from "@/lib/utils";

import { lerFichaDaRota } from "./use-ficha";
import { buscarPessoas } from "./use-pessoas";

const ESPERA_MS = 300;
const FALHA = "Não deu para unir as duas.";

function Lado({ titulo, ficha }: { titulo: string; ficha: FichaDaPessoa }) {
  const pagos = ficha.pedidos.filter((p) => p.situacao === "paga").length;
  const visitas = ficha.visitas.filter((v) => v.medida).length;
  const total = resumoDaPessoa(ficha).comprou.valor;
  const desde = dayBROf(ficha.desde);
  const linhas: [string, string][] = [
    ["Telefone", formatPhoneBR(ficha.telefone) ?? "Sem telefone"],
    ["Desde", desde ? `${diaMesBR(ficha.desde)}/${desde.slice(0, 4)}` : "—"],
    ["Visitas", String(visitas)],
    ["Pedidos pagos", String(pagos)],
    ["Total", pagos ? total : "—"],
  ];
  return (
    <section aria-label={titulo} className={cn(CARTAO, "min-w-0 p-3")}>
      <p className="text-12 text-slate-600">{titulo}</p>
      <h3 className="break-words text-15 font-semibold text-volt-950">
        {nomeDaPessoa({ nome: ficha.nome, telefone: ficha.telefone, codigo: ficha.codigos[0] ?? null })}
      </h3>
      <dl className="mt-1 text-13">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex flex-wrap justify-between gap-x-2">
            <dt className="text-slate-600">{rotulo}</dt>
            <dd className="break-words text-volt-950">{valor}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function DialogoDeUnir({
  ficha, aoFechar, aoUnir,
}: {
  ficha: FichaDaPessoa;
  aoFechar: () => void;
  aoUnir: (id: string) => void;
}) {
  const [texto, setTexto] = useState("");
  const [achadas, setAchadas] = useState<PessoaNaLista[] | null>(null);
  const [outra, setOutra] = useState<FichaDaPessoa | null>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const busca = useRef(0);
  const escolha = useRef(0);

  useEffect(() => {
    const esta = ++busca.current;
    setAchadas(null);
    const q = texto.trim();
    if (!q) return;
    const espera = setTimeout(() => {
      void buscarPessoas({ q, limite: 10 }).then((r) => {
        if (esta !== busca.current) return;
        if (!("pessoas" in r)) return setErro(r.mensagem ?? "Não deu para buscar agora.");
        setErro("");
        setAchadas(r.pessoas.filter((p) => !p.anonima && p.id !== ficha.id));
      });
    }, ESPERA_MS);
    return () => clearTimeout(espera);
  }, [texto, ficha.id]);

  async function escolher(id: string) {
    const esta = ++escolha.current;
    setErro("");
    const lido = await lerFichaDaRota(id);
    if (esta !== escolha.current) return;
    // A busca pode trazer a mesma pessoa por outro id, de antes de uma união.
    if ("ficha" in lido && lido.ficha.id !== ficha.id) setOutra(lido.ficha);
    else setErro("Não deu para abrir essa pessoa.");
  }

  async function unir() {
    if (!outra || enviando) return;
    setEnviando(true);
    setErro("");
    try {
      const r = await fetch(`/api/jornada/pessoas/${ficha.id}/unir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ com: outra.id }),
      });
      const corpo = (await r.json().catch(() => null)) as { id?: unknown } | null;
      if (r.ok && typeof corpo?.id === "string") return aoUnir(corpo.id);
      setErro(mensagemDeErro(corpo, FALHA));
    } catch {
      setErro(FALHA);
    }
    setEnviando(false);
  }

  return (
    <Folha aberta aoFechar={aoFechar} titulo="Unir com outra pessoa" testId="dialogo-unir" emQualquerLargura fundoFecha={false}>
      <div className="space-y-3 pb-4">
        {!outra ? (
          <>
            <div>
              <label htmlFor="unir-busca" className={CLASSE_DO_ROTULO}>Com quem unir?</label>
              <input
                id="unir-busca"
                type="search"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                autoComplete="off"
                placeholder="Nome, telefone inteiro ou código da visita"
                className={CLASSE_DO_CAMPO}
              />
            </div>
            <p role="status" className="text-13 text-slate-600">
              {achadas === null ? "" : achadas.length === 0 ? "Ninguém encontrado." : contagem(achadas.length, "pessoa encontrada", "pessoas encontradas")}
            </p>
            {achadas && achadas.length > 0 && (
              <ul className={cn(CARTAO, "divide-y divide-line-200")}>
                {achadas.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => void escolher(p.id)}
                      className="flex min-h-11 w-full flex-col px-3 py-2 text-left hover:bg-hover-ficha focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cobalt-500"
                    >
                      <span className="break-words text-15 font-semibold text-volt-950">{nomeDaPessoa(p)}</span>
                      <span className="text-12 text-slate-600">{formatPhoneBR(p.telefone) ?? p.codigo}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Lado titulo="Esta pessoa" ficha={ficha} />
              <Lado titulo="Vai ser unida" ficha={outra} />
            </div>
            <p className="text-15 text-volt-950">{AVISO_DE_UNIR}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-disabled={enviando} onClick={() => void unir()} className={cn(BOTAO, "!bg-volt-950 !text-paper-0 aria-disabled:opacity-50")}>
                {enviando ? "Unindo…" : "Unir as duas"}
              </button>
              <button type="button" onClick={() => setOutra(null)} className={BOTAO}>Escolher outra</button>
            </div>
          </>
        )}
        <p role="alert" className="text-13 text-danger-700 empty:hidden">{erro}</p>
      </div>
    </Folha>
  );
}
