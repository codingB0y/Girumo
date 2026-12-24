"use client";

import React, { useEffect, useState } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { isFirstPartyHost } from "@/lib/custom-domains/host";
import { PAGINAS_POR_VEZ, type PaginaAchada, type PaginasAchadas } from "@/lib/jornada/ajustes";
import { haQuanto } from "@/lib/jornada/fontes";
import { FUNIS_PRONTOS } from "@/lib/jornada/funis";
import { cn } from "@/lib/utils";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Aviso, CAMPO, Cartao, gravar, useAtrasado, useLeitura, VALE_NO_SITE, type Recado } from "./comum";

export const ehPaginas = (v: unknown): v is PaginasAchadas =>
  Array.isArray((v as PaginasAchadas | null)?.paginas) && typeof (v as PaginasAchadas).total === "number";

export function urlDasPaginas(q: string, ignoradas: boolean, de: number): string {
  const busca = new URLSearchParams();
  if (q) busca.set("q", q);
  if (ignoradas) busca.set("ignoradas", "1");
  if (de) busca.set("de", String(de));
  const texto = busca.toString();
  return `/api/jornada/paginas${texto ? `?${texto}` : ""}`;
}

export function Paginas() {
  const [q, setQ] = useState("");
  const [ignoradas, setIgnoradas] = useState(false);
  const [de, setDe] = useState(0);
  const [recado, setRecado] = useState<Recado>(null);
  const lista = useLeitura(urlDasPaginas(useAtrasado(q), ignoradas, de), ehPaginas);
  const { dados } = lista;
  // Ignorar a última linha de uma página da lista deixa o `de` depois do fim: volta uma.
  const passouDoFim = lista.atual && de > 0 && dados?.paginas.length === 0;
  useEffect(() => {
    if (passouDoFim) setDe(Math.max(0, de - PAGINAS_POR_VEZ));
  }, [passouDoFim, de]);

  async function mudar(p: PaginaAchada, muda: Record<string, unknown>, feito: string) {
    const r = await gravar("/api/jornada/paginas", { host: p.host, caminho: p.caminho, ...muda });
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    setRecado({ erro: false, texto: feito });
    lista.carregar();
  }

  return (
    <Cartao titulo="Páginas achadas no site" ajuda="A etiqueta acha sozinha. Você só diz o funil.">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label="Buscar página"
          placeholder="Buscar pelo endereço"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setDe(0);
          }}
          className={cn(CAMPO, "flex-1 basis-52")}
        />
        <button
          type="button"
          aria-pressed={ignoradas}
          onClick={() => {
            setIgnoradas(!ignoradas);
            setDe(0);
          }}
          className={BOTAO}
        >
          {ignoradas ? "Ver as da loja" : "Ver ignoradas"}
        </button>
      </div>
      <Aviso recado={recado} />
      {lista.falhou ? (
        <ErroDeCarga titulo="Não deu para carregar as páginas." aoTentarDeNovo={lista.carregar} />
      ) : !dados || passouDoFim ? (
        <div role="status" aria-label="Carregando as páginas" className="pn-skeleton h-40 rounded-xl" />
      ) : dados.paginas.length === 0 ? (
        <p className="text-15 text-slate-600">
          {q ? "Nenhuma página com esse endereço." : ignoradas ? "Nenhuma página ignorada." : "A etiqueta ainda não achou nenhuma página."}
        </p>
      ) : (
        <ul>
          {dados.paginas.map((p) => (
            <Linha key={p.host + p.caminho} p={p} podeMudar={dados.podeMudar} leFormulario={dados.leFormulario} aoMudar={mudar} />
          ))}
        </ul>
      )}
      {dados && dados.total > PAGINAS_POR_VEZ && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={de === 0} onClick={() => setDe(Math.max(0, de - PAGINAS_POR_VEZ))} className={cn(BOTAO, "disabled:opacity-50")}>
            Anteriores
          </button>
          <button type="button" disabled={de + PAGINAS_POR_VEZ >= dados.total} onClick={() => setDe(de + PAGINAS_POR_VEZ)} className={cn(BOTAO, "disabled:opacity-50")}>
            Próximas
          </button>
          <span className={AJUDA}>
            {de + 1} a {Math.min(de + PAGINAS_POR_VEZ, dados.total)} de {dados.total}
          </span>
        </div>
      )}
    </Cartao>
  );
}

function Linha({
  p, podeMudar, leFormulario, aoMudar,
}: {
  p: PaginaAchada;
  podeMudar: boolean;
  leFormulario: boolean;
  aoMudar: (p: PaginaAchada, muda: Record<string, unknown>, feito: string) => void;
}) {
  const endereco = p.host + p.caminho;
  const funil = FUNIS_PRONTOS.find((f) => f.chave === p.funil)?.nome ?? p.funil;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-200 py-3 last:border-b-0">
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-data break-all text-13 text-volt-950">{p.caminho}</p>
        <p className={cn(AJUDA, "break-all")}>
          {p.host}, vista {haQuanto(p.vistaEm, new Date())}
          {p.formulario !== "nenhum" && ", formulário achado"}
        </p>
      </div>
      {p.ignorada ? (
        podeMudar && (
          <button type="button" aria-label={`É da loja: ${endereco}`} onClick={() => aoMudar(p, { ignorada: false }, "Salvo.")} className={BOTAO}>
            É da loja
          </button>
        )
      ) : !podeMudar ? (
        <span className="text-13 text-volt-950">{p.funil === "todos" ? "Sem funil escolhido" : funil}</span>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={`Funil de ${endereco}`}
            value={p.funil}
            onChange={(e) => aoMudar(p, { funil: e.target.value }, "Salvo.")}
            className={cn(CAMPO, "w-52")}
          >
            {FUNIS_PRONTOS.map((f) => (
              <option key={f.chave} value={f.chave}>
                {f.chave === "todos" ? "Escolher funil" : f.nome}
              </option>
            ))}
          </select>
          <button type="button" aria-label={`Não é da loja: ${endereco}`} onClick={() => aoMudar(p, { ignorada: true }, "Salvo.")} className={cn(BOTAO, "text-13")}>
            Não é da loja
          </button>
        </div>
      )}
      {/* Página da Girumo já grava o próprio cadastro: a etiqueta não lê o formulário dela. */}
      {podeMudar && leFormulario && !p.ignorada && p.formulario !== "nenhum" && !isFirstPartyHost(p.host) && (
        <label className="flex min-h-11 w-full items-center gap-2 text-13 text-volt-950">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={p.formulario === "ligado"}
            onChange={(e) => aoMudar(p, { formulario: e.target.checked ? "ligado" : "desligado" }, VALE_NO_SITE)}
          />
          Ler o formulário desta página: lê telefone, e-mail e nome, nada mais.
        </label>
      )}
    </li>
  );
}
