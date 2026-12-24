"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { Folha } from "@/components/painel/folha";
import { ENTRADA, focarDepois } from "@/components/painel/modelos/formulario";
import { useJornada } from "@/components/painel/resultados/use-jornada";
import { useRole } from "@/components/painel/role-provider";
import { haQuanto } from "@/lib/jornada/fontes";
import { FILTROS, filtrarProdutos, numerosPorProduto, passaNoFiltro, type Filtro } from "@/lib/produtos/tela";
import { cn } from "@/lib/utils";

import { ListaDeProdutos } from "./lista-de-produtos";
import { PainelDoProduto, type Rascunho } from "./painel-do-produto";
import { useNumerosDaJornada, useProdutos } from "./use-produtos";

/** Quantos produtos a lista desenha por vez: 2.000 SKUs não travam a página. */
const POR_VEZ = 50;
const INTEGRACOES = "/painel/configuracoes?secao=integracoes";
const ROTULO_DO_FILTRO: Record<Filtro, string> = { todos: "Todos", sem_estoque: "Sem estoque", escondido: "Escondidos", fora: "Fora do catálogo" };
const CARTAO = "pn-card overflow-hidden rounded-xl";
const BOTAO_CLARO = "inline-flex min-h-11 items-center rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 hover:border-slate-600";

/** `true` de 1024 px para cima: o formulário fica ao lado da lista; abaixo disso, numa folha. */
function useTelaLarga(): boolean {
  const [larga, setLarga] = useState(true);
  useEffect(() => {
    const consulta = window.matchMedia("(min-width: 1024px)");
    const ver = () => setLarga(consulta.matches);
    ver();
    consulta.addEventListener("change", ver);
    return () => consulta.removeEventListener("change", ver);
  }, []);
  return larga;
}

export function TelaDeProdutos() {
  const t = useProdutos();
  const { can } = useRole();
  const podeEditar = can("campaign:edit");
  const comJornada = useJornada().estado?.enabled === true;
  const jornada = useNumerosDaJornada(comJornada);
  const larga = useTelaLarga();
  const [termo, setTermo] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [limite, setLimite] = useState(POR_VEZ);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  /** O que foi digitado e não salvo, por produto: trocar de linha não perde. */
  const [rascunhos, setRascunhos] = useState<Record<string, Rascunho>>({});

  const filtrados = useMemo(() => filtrarProdutos(t.produtos, termo, filtro), [t.produtos, termo, filtro]);
  const numeros = useMemo(
    () => (comJornada ? numerosPorProduto(t.produtos, jornada.linhas ?? []) : null),
    [comJornada, t.produtos, jornada.linhas],
  );
  const contagem = useMemo(
    () => Object.fromEntries(FILTROS.map((f) => [f, t.produtos.filter((p) => passaNoFiltro(p, f)).length])) as Record<Filtro, number>,
    [t.produtos],
  );
  const produto = t.produtos.find((p) => p.id === (escolhido ?? (larga ? filtrados[0]?.id : null))) ?? null;
  const ordenavel = podeEditar && !termo.trim() && filtro === "todos";

  const fecharFolha = useCallback(() => {
    setEscolhido((id) => {
      if (id) focarDepois(`produto-${id}`);
      return null;
    });
  }, []);

  function mover(de: number, para: number) {
    // Quem desce além do que está desenhado continua à vista.
    if (para >= limite) setLimite(para + 1);
    // Sem busca nem filtro, a posição na tela é a posição na lista inteira.
    t.mover(t.produtos, de, para);
  }

  const painel = produto && (
    <PainelDoProduto
      key={produto.id}
      produto={produto}
      paginas={t.paginas}
      podeEditar={podeEditar}
      rascunho={rascunhos[produto.id] ?? null}
      aoMudar={(r) =>
        setRascunhos((todos) => {
          const novos = { ...todos };
          if (r) novos[produto.id] = r;
          else delete novos[produto.id];
          return novos;
        })
      }
      aoSalvar={t.salvarTextos}
    />
  );

  const a = t.atualizacao;
  const semNada = t.carga === "ok" && t.produtos.length === 0;

  return (
    <div className="mx-auto max-w-[1180px] space-y-5 px-4 py-6 sm:px-8 lg:py-8">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-96">
          <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Produtos</h1>
          <p className="mt-1 text-15 text-slate-600">Nome, preço, estoque e link de pagamento vêm da Yampi. Mudou lá, muda em todas as páginas.</p>
        </div>
        {t.carga === "ok" && t.conectada && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-13 text-slate-600">
              {t.buscando || a?.emAndamento ? "Atualizando…" : a?.atualizadoEm ? `Atualizado ${haQuanto(a.atualizadoEm, new Date())}` : "Ainda não buscamos os produtos"}
            </span>
            {podeEditar && (
              <button
                type="button"
                onClick={() => void t.buscarNaYampi()}
                disabled={t.buscando}
                className="inline-flex min-h-11 items-center rounded-lg bg-volt-950 px-4 text-15 font-semibold text-paper-0 disabled:opacity-45"
              >
                Buscar na Yampi agora
              </button>
            )}
          </div>
        )}
      </header>

      <div aria-live="polite" className="space-y-2 empty:hidden">
        {t.frase && (
          <p className={cn("rounded-lg px-4 py-3 text-15", t.frase.tom === "ok" ? "pn-card" : "pn-aviso")}>
            {t.frase.texto}{" "}
            {t.frase.conectar && <Link href={INTEGRACOES} className="font-semibold underline underline-offset-2">Conectar a Yampi</Link>}
          </p>
        )}
        {!t.frase && a?.erro && <p className="pn-aviso rounded-lg px-4 py-3 text-15">{a.erro}</p>}
      </div>

      {t.carga === "erro" && <ErroDeCarga titulo="Não deu para carregar os produtos." aoTentarDeNovo={t.recarregar} />}
      {t.carga === "nao_liberada" && (
        <p className="pn-card rounded-xl p-6 text-15 text-volt-950">A tela Produtos ainda não está liberada para a sua loja.</p>
      )}
      {t.carga === "carregando" && (
        <div role="status" aria-label="Carregando os produtos">
          <div className="pn-skeleton h-72 rounded-xl" />
        </div>
      )}

      {t.carga === "ok" && !t.conectada && (
        <section aria-label="Conectar a Yampi" className="pn-card rounded-xl p-6">
          <h2 className="font-brand text-20 font-bold text-volt-950">Conecte a Yampi</h2>
          <p className="mt-1 max-w-[60ch] text-15 text-slate-600">
            Os produtos vêm da sua loja na Yampi. Em Configurações, Integrações, informe o acesso da Yampi; depois volte aqui.
          </p>
          <Link href={INTEGRACOES} className={cn(BOTAO_CLARO, "mt-3")}>Abrir Integrações</Link>
        </section>
      )}
      {semNada && t.conectada && (
        <p className="pn-card rounded-xl p-6 text-15 text-volt-950">Nenhum produto ainda. Toque em “Buscar na Yampi agora”.</p>
      )}

      {t.carga === "ok" && t.produtos.length > 0 && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section aria-label="Lista de produtos" className={CARTAO}>
            <div className="space-y-3 border-b border-line-200 p-3 sm:p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="font-brand text-15 font-bold text-volt-950">{comJornada ? "Do olhar até a compra, 30 dias" : "Sua lista"}</h2>
                <span className="text-13 text-slate-600">Toque num produto para editar</span>
              </div>
              <input
                type="search"
                className={ENTRADA}
                aria-label="Buscar produto"
                placeholder="Buscar por nome, categoria ou código"
                value={termo}
                onChange={(e) => {
                  setTermo(e.target.value);
                  setLimite(POR_VEZ);
                }}
              />
              <div role="group" aria-label="Filtrar" className="flex flex-wrap gap-2">
                {FILTROS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={filtro === f}
                    onClick={() => {
                      setFiltro(f);
                      setLimite(POR_VEZ);
                    }}
                    className={cn(
                      "min-h-11 rounded-full border px-3 text-13 font-medium",
                      filtro === f ? "border-volt-950 bg-volt-950 text-paper-0" : "border-line-200 bg-paper-0 text-volt-950",
                    )}
                  >
                    {`${ROTULO_DO_FILTRO[f]} (${contagem[f]})`}
                  </button>
                ))}
              </div>
              <p className="text-13 text-slate-600">
                {ordenavel ? "Arraste ou use as setas para mudar a ordem nas páginas." : podeEditar ? "Para mudar a ordem, limpe a busca e o filtro." : ""}
              </p>
              {(t.ordem.salvando || t.ordem.falhas > 0) && (
                <p role={t.ordem.falhas ? "alert" : "status"} className="flex flex-wrap items-center gap-2 text-13 font-medium text-volt-950">
                  {t.ordem.salvando ? "Salvando a ordem…" : `A ordem não foi salva em ${t.ordem.falhas} ${t.ordem.falhas === 1 ? "item" : "itens"}.`}
                  {!t.ordem.salvando && <button type="button" className={BOTAO_CLARO} onClick={t.gravarOrdem}>Tentar de novo</button>}
                </p>
              )}
            </div>
            {filtrados.length === 0 ? (
              <p className="px-4 py-6 text-13 text-slate-600">Nenhum produto com essa busca ou filtro.</p>
            ) : (
              <ListaDeProdutos
                produtos={filtrados.slice(0, limite)}
                escolhido={produto?.id ?? null}
                aoEscolher={setEscolhido}
                mover={ordenavel ? mover : null}
                numeros={numeros}
              />
            )}
            {filtrados.length > limite && (
              <div className="border-t border-line-200 p-3 text-center">
                <button type="button" className={BOTAO_CLARO} onClick={() => setLimite((l) => l + POR_VEZ)}>
                  {`Mostrar mais (${filtrados.length - limite} restantes)`}
                </button>
              </div>
            )}
            {comJornada && (
              <p className="border-t border-line-200 px-4 py-3 text-13 text-slate-600">
                {jornada.falhou
                  ? "Não deu para carregar os números dos últimos 30 dias."
                  : "Últimos 30 dias, somando as variações de cada produto. “—” quando não dá para ligar os números ao produto."}
              </p>
            )}
          </section>

          {larga && (
            <section aria-label="Editar produto" className="pn-card sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl p-4">
              {painel}
            </section>
          )}
        </div>
      )}
      {!larga && (
        <Folha aberta={escolhido !== null && produto !== null} aoFechar={fecharFolha} titulo="Editar produto" testId="folha-do-produto" fundoFecha={false}>
          <div className="pb-4">{painel}</div>
        </Folha>
      )}
    </div>
  );
}
