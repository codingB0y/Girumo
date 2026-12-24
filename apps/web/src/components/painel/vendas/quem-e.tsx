"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CartaoDaPessoa, LinhaDeHoje, ListaDeHoje } from "@/lib/jornada/quem";
import { enderecoDeClientes } from "@/lib/jornada/tela-clientes";
import { dayBROf } from "@/lib/date-br";
import { frasesDasAcoes, mancheteDaVisita, textoDeAntes } from "@/lib/painel/origem-da-venda";
import { mensagemDeErro, quandoFoi } from "@/lib/painel/vendas";
import { formatPhoneBR } from "@/lib/phone";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { AnuncioDoCodigo } from "@/lib/vendas/tipos";
import { ANEL_DE_FOCO, CLASSE_DO_CAMPO, CLASSE_DO_ROTULO } from "./itens-da-venda";

const FALHA_NA_BUSCA = "Não deu pra buscar agora. Tente de novo.";
const FALHA_NA_LISTA = "Não deu pra carregar a lista agora.";
const TITULO = "font-brand text-15 font-bold text-volt-950";
const CAIXA = "rounded-xl border border-line-200 bg-paper-0";
const LINK_DA_FICHA = cn("inline-flex min-h-11 items-center text-13 font-semibold text-cobalt-500", ANEL_DE_FOCO);

type Resultado = { cartao: CartaoDaPessoa } | { anuncio: AnuncioDoCodigo } | { erro: string } | null;

function LinkDaFicha({ pessoa, rotulo }: { pessoa: string; rotulo?: string }) {
  return (
    <Link
      href={enderecoDeClientes({ atalho: "30d", funil: "todos", filtro: "todos", pessoa })}
      aria-label={rotulo}
      className={LINK_DA_FICHA}
    >
      Ver ficha completa
    </Link>
  );
}

function Bloco({ titulo, itens }: { titulo: string; itens: string[] }) {
  if (itens.length === 0) return null;
  return (
    <div>
      <h3 className="text-13 font-semibold text-volt-950">{titulo}</h3>
      <ul className="mt-0.5 list-disc pl-4">
        {itens.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** "05/10/2026", no dia de São Paulo. */
const dataDaCompra = (iso: string) => (dayBROf(iso) ?? "").split("-").reverse().join("/");

function Cartao({ cartao }: { cartao: CartaoDaPessoa }) {
  const { ultima, antes, nome, telefone, ficha } = cartao;
  const agora = new Date();
  const numero = formatPhoneBR(telefone);
  return (
    <div data-testid="cartao-da-pessoa" className={cn(CAIXA, "flex flex-col gap-2.5 break-words px-4 py-3 text-13 text-slate-600")}>
      <div>
        <p className="text-15 font-semibold text-volt-950">{nome ?? numero ?? "Cliente"}</p>
        {nome && numero && <p className="font-data">{numero}</p>}
      </div>
      {cartao.aviso && <p className="rounded-[var(--radius-control)] bg-aviso-fundo px-3 py-2 text-volt-950">{cartao.aviso}</p>}
      <p className="text-[14px] font-semibold text-volt-950">{cartao.nota.texto}</p>
      {ultima ? (
        <div>
          <p className="text-volt-950">{mancheteDaVisita(ultima)}</p>
          <p className="font-data text-12">{quandoFoi(ultima.quando, agora)}</p>
          {antes && <p>{textoDeAntes(antes, agora)}</p>}
        </div>
      ) : (
        <p>Sem visita ao site para mostrar.</p>
      )}
      <Bloco titulo="O que olhou" itens={cartao.olhou} />
      <Bloco titulo="O que fez" itens={frasesDasAcoes(cartao.fez)} />
      <Bloco titulo="O que respondeu" itens={cartao.respostas} />
      <Bloco
        titulo="O que já comprou"
        itens={cartao.compras.map((c) => `${dataDaCompra(c.em)}: ${c.itens.join(", ") || "sem itens anotados"}`)}
      />
      {ficha && (
        <div>
          <LinkDaFicha pessoa={ficha} />
        </div>
      )}
    </div>
  );
}

/** Código de anúncio que abre o WhatsApp: ainda não há pessoa nem visita para mostrar. */
function CartaoDoAnuncio({ anuncio }: { anuncio: AnuncioDoCodigo }) {
  return (
    <div data-testid="cartao-do-anuncio" className={cn(CAIXA, "flex flex-col gap-1.5 break-words px-4 py-3 text-13 text-slate-600 [overflow-wrap:anywhere]")}>
      <p className="text-[14px] font-semibold text-volt-950">
        Veio do anúncio “{anuncio.nome ?? anuncio.campanha}” ({anuncio.canal})
      </p>
      {anuncio.nome && <p>Campanha: {anuncio.campanha}</p>}
      <p>Ainda não abriu nenhuma página. Para ver quem é, busque pelo telefone.</p>
    </div>
  );
}

function Busca() {
  const [texto, setTexto] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [resultado, setResultado] = useState<Resultado>(null);
  // `disabled` derrubaria o foco no `body`; o clique repetido é barrado aqui.
  const ocupado = useRef(false);

  async function ver() {
    if (ocupado.current || !texto.trim()) return;
    ocupado.current = true;
    setBuscando(true);
    setResultado(null);
    try {
      const res = await authenticatedFetch("/api/jornada/quem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: texto.trim() }),
        cache: "no-store",
      });
      const corpo: unknown = await res.json().catch(() => null);
      if (res.ok && corpo) {
        setResultado("anuncio" in (corpo as object) ? (corpo as { anuncio: AnuncioDoCodigo }) : { cartao: corpo as CartaoDaPessoa });
      }
      else setResultado({ erro: [400, 404, 429].includes(res.status) ? mensagemDeErro(corpo, FALHA_NA_BUSCA) : FALHA_NA_BUSCA });
    } catch {
      setResultado({ erro: FALHA_NA_BUSCA });
    } finally {
      ocupado.current = false;
      setBuscando(false);
    }
  }

  return (
    <section aria-labelledby="quem-e-titulo" className="flex flex-col gap-2.5">
      <h2 id="quem-e-titulo" className={TITULO}>
        Quem é essa pessoa?
      </h2>
      <form
        aria-labelledby="quem-e-titulo"
        onSubmit={(e) => {
          e.preventDefault();
          void ver();
        }}
      >
        <label htmlFor="quem-e-busca" className={CLASSE_DO_ROTULO}>
          Código ou telefone
        </label>
        <div className="flex gap-2">
          <input
            id="quem-e-busca"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={40}
            placeholder="7K3F2 ou (11) 98765-4321"
            className={cn(CLASSE_DO_CAMPO, "min-w-0 font-data")}
          />
          <button
            type="submit"
            aria-disabled={buscando}
            className={cn(
              "h-11 min-w-16 shrink-0 rounded-[var(--radius-control)] bg-volt-950 px-4 text-[14px] font-semibold text-paper-0 aria-disabled:opacity-50",
              ANEL_DE_FOCO,
            )}
          >
            Ver
          </button>
        </div>
      </form>
      {/* Sempre montada: inserida já com texto, não seria anunciada. */}
      <div role="status" className="empty:hidden">
        {buscando && <p className="text-13 text-slate-600">Procurando…</p>}
        {resultado && "erro" in resultado && <p className="text-13 text-danger-700">{resultado.erro}</p>}
        {resultado && "cartao" in resultado && <Cartao cartao={resultado.cartao} />}
        {resultado && "anuncio" in resultado && <CartaoDoAnuncio anuncio={resultado.anuncio} />}
      </div>
    </section>
  );
}

function Linha({ linha, agora }: { linha: LinhaDeHoje; agora: Date }) {
  return (
    <li className="break-words border-b border-line-200 px-4 py-3 text-13 text-slate-600 last:border-b-0">
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-data text-[14px] font-semibold text-volt-950">{linha.codigo}</span>
        <span className="font-data text-12">{quandoFoi(linha.quando, agora)}</span>
      </p>
      <p className="mt-0.5">{linha.origem}</p>
      <p className="mt-0.5 text-volt-950">{linha.motivo}</p>
      {linha.ficha && <LinkDaFicha pessoa={linha.ficha} rotulo={`Ver ficha completa do código ${linha.codigo}`} />}
    </li>
  );
}

function ParaChamarHoje() {
  const [linhas, setLinhas] = useState<LinhaDeHoje[] | null>(null);
  const [erro, setErro] = useState("");
  const tituloRef = useRef<HTMLHeadingElement>(null);

  const ler = useCallback(async () => {
    try {
      const res = await authenticatedFetch("/api/jornada/hoje", { cache: "no-store" });
      const corpo: unknown = await res.json().catch(() => null);
      if (!res.ok || !corpo) {
        setErro(res.status === 429 ? mensagemDeErro(corpo, FALHA_NA_LISTA) : FALHA_NA_LISTA);
        return;
      }
      setLinhas((corpo as ListaDeHoje).linhas);
      setErro("");
    } catch {
      setErro(FALHA_NA_LISTA);
    }
  }, []);

  useEffect(() => {
    void ler();
  }, [ler]);

  const agora = new Date();
  return (
    <section aria-labelledby="chamar-hoje-titulo" className="flex flex-col gap-2.5">
      <h2 id="chamar-hoje-titulo" ref={tituloRef} tabIndex={-1} className={TITULO}>
        Para chamar hoje
      </h2>
      {erro ? (
        <div role="alert" className={cn(CAIXA, "flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-13 text-volt-950")}>
          {erro}
          <button
            type="button"
            onClick={() => {
              // O botão some no clique: o foco fica no título.
              tituloRef.current?.focus();
              setErro("");
              void ler();
            }}
            className={cn("min-h-11 rounded-[var(--radius-control)] border border-line-200 px-3 font-semibold", ANEL_DE_FOCO)}
          >
            Tentar de novo
          </button>
        </div>
      ) : linhas === null ? (
        <div role="status" aria-label="Carregando a lista">
          <div className="pn-skeleton h-24 rounded-xl" />
        </div>
      ) : linhas.length === 0 ? (
        <p className={cn(CAIXA, "px-4 py-4 text-13 text-slate-600")}>
          Ninguém para chamar agora. Quem tocar no WhatsApp pelo site e ainda não tiver comprado aparece aqui.
        </p>
      ) : (
        <ul className={CAIXA}>
          {linhas.map((linha, i) => (
            <Linha key={`${linha.codigo}-${i}`} linha={linha} agora={agora} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Só a loja com a Jornada baixa e monta isto. */
export function QuemE() {
  return (
    <>
      <Busca />
      <ParaChamarHoje />
    </>
  );
}
