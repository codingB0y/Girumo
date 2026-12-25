"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { Alternar, BOTAO, CARTAO } from "@/components/painel/resultados/funil/alternar";
import { SecoesDoResultados } from "@/components/painel/resultados/secoes-do-resultados";
import { useRole } from "@/components/painel/role-provider";
import { OrigemDaVendaNaLista } from "@/components/painel/vendas/origem-da-venda";
import { ANEL_DE_FOCO, CLASSE_DO_CAMPO, CLASSE_DO_ROTULO } from "@/components/painel/vendas/itens-da-venda";
import type { FichaDaPessoa } from "@/lib/jornada/pessoas";
import {
  chipsDeClientes, corpoDaLista, enderecoDeClientes, lerFiltrosDeClientes, nomeDaPessoa, nomeDoArquivo,
  type FiltrosDeClientes,
} from "@/lib/jornada/tela-clientes";
import { mensagemDeErro } from "@/lib/painel/vendas";
import { BUSCA_MAXIMA } from "@/lib/painel/busca-de-contato";
import { ROTULO_DO_ATALHO } from "@/lib/resultados/anuncios-tela";
import { ATALHOS } from "@/lib/resultados/periodo-anuncios";
import { cn } from "@/lib/utils";

import { DialogoDeEsquecer } from "./dialogo-esquecer";
import { DialogoDeUnir } from "./dialogo-unir";
import { FichaDaPessoaNaTela } from "./ficha";
import { ListaDePessoas } from "./lista-de-pessoas";
import { useFicha } from "./use-ficha";
import { jornadaDesligada, usePessoas } from "./use-pessoas";

const ESPERA_DA_BUSCA_MS = 300;
const PERIODOS = ATALHOS.map((a) => [a, ROTULO_DO_ATALHO[a]] as const);
const FALHA_DO_BAIXAR = "Não deu para baixar os dados desta pessoa.";

/** O texto digitado, depois de uma pausa. Apagar tudo vale na hora. */
function useComPausa(texto: string) {
  const [valor, setValor] = useState(texto);
  useEffect(() => {
    const espera = setTimeout(() => setValor(texto), texto ? ESPERA_DA_BUSCA_MS : 0);
    return () => clearTimeout(espera);
  }, [texto]);
  return valor.trim();
}

/** Lista e ficha. Período, funil, filtro e pessoa moram na URL; a busca, nunca. */
export function ClientesDaLoja() {
  const router = useRouter();
  const filtros = lerFiltrosDeClientes(useSearchParams());
  const agora = new Date();
  const { role, can } = useRole();
  const podeMudar = role !== null && can("settings:connection");

  const [texto, setTexto] = useState("");
  const q = useComPausa(texto);
  const [versao, setVersao] = useState(0);
  const [aviso, setAviso] = useState("");
  const [dialogo, setDialogo] = useState<"unir" | "esquecer" | null>(null);
  const [vendaAberta, setVendaAberta] = useState<string | null>(null);
  /** Por pessoa: o arquivo de uma, descendo, não pode travar o da outra. */
  const [baixar, setBaixar] = useState<Record<string, { andando: boolean; erro: string }>>({});
  const titulo = useRef<HTMLHeadingElement>(null);
  const campoDaBusca = useRef<HTMLInputElement>(null);

  const aoDesligar = useCallback(() => router.replace("/painel/resultados"), [router]);

  /** `pushState` troca a URL na hora e o "voltar" desfaz. Parte da URL de agora: dois toques não se apagam. */
  const mudar = useCallback((muda: Partial<FiltrosDeClientes>, como: "pushState" | "replaceState" = "pushState") => {
    const atuais = lerFiltrosDeClientes(new URLSearchParams(window.location.search));
    window.history[como](null, "", enderecoDeClientes({ ...atuais, ...muda }));
  }, []);
  const aoTrocarId = useCallback((id: string) => mudar({ pessoa: id }, "replaceState"), [mudar]);

  const pedido = JSON.stringify(corpoDaLista(filtros, agora, q, null));
  const lista = usePessoas(pedido, versao, aoDesligar);
  const { atual, tentarDeNovo, recarregar } = useFicha(filtros.pessoa, aoTrocarId, aoDesligar);
  const ficha = atual?.carga === "ok" ? atual.ficha : null;
  const naTela = JSON.parse(lista.pedidoNaTela ?? pedido) as { q: string; filtro?: string };

  /** A linha focada ao fechar vai sumir (esquecida): o foco vai para a busca. */
  const focarBusca = useRef(false);

  // Abrir leva o foco ao nome; fechar devolve à linha de onde saiu.
  const anterior = useRef(filtros.pessoa);
  const focarTitulo = useRef(false);
  useEffect(() => {
    const antes = anterior.current;
    anterior.current = filtros.pessoa;
    if (antes === filtros.pessoa) return;
    setDialogo(null);
    setVendaAberta(null);
    if (filtros.pessoa) {
      focarTitulo.current = true;
      return;
    }
    const linha = antes && !focarBusca.current ? document.querySelector<HTMLElement>(`[data-pessoa="${CSS.escape(antes)}"]`) : null;
    focarBusca.current = false;
    (linha ?? campoDaBusca.current)?.focus();
  }, [filtros.pessoa]);
  useEffect(() => {
    if (ficha && focarTitulo.current) {
      focarTitulo.current = false;
      titulo.current?.focus();
    }
  }, [ficha]);

  /** A resposta de uma ação pode chegar com outra pessoa aberta: quem diz quem é, na hora, é o endereço. */
  const aindaAberta = (id: string) =>
    lerFiltrosDeClientes(new URLSearchParams(window.location.search)).pessoa === id;

  async function baixarDados(id: string) {
    if (baixar[id]?.andando) return;
    const marcar = (andando: boolean, erro = "") => setBaixar((b) => ({ ...b, [id]: { andando, erro } }));
    marcar(true);
    const falhar = (erro: string) => marcar(false, erro);
    try {
      const r = await fetch(`/api/jornada/pessoas/${id}/baixar`, { cache: "no-store" });
      if (!r.ok) {
        const corpo: unknown = await r.json().catch(() => null);
        if (jornadaDesligada(r.status, corpo)) return aoDesligar();
        return falhar(mensagemDeErro(corpo, FALHA_DO_BAIXAR));
      }
      const url = URL.createObjectURL(await r.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeDoArquivo(r.headers.get("content-disposition"));
      link.click();
      // O navegador ainda está lendo o endereço logo depois do clique.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      marcar(false);
      setAviso("Arquivo baixado.");
    } catch {
      falhar(FALHA_DO_BAIXAR);
    }
  }

  const nomeDaFicha = (f: FichaDaPessoa) =>
    nomeDaPessoa({ nome: f.nome, telefone: f.telefone, codigo: f.codigos[0] ?? null });
  const aberta = filtros.pessoa !== null;

  return (
    <div className="mx-auto max-w-[1100px] space-y-4 px-4 py-5 sm:px-8 lg:py-8">
      {/* Abaixo de `lg` a pessoa aberta toma a tela inteira. */}
      <div className={cn("space-y-4", aberta && "max-lg:hidden")}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Resultados</h1>
            <p className="mt-1 text-15 text-slate-600">Quem passou pela loja e o caminho de cada pessoa.</p>
          </div>
          <div className="w-full sm:w-[340px]">
            <label htmlFor="busca-de-pessoas" className={CLASSE_DO_ROTULO}>Quem é essa pessoa?</label>
            <input
              ref={campoDaBusca}
              id="busca-de-pessoas"
              type="search"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              maxLength={BUSCA_MAXIMA}
              autoComplete="off"
              spellCheck={false}
              placeholder="Nome, telefone inteiro ou código da visita"
              className={CLASSE_DO_CAMPO}
            />
          </div>
        </div>

        <div className="border-b border-line-200">
          <SecoesDoResultados atual="clientes" jornada />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Filtro" className="flex flex-wrap gap-1.5">
            {chipsDeClientes(filtros).map((chip) => (
              <button
                key={chip.rotulo}
                type="button"
                aria-pressed={chip.ativo}
                onClick={() => mudar(chip.muda)}
                className={cn(
                  "min-h-11 sm:min-h-9 rounded-full border px-3.5 text-13 font-semibold transition-colors",
                  chip.ativo
                    ? "border-volt-950 bg-volt-950 text-white"
                    : "border-line-200 bg-paper-0 text-volt-950 hover:bg-hover-ficha",
                  ANEL_DE_FOCO,
                )}
              >
                {chip.rotulo}
              </button>
            ))}
          </div>
          <Alternar rotulo="Período" opcoes={PERIODOS} atual={filtros.atalho} aoEscolher={(atalho) => mudar({ atalho })} />
        </div>
      </div>

      <p role="status" className="sr-only">{aviso}</p>

      <div className="grid items-start gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className={cn("min-w-0", aberta && "max-lg:hidden")}>
          <ListaDePessoas
            estado={lista.estado}
            erro={lista.erro}
            pessoas={lista.pessoas}
            funil={filtros.funil}
            temMais={lista.temMais}
            carregandoMais={lista.carregandoMais}
            erroAoCarregarMais={lista.erroAoCarregarMais}
            comBusca={naTela.q !== ""}
            comFiltro={naTela.filtro !== "todos"}
            semOrigem={naTela.filtro === "sem_origem"}
            selecionada={filtros.pessoa}
            agora={agora}
            aoAbrir={(pessoa) => mudar({ pessoa })}
            aoCarregarMais={lista.carregarMais}
            aoTirarFiltro={() => {
              mudar(chipsDeClientes(filtros)[0].muda);
              campoDaBusca.current?.focus();
            }}
            aoTentarDeNovo={lista.carregar}
          />
          {lista.estado === "erro" && filtros.funil !== "todos" && (
            <button type="button" onClick={() => mudar({ funil: "todos", filtro: "todos" })} className={cn(BOTAO, "mt-2")}>
              Ver a loja toda
            </button>
          )}
        </div>

        <div className={cn("min-w-0 space-y-3", !aberta && "max-lg:hidden")}>
          {!aberta ? (
            <p className={cn(CARTAO, "p-6 text-15 text-slate-600")}>Escolha uma pessoa na lista para ver o caminho dela.</p>
          ) : (
            <>
              <button type="button" onClick={() => mudar({ pessoa: null })} className={cn(BOTAO, "lg:hidden")}>
                Voltar para a lista
              </button>
              {atual === null && (
                <div role="status" aria-label="Carregando a pessoa" className="space-y-3">
                  <div className="pn-skeleton h-14 rounded-xl" />
                  <div className="pn-skeleton h-20 rounded-xl" />
                  <div className="pn-skeleton h-72 rounded-xl" />
                </div>
              )}
              {atual?.carga === "erro" && <ErroDeCarga titulo="Não deu para abrir esta pessoa." aoTentarDeNovo={tentarDeNovo} />}
              {atual?.carga === "nao_achei" && (
                <div role="alert" className={cn(CARTAO, "space-y-3 p-6")}>
                  <p className="text-15 text-volt-950">Pessoa não encontrada.</p>
                  <button type="button" onClick={() => mudar({ pessoa: null })} className={BOTAO}>Voltar</button>
                </div>
              )}
              {ficha && (
                <FichaDaPessoaNaTela
                  key={ficha.id}
                  ficha={ficha}
                  agora={agora}
                  podeMudar={podeMudar}
                  baixando={baixar[ficha.id]?.andando ?? false}
                  erroDoBaixar={baixar[ficha.id]?.erro ?? ""}
                  aoUnir={() => setDialogo("unir")}
                  aoBaixar={() => void baixarDados(ficha.id)}
                  aoEsquecer={() => setDialogo("esquecer")}
                  refDoTitulo={titulo}
                  ligarVenda={(pedidoId) => (
                    <OrigemDaVendaNaLista
                      venda={{ id: pedidoId }}
                      rastro={{ texto: null, declarada: null, podeMarcar: true }}
                      cliente={nomeDaFicha(ficha)}
                      aberta={vendaAberta === pedidoId}
                      aoAbrir={() => setVendaAberta(pedidoId)}
                      aoFechar={() => setVendaAberta((v) => (v === pedidoId ? null : v))}
                      aoFocarTitulo={() => titulo.current?.focus()}
                      aoMudou={() => {
                        setVersao((v) => v + 1);
                        return recarregar();
                      }}
                      anunciar={setAviso}
                    />
                  )}
                />
              )}
            </>
          )}
        </div>
      </div>

      {ficha && dialogo === "unir" && (
        <DialogoDeUnir
          ficha={ficha}
          aoFechar={() => setDialogo(null)}
          aoUnir={(id) => {
            setAviso("As duas viraram uma só.");
            setVersao((v) => v + 1);
            if (!aindaAberta(ficha.id)) return;
            setDialogo(null);
            if (id === ficha.id) void recarregar();
            else mudar({ pessoa: id }, "replaceState");
          }}
        />
      )}
      {ficha && dialogo === "esquecer" && (
        <DialogoDeEsquecer
          id={ficha.id}
          nome={nomeDaFicha(ficha)}
          aoFechar={() => setDialogo(null)}
          aoEsquecer={() => {
            setAviso("Pessoa esquecida.");
            setVersao((v) => v + 1);
            if (!aindaAberta(ficha.id)) return;
            setDialogo(null);
            focarBusca.current = true;
            mudar({ pessoa: null }, "replaceState");
          }}
        />
      )}
    </div>
  );
}
