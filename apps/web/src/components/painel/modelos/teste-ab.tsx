"use client";

import React, { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import type { RespostaDoEditor, RespostaDoTeste, TesteNoPainel } from "@/lib/modelos/painel-api";
import { abrirConteudo } from "@/lib/modelos/editor";
import { modeloPronto } from "@/lib/modelos/registro";
import type { Modelo } from "@/lib/modelos/tipos";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { ENTRADA, PRIMARIO, SECUNDARIO, type ProdutoDoEditor } from "./formulario";
import { MotivoDoModelo } from "./motivo-do-modelo";
import { Previa } from "./previa";

/**
 * O cartão "Teste A/B" do editor: começar, acompanhar e parar o teste de um título ou botão. O teste vale sobre o texto
 * PUBLICADO; o rascunho não entra nele.
 */

type Confirmacao = { titulo: string; texto: string; rotulo: string };
type Props = {
  modelo: Modelo;
  resposta: RespostaDoEditor;
  produtos: readonly ProdutoDoEditor[] | null;
  /** Há mudança no rascunho que ainda não está no ar. */
  temRascunho: boolean;
  /** O editor está parado e salvo: dá para trocar o que está no ar. */
  podeAgir: boolean;
  pedirConfirmacao: (c: Confirmacao) => Promise<boolean>;
  /** A escolha trocou o rascunho e a página no servidor: o editor relê. */
  aoTrocarAPagina: () => void;
  /** Dono e administração: quem vê o caminho para o tamanho que dá este modelo. */
  podePedir?: boolean;
};

const ROTULO = "text-13 font-semibold text-volt-950";
const NOMES = ["Publicada hoje", "Opção 1", "Opção 2"] as const;
const PRAZO_MS = 30_000;

const nomeDaOpcao = (i: number, comecou: boolean): string => (i === 0 && comecou ? "Publicada no começo" : NOMES[i]);
const porcento = (parte: number, total: number): string =>
  total ? `${((parte * 100) / total).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "0%";
const dia = (iso: string): string =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const pessoas = (n: number): string => `${n.toLocaleString("pt-BR")} ${n === 1 ? "pessoa" : "pessoas"}`;

const PORQUE_PAROU = {
  escolhida: "Você parou o teste e escolheu qual texto fica no ar.",
  campo_mudou: "O teste parou porque este texto mudou numa publicação.",
  parte_escondida: "O teste parou porque a parte da página com este texto foi escondida.",
  pausada: "O teste parou porque a página saiu do ar.",
} as const;

async function chamar(url: string, corpo?: unknown): Promise<{ status: number; corpo: unknown }> {
  const r = await authenticatedFetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(PRAZO_MS),
    ...(corpo ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) } : {}),
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

const erroDe = (corpo: unknown, padrao: string): string => {
  const e = (corpo as { error?: unknown } | null)?.error;
  return typeof e === "string" ? e : padrao;
};

export function CartaoDoTesteAb(p: Props) {
  const { pagina } = p.resposta;
  const url = `/api/site/paginas/${encodeURIComponent(pagina.id)}/teste`;
  const [dados, setDados] = useState<RespostaDoTeste | null>(null);
  const [falhou, setFalhou] = useState<string | null>(null);
  const [lendo, setLendo] = useState(true);
  const pedido = useRef(0);

  const ler = useCallback(async () => {
    const este = ++pedido.current;
    setLendo(true);
    try {
      const r = await chamar(url);
      if (este !== pedido.current) return;
      if (r.status !== 200) {
        setFalhou(erroDe(r.corpo, "Não deu para carregar o teste."));
      } else {
        setDados(r.corpo as RespostaDoTeste);
        setFalhou(null);
      }
    } catch {
      if (este === pedido.current) setFalhou("Não deu para carregar o teste. Confira a internet.");
    }
    if (este === pedido.current) setLendo(false);
  }, [url]);

  // Publicar, pausar e religar mudam o que o teste pode fazer (e podem parar o que roda).
  useEffect(() => {
    void ler();
  }, [ler, pagina.versao, pagina.situacao]);

  const teste = dados?.teste ?? null;
  const rodando = teste?.situacao === "rodando";
  return (
    <section aria-labelledby="modelo-teste-ab" aria-busy={lendo} className="pn-card grid min-w-0 gap-3 rounded-xl p-4">
      <h2 id="modelo-teste-ab" tabIndex={-1} className="font-brand text-20 font-bold text-volt-950 focus:outline-none">
        Teste A/B
      </h2>
      <p className="text-13 text-slate-600">
        Mostra textos diferentes de um título ou botão para pessoas diferentes e conta qual traz mais contato ou venda.
      </p>

      {falhou && (
        <div role="alert" className="pn-aviso grid gap-2 rounded-[var(--radius-control)]">
          <p>{falhou}</p>
          <button type="button" className={`${SECUNDARIO} justify-self-start`} onClick={() => void ler()}>
            Tentar de novo
          </button>
        </div>
      )}
      {!dados && !falhou && <p role="status" className="text-13 text-slate-600">Carregando…</p>}

      {dados && teste && <Resultado teste={teste} jornadaLigada={dados.jornadaLigada} />}
      {dados && teste && rodando && (
        <>
          <button type="button" className={`${SECUNDARIO} justify-self-start`} disabled={lendo} onClick={() => void ler()}>
            Atualizar números
          </button>
          <Parar {...p} url={url} teste={teste} aoParar={ler} />
        </>
      )}
      {dados && !rodando && p.resposta.foraDoPlano && <MotivoDoModelo podePedir={p.podePedir} />}
      {dados && !rodando && !p.resposta.foraDoPlano && (
        dados.motivo
          ? <p className="pn-aviso rounded-[var(--radius-control)]">{dados.motivo}</p>
          : <Comecar {...p} url={url} dados={dados} aoComecar={ler} />
      )}
    </section>
  );
}

function Resultado({ teste, jornadaLigada }: { teste: TesteNoPainel; jornadaLigada: boolean }) {
  const { resultado } = teste;
  const rodando = teste.situacao === "rodando";
  const veredito = resultado?.veredito;
  return (
    <div className="grid gap-2">
      <h3 className={ROTULO}>
        {rodando ? `Rodando desde ${dia(teste.iniciadoEm)}` : `Parado em ${dia(teste.terminadoEm ?? teste.iniciadoEm)}`}
        {` · ${teste.nomeDoCampo}`}
      </h3>
      {!rodando && teste.motivoDaParada && (
        <p role="status" className="text-13 text-volt-950">
          {PORQUE_PAROU[teste.motivoDaParada]}
          {teste.vencedorEscolhido !== null && ` Ficou: ${nomeDaOpcao(teste.vencedorEscolhido, true)}.`}
        </p>
      )}
      {rodando && !jornadaLigada && (
        <p className="pn-aviso rounded-[var(--radius-control)]">
          A Jornada está desligada: a página mostra só o texto publicado e o teste não conta ninguém.
        </p>
      )}
      <ul className="grid gap-2">
        {teste.opcoes.map((texto, i) => {
          const lado = resultado?.opcoes[i] ?? (resultado && { pessoas: 0, converteram: 0 });
          return (
            <li key={i} className="grid gap-1 rounded-[var(--radius-control)] border border-line-200 p-3">
              <p className="text-13 font-semibold text-slate-600">{nomeDaOpcao(i, true)}</p>
              <p className="text-15 text-volt-950 [overflow-wrap:anywhere]">{texto}</p>
              {lado && (
                <p className="text-13 text-volt-950">
                  {`${pessoas(lado.pessoas)} · ${lado.converteram.toLocaleString("pt-BR")} com contato ou venda (${porcento(lado.converteram, lado.pessoas)})`}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {!veredito && <p role="alert" className="pn-aviso rounded-[var(--radius-control)]">Não deu para calcular os números agora.</p>}
      {veredito && (
        <p role="status" className="text-15 font-semibold text-volt-950">
          {veredito.estado === "vencedor"
            ? `${nomeDaOpcao(veredito.opcao, true)} está na frente com folga.`
            : !rodando
              ? "O teste parou antes de dar para dizer."
              : veredito.estado === "poucas"
                ? `Ainda não dá para dizer. Faltam ${pessoas(veredito.faltam)}.`
                : "Ainda não dá para dizer: nenhum texto está claramente na frente."}
        </p>
      )}
      {veredito && veredito.estado !== "vencedor" && rodando && (
        <p className="text-13 text-slate-600">
          Diferença pequena pede milhares de pessoas por texto. Olhar todo dia não atrapalha a conta.
        </p>
      )}
      {resultado && resultado.fora > 0 && (
        <p className="text-13 text-slate-600">
          {`${pessoas(resultado.fora)} fora da conta por ${resultado.fora === 1 ? "ter visto" : "terem visto"} dois textos diferentes, em aparelhos diferentes.`}
        </p>
      )}
    </div>
  );
}

function Parar(p: Props & { url: string; teste: TesteNoPainel; aoParar: () => Promise<void> }) {
  const { teste } = p;
  const vencedor = teste.resultado?.veredito.estado === "vencedor" ? teste.resultado.veredito.opcao : 0;
  const [escolhida, setEscolhida] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const opcao = escolhida ?? vencedor;
  /** Trocar o texto publica a página: com rascunho pendente, iria junto o que a loja ainda não publicou. */
  const travada = opcao > 0 && (p.temRascunho || !p.podeAgir);

  async function parar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const ok = await p.pedirConfirmacao({
      titulo: "Parar o teste?",
      texto: opcao === 0
        ? "Todo mundo volta a ver o texto publicado."
        : `${NOMES[opcao]} vai ser publicada para todo mundo, numa versão nova da página.`,
      rotulo: "Parar o teste",
    });
    if (!ok) return;
    setEnviando(true);
    try {
      const r = await chamar(`${p.url}/parar`, { teste: teste.id, opcao });
      if (r.status !== 200) {
        setErro(erroDe(r.corpo, "Não deu para parar o teste."));
      } else if (opcao > 0) {
        p.aoTrocarAPagina();
        return;
      } else {
        await p.aoParar();
      }
    } catch {
      setErro("Sem resposta. Atualize os números para ver se o teste parou.");
    }
    setEnviando(false);
  }

  return (
    <form className="grid gap-2 border-t border-line-200 pt-3" onSubmit={(e) => void parar(e)}>
      <fieldset className="grid gap-1">
        <legend className={ROTULO}>Qual texto fica no ar?</legend>
        {teste.opcoes.map((texto, i) => (
          <label key={i} className="flex min-h-11 cursor-pointer items-center gap-2 text-15 text-volt-950">
            <input type="radio" name="teste-ab-fica" className="h-5 w-5 shrink-0" checked={opcao === i} onChange={() => setEscolhida(i)} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{`${nomeDaOpcao(i, true)}: ${texto}`}</span>
          </label>
        ))}
      </fieldset>
      {travada && (
        <p className="text-13 text-slate-600">
          {p.temRascunho
            ? "Há mudanças não publicadas. Publique ou desfaça antes de escolher outro texto."
            : "Espere a página terminar de salvar."}
        </p>
      )}
      {erro && <p role="alert" className="text-13 font-medium text-danger-700">{erro}</p>}
      <button type="submit" className={`${PRIMARIO} justify-self-start`} disabled={enviando || travada}>
        {enviando ? "Parando…" : "Parar o teste"}
      </button>
    </form>
  );
}

function Comecar(p: Props & { url: string; dados: RespostaDoTeste; aoComecar: () => Promise<void> }) {
  const { campos, teste } = p.dados;
  const [aberto, setAberto] = useState(false);
  const [campo, setCampo] = useState(campos[0]?.campo ?? "");
  const [textos, setTextos] = useState<string[]>([""]);
  const [vendo, setVendo] = useState<number | null>(null);
  const [trocas, setTrocas] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const atual = campos.find((c) => c.campo === campo) ?? campos[0];
  if (!atual) return null;

  if (!aberto) {
    return (
      <button type="button" className={`${teste ? SECUNDARIO : PRIMARIO} justify-self-start`} onClick={() => setAberto(true)}>
        {teste ? "Começar outro teste" : "Criar teste"}
      </button>
    );
  }

  const opcoes = [atual.publicada, ...textos];
  const prontas = textos.every((t) => t.trim() && t.trim() !== atual.publicada.trim()) &&
    new Set(textos.map((t) => t.trim())).size === textos.length;
  const publicada = p.resposta.publicada;
  const pronto = modeloPronto(p.resposta.pagina.modelo);
  const conteudo = publicada && pronto && abrirConteudo(pronto, publicada.conteudo, publicada.versaoDoModelo).conteudo;
  const parte = p.modelo.partes.find((x) => x.campos.some((c) => c.id === atual.campo))?.id ?? p.modelo.partes[0].id;

  const ver = (i: number) => {
    setVendo(i);
    setTrocas((n) => n + 1);
  };

  async function comecar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const r = await chamar(p.url, { campo: atual!.campo, variacoes: textos });
      if (r.status === 200) {
        setAberto(false);
        setTextos([""]);
        setVendo(null);
        await p.aoComecar();
        document.getElementById("modelo-teste-ab")?.focus();
      } else {
        setErro(erroDe(r.corpo, "Não deu para começar o teste."));
      }
    } catch {
      setErro("Sem resposta. Confira a internet e tente de novo.");
    }
    setEnviando(false);
  }

  return (
    <form className="grid gap-3 border-t border-line-200 pt-3" onSubmit={(e) => void comecar(e)}>
      <div className="grid gap-1.5">
        <label htmlFor="teste-ab-campo" className={ROTULO}>O que testar</label>
        <select
          id="teste-ab-campo"
          className={ENTRADA}
          value={atual.campo}
          onChange={(e) => {
            setCampo(e.target.value);
            setTextos([""]);
          }}
        >
          {campos.map((c) => (
            <option key={c.campo} value={c.campo}>{`${c.nomeDaParte}: ${c.nome}`}</option>
          ))}
        </select>
        <p className="text-13 text-slate-600 [overflow-wrap:anywhere]">{`No ar hoje: ${atual.publicada}`}</p>
        {p.temRascunho && <p className="text-13 text-slate-600">O teste usa o que está publicado, não o rascunho.</p>}
      </div>

      {textos.map((t, i) => (
        <div key={i} className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor={`teste-ab-opcao-${i + 1}`} className={ROTULO}>{NOMES[i + 1]}</label>
            <span id={`teste-ab-opcao-${i + 1}-contador`} className="text-13 text-slate-600">{`${t.length} de ${atual.max}`}</span>
          </div>
          <input
            id={`teste-ab-opcao-${i + 1}`}
            className={ENTRADA}
            value={t}
            maxLength={atual.max}
            aria-describedby={`teste-ab-opcao-${i + 1}-contador`}
            onChange={(e) => setTextos((atuais) => atuais.map((x, j) => (j === i ? e.target.value : x)))}
          />
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {textos.length < 2 ? (
          <button type="button" className={SECUNDARIO} onClick={() => setTextos((a) => [...a, ""])}>Mais uma opção</button>
        ) : (
          <button
            type="button"
            className={SECUNDARIO}
            onClick={() => {
              setTextos((a) => a.slice(0, 1));
              setVendo(null);
            }}
          >
            Tirar a opção 2
          </button>
        )}
        {conteudo && (
          <button type="button" className={SECUNDARIO} aria-expanded={vendo !== null} onClick={() => (vendo === null ? ver(0) : setVendo(null))}>
            {vendo === null ? "Ver na prévia" : "Fechar a prévia"}
          </button>
        )}
      </div>

      {conteudo && vendo !== null && (
        <div className="grid min-w-0 gap-2">
          <div role="group" aria-label="Qual texto ver na prévia" className="flex flex-wrap gap-2">
            {opcoes.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={vendo === i}
                className={cn(SECUNDARIO, vendo === i && "!border-volt-950 !bg-volt-950 !text-paper-0")}
                onClick={() => ver(i)}
              >
                {NOMES[i]}
              </button>
            ))}
          </div>
          <Previa
            modelo={p.modelo}
            resposta={p.resposta}
            conteudo={{ ...conteudo, [atual.campo]: opcoes[vendo]?.trim() || atual.publicada }}
            escondidas={publicada!.escondidas}
            produtos={p.produtos}
            largura="celular"
            selecao={{ parte, daLista: trocas }}
            aoEscolherParte={() => {}}
          />
        </div>
      )}

      <p className="text-13 text-slate-600">
        Cada pessoa vê sempre o mesmo texto. Precisa de pelo menos 100 pessoas por texto para a conta começar.
      </p>
      {erro && <p role="alert" className="text-13 font-medium text-danger-700">{erro}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={PRIMARIO} disabled={enviando || !prontas}>
          {enviando ? "Começando…" : "Começar o teste"}
        </button>
        <button type="button" className={SECUNDARIO} onClick={() => setAberto(false)}>Cancelar</button>
      </div>
    </form>
  );
}
