"use client";

import React, { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { CampoDeFoto } from "@/components/painel/link-da-bio/campo-de-foto";
import { useGuardaDeSaida } from "@/components/painel/link-da-bio/guarda-de-saida";
import { mascaraDoCnpj } from "@/lib/bio/editor-perfil";
import { urlDaImagem } from "@/lib/bio/render/partes";
import { CANAL_DADOS_DA_LOJA } from "@/lib/modelos/canal-dados-da-loja";
import { coresQueVaoAparecer, errosDaLoja, formDaLoja, type FormDaLoja, type Sugestoes } from "@/lib/modelos/dados-da-loja";
import type { CorpoDoPutDaLoja, RespostaDaLoja, RespostaDoPutDaLoja } from "@/lib/modelos/painel-api";
import { MODELOS_PRONTOS, modeloPronto } from "@/lib/modelos/registro";
import type { NomeDaCor } from "@/lib/modelos/tipos";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { formDepoisDeSalvar, nomesDosCampos, NOMES_DAS_CORES } from "./dados-da-loja-form";
import { ENTRADA, SECUNDARIO } from "./formulario";

const URL_DA_API = "/api/site/loja";
const PRIMARIO =
  "inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg bg-cobalt-500 px-5 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500 disabled:cursor-not-allowed disabled:opacity-45";
const ROTULO = "text-15 font-semibold text-volt-950";
const AJUDA = "text-13 text-slate-600";
const ERRO = "text-13 font-medium text-danger-700";
const MAX_POLITICAS = 8;
const NAO_SALVOU = "Não salvou. Confira a internet e tente de novo.";

export type Aviso = { texto: string; problema: boolean } | null;

export type PropsDaTelaDosDados = {
  form: FormDaLoja;
  sugestoes: Sugestoes;
  salvando: boolean;
  /** Ids dos modelos das páginas da loja. */
  modelos: readonly string[];
  enviandoLogo: boolean;
  aoEnviandoLogo: (sim: boolean) => void;
  conflito: boolean;
  aviso: Aviso;
  aoMudar: (muda: (f: FormDaLoja) => FormDaLoja) => void;
  aoSalvar: () => void;
  aoCarregarASalva: () => void;
};

type PropsDoTexto = {
  id: string;
  rotulo: string;
  valor: string;
  erro?: string;
  ajuda?: string;
  aoMudar: (valor: string) => void;
  inputMode?: "text" | "numeric" | "tel" | "url";
  /** Com mais de uma, o campo aceita quebra de linha. */
  linhas?: number;
  children?: ReactNode;
};

function Texto({ id, rotulo, valor, erro, ajuda, aoMudar, inputMode, linhas, children }: PropsDoTexto) {
  const descricoes = [erro ? `${id}-erro` : null, ajuda ? `${id}-ajuda` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className={ROTULO}>{rotulo}</label>
      {ajuda && <span id={`${id}-ajuda`} className={AJUDA}>{ajuda}</span>}
      {linhas ? (
        <textarea id={id} className={ENTRADA} rows={linhas} value={valor} aria-invalid={erro ? true : undefined} aria-describedby={descricoes} onChange={(e) => aoMudar(e.target.value)} />
      ) : (
        <input
          id={id}
          className={ENTRADA}
          value={valor}
          inputMode={inputMode}
          aria-invalid={erro ? true : undefined}
          aria-describedby={descricoes}
          onChange={(e) => aoMudar(e.target.value)}
        />
      )}
      {erro && <p id={`${id}-erro`} className={ERRO}>{erro}</p>}
      {children}
    </div>
  );
}

function Sugestao({ rotulo, texto, aoUsar, children }: { rotulo: string; texto: string; aoUsar: () => void; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {children}
      <p className={cn(AJUDA, "min-w-0 break-all")}>Sugestão: {texto}</p>
      <button type="button" className={SECUNDARIO} aria-label={`Usar a sugestão: ${rotulo}`} onClick={aoUsar}>Usar</button>
    </div>
  );
}

function Cor({ nome, valor, erro, aviso, aoMudar }: {
  nome: NomeDaCor;
  valor: string;
  erro?: string;
  aviso: { cor: string; motivo: string }[];
  aoMudar: (valor: string) => void;
}) {
  const id = `loja-cor-${nome}`;
  const rotulo = NOMES_DAS_CORES[nome];
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className={ROTULO}>{rotulo}</label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="color"
          aria-label={`Escolher: ${rotulo}`}
          // Sem cor escolhida, a amostra apagada não passa por "branco".
          className={cn("h-11 w-11 flex-none cursor-pointer rounded-lg border border-line-200 bg-paper-0 p-1", !valor && "opacity-30")}
          value={/^#[0-9A-Fa-f]{6}$/.test(valor) ? valor.toLowerCase() : "#ffffff"}
          onChange={(e) => aoMudar(e.target.value.toUpperCase())}
        />
        <input
          id={id}
          className={cn(ENTRADA, "w-32")}
          value={valor}
          placeholder="do modelo"
          maxLength={7}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
          onChange={(e) => aoMudar(e.target.value.trim())}
        />
        {valor !== "" && (
          <button type="button" className={SECUNDARIO} aria-label={`Usar a cor do modelo: ${rotulo}`} onClick={() => aoMudar("")}>
            Usar a cor do modelo
          </button>
        )}
      </div>
      {erro && <p id={`${id}-erro`} className={ERRO}>{erro}</p>}
      {aviso.map((a) => (
        <p key={a.motivo} className="flex items-start gap-2 text-13 text-slate-600">
          <span aria-hidden="true" className="h-6 w-6 flex-none rounded border border-line-200" style={{ background: a.cor }} />
          <span>{a.motivo} ({a.cor})</span>
        </p>
      ))}
    </div>
  );
}

/** Só desenha: o estado mora em `DadosDaLoja`. */
export function TelaDosDados({
  form, sugestoes, salvando, modelos, enviandoLogo, aoEnviandoLogo, conflito, aviso, aoMudar, aoSalvar, aoCarregarASalva,
}: PropsDaTelaDosDados) {
  const erros = errosDaLoja(form);
  const daLoja = modelos.flatMap((id) => modeloPronto(id)?.modelo ?? []);
  const avisosDeCor = coresQueVaoAparecer(
    form.cores,
    daLoja.length ? daLoja : Object.values(MODELOS_PRONTOS).map((p) => p.modelo),
  );
  const mudar = <K extends keyof FormDaLoja>(campo: K, valor: FormDaLoja[K]) => aoMudar((f) => ({ ...f, [campo]: valor }));
  const mudarPolitica = (i: number, parte: "nome" | "url", valor: string) =>
    aoMudar((f) => ({ ...f, politicas: f.politicas.map((p, j) => (j === i ? { ...p, [parte]: valor } : p)) }));

  const retirada = form.retirada ?? { nome: "", prazo: "" };

  function sugestao(campo: Exclude<keyof Sugestoes, "logo">, rotulo: string) {
    const valor = sugestoes[campo];
    return valor && !form[campo].trim() ? <Sugestao rotulo={rotulo} texto={valor} aoUsar={() => mudar(campo, valor)} /> : null;
  }

  function texto(campo: Exclude<keyof Sugestoes, "logo">, rotulo: string, extra: Partial<PropsDoTexto> = {}) {
    return (
      <Texto id={`loja-${campo}`} rotulo={rotulo} valor={form[campo]} erro={erros.get(campo)} aoMudar={(v) => mudar(campo, v)} {...extra}>
        {sugestao(campo, rotulo)}
      </Texto>
    );
  }

  const logoSugerido = !form.logo && sugestoes.logo ? sugestoes.logo : null;

  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        aoSalvar();
      }}
    >
      <section aria-labelledby="loja-marca" className="pn-card grid gap-3 rounded-xl p-4">
        <h2 id="loja-marca" className="font-brand text-20 font-bold text-volt-950">Marca</h2>
        {texto("nome", "Nome da loja")}
        <CampoDeFoto
          id="loja-logo"
          rotulo="Logo"
          nome="o logo"
          tipo="lp-logo"
          formato="logo-escura"
          valor={form.logo ? { id: form.logo, foco: null } : null}
          aoMudar={(foto) => mudar("logo", foto?.id ?? null)}
          erro={erros.get("logo")}
          aoEnviando={aoEnviandoLogo}
        />
        {logoSugerido && (
          <Sugestao rotulo="Logo" texto="o logo do link da bio" aoUsar={() => mudar("logo", logoSugerido)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- miniatura já vem do otimizador */}
            <img src={urlDaImagem(logoSugerido, 128) ?? ""} alt="" className="h-12 w-20 rounded-lg border border-line-200 bg-canvas-100 object-contain p-1" />
          </Sugestao>
        )}
        <CampoDeFoto
          id="loja-logoClaro"
          rotulo="Logo para fundo escuro"
          nome="o logo para fundo escuro"
          ajuda="Versão clara, para os topos escuros das páginas. Sem ela, vale o logo acima."
          tipo="lp-logo"
          formato="logo-clara"
          valor={form.logoClaro ? { id: form.logoClaro, foco: null } : null}
          aoMudar={(foto) => mudar("logoClaro", foto?.id ?? null)}
          erro={erros.get("logoClaro")}
          aoEnviando={aoEnviandoLogo}
        />
        <CampoDeFoto
          id="loja-icone"
          rotulo="Ícone do site"
          nome="o ícone do site"
          ajuda="Só o símbolo da loja, de preferência quadrado. Aparece na aba do navegador e, no domínio da loja, ao lado do endereço no Google. Sem ele, vale o logo."
          tipo="lp-logo"
          formato="icone"
          valor={form.icone ? { id: form.icone, foco: null } : null}
          aoMudar={(foto) => mudar("icone", foto?.id ?? null)}
          erro={erros.get("icone")}
          aoEnviando={aoEnviandoLogo}
        />
        {(Object.keys(NOMES_DAS_CORES) as NomeDaCor[]).map((c) => (
          <Cor
            key={c}
            nome={c}
            valor={form.cores[c]}
            erro={erros.get(`cores.${c}`)}
            aviso={avisosDeCor.filter((a) => a.campo === c)}
            aoMudar={(v) => aoMudar((f) => ({ ...f, cores: { ...f.cores, [c]: v } }))}
          />
        ))}
      </section>

      <section aria-labelledby="loja-contato" className="pn-card grid gap-3 rounded-xl p-4">
        <h2 id="loja-contato" className="font-brand text-20 font-bold text-volt-950">Dados e contato</h2>
        {texto("cnpj", "CNPJ", { aoMudar: (v) => mudar("cnpj", mascaraDoCnpj(v)) })}
        {texto("endereco", "Endereço", { linhas: 3, ajuda: "A rua na primeira linha; bairro e cidade nas outras." })}
        {texto("whatsapp", "WhatsApp", { inputMode: "tel", ajuda: "Com o DDD." })}
        {texto("instagram", "Instagram")}
      </section>

      <section aria-labelledby="loja-retirada" className="pn-card grid gap-3 rounded-xl p-4">
        <h2 id="loja-retirada" className="font-brand text-20 font-bold text-volt-950">Retirada na loja</h2>
        <p className={AJUDA}>
          Aparece de graça no cálculo do frete das suas páginas. Vazio, não aparece. Ligue a retirada também na Yampi: é lá que a pessoa escolhe a entrega na hora de pagar.
        </p>
        <Texto
          id="loja-retirada-nome"
          rotulo="Como a opção aparece"
          ajuda="Ex.: Retirar na loja"
          valor={retirada.nome}
          erro={erros.get("retirada.nome")}
          aoMudar={(nome) => mudar("retirada", { ...retirada, nome })}
        />
        <Texto
          id="loja-retirada-prazo"
          rotulo="Quando fica pronto"
          ajuda="Ex.: Pronto para retirar em 1 dia útil"
          valor={retirada.prazo}
          erro={erros.get("retirada.prazo")}
          aoMudar={(prazo) => mudar("retirada", { ...retirada, prazo })}
        />
      </section>

      <section aria-labelledby="loja-politicas" className="pn-card grid gap-3 rounded-xl p-4">
        <h2 id="loja-politicas" className="font-brand text-20 font-bold text-volt-950">Políticas</h2>
        <p className={AJUDA}>Trocas, entrega, privacidade. Até 8. Não tem a página? Você pode criar em Páginas, com o modelo Página de texto.</p>
        {form.politicas.map((p, i) => (
          <fieldset key={i} className="grid gap-2 border-t border-line-200 pt-2">
            <legend className="sr-only">Política {i + 1}</legend>
            <Texto id={`loja-politica-${i}-nome`} rotulo="Nome" valor={p.nome} erro={erros.get(`politicas.${i}.nome`)} aoMudar={(v) => mudarPolitica(i, "nome", v)} />
            <Texto id={`loja-politica-${i}-url`} rotulo="Link" inputMode="url" valor={p.url} erro={erros.get(`politicas.${i}.url`)} aoMudar={(v) => mudarPolitica(i, "url", v)} />
            <button
              type="button"
              className={cn(SECUNDARIO, "justify-self-start")}
              aria-label={`Remover a política ${i + 1}`}
              onClick={() => mudar("politicas", form.politicas.filter((_, j) => j !== i))}
            >
              Remover
            </button>
          </fieldset>
        ))}
        {form.politicas.length < MAX_POLITICAS && (
          <button type="button" className={cn(SECUNDARIO, "justify-self-start")} onClick={() => mudar("politicas", [...form.politicas, { nome: "", url: "" }])}>
            Adicionar política
          </button>
        )}
      </section>

      <section aria-labelledby="loja-medicao" className="pn-card grid gap-3 rounded-xl p-4">
        <h2 id="loja-medicao" className="font-brand text-20 font-bold text-volt-950">Medição de anúncios</h2>
        {texto("pixel", "Pixel da Meta (número de identificação)", { inputMode: "numeric" })}
        {texto("ga4", "Google Analytics (começa com G-)")}
      </section>

      {conflito && (
        <div role="alert" className="pn-aviso flex flex-wrap items-center gap-3 rounded-[var(--radius-control)]">
          <p className="min-w-0 flex-1">Outra pessoa salvou antes. O que você digitou continua na tela.</p>
          <button type="button" className={SECUNDARIO} onClick={aoCarregarASalva}>Carregar a versão salva</button>
        </div>
      )}
      <p aria-live="polite" className={cn("text-13", aviso?.problema ? "font-semibold text-danger-700" : "text-slate-600")}>
        {aviso?.texto}
      </p>
      <button type="submit" className={cn(PRIMARIO, "justify-self-start")} disabled={salvando || enviandoLogo}>
        {salvando ? "Salvando…" : "Salvar"}
      </button>
    </form>
  );
}

type Carga = "carregando" | "ok" | "erro" | "nao_achou";

/** A tela "Dados da loja": preenchida uma vez, usada por todas as páginas. */
export function DadosDaLoja() {
  const [carga, setCarga] = useState<Carga>("carregando");
  const [form, setForm] = useState<FormDaLoja | null>(null);
  const [salvo, setSalvo] = useState<FormDaLoja | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);
  const [sugestoes, setSugestoes] = useState<Sugestoes>({});
  const [salvando, setSalvando] = useState(false);
  // São dois logos e o ícone: o Salvar espera todos os envios.
  const [logosSubindo, setLogosSubindo] = useState(0);
  const enviandoLogo = logosSubindo > 0;
  const [modelos, setModelos] = useState<string[]>([]);
  const [conflito, setConflito] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const sujo = form !== null && JSON.stringify(form) !== JSON.stringify(salvo);
  const folhaDeSaida = useGuardaDeSaida(sujo || enviandoLogo, "O que você mudou nos dados da loja e ainda não salvou vai se perder.");

  /** Na recarga, o que está na tela fica até a resposta chegar. */
  const carregar = useCallback(async () => {
    try {
      const r = await authenticatedFetch(URL_DA_API, { cache: "no-store" });
      if (r.status === 404) return setCarga("nao_achou");
      if (!r.ok) throw new Error();
      const corpo = (await r.json()) as RespostaDaLoja;
      const lido = formDaLoja(corpo.marca, corpo.rastreio);
      setForm(lido);
      setSalvo(lido);
      setAtualizadoEm(corpo.atualizadoEm);
      setSugestoes(corpo.sugestoes);
      setModelos(corpo.modelos ?? []);
      setConflito(false);
      setAviso(null);
      setCarga("ok");
    } catch {
      setCarga((c) => (c === "ok" ? c : "erro"));
      setAviso({ texto: "Não deu para carregar a versão salva. Tente de novo.", problema: true });
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function carregarASalva() {
    const ok = await pedirConfirmacao({
      titulo: "Carregar a versão salva?",
      texto: "O que você digitou e não foi salvo vai se perder.",
      rotulo: "Carregar a versão salva",
      destrutivo: true,
    });
    if (ok) void carregar();
  }

  async function salvar() {
    if (!form || salvando || enviandoLogo) return;
    const enviado = form;
    setSalvando(true);
    setAviso({ texto: "Salvando…", problema: false });
    try {
      const corpo: CorpoDoPutDaLoja = { atualizadoEm, form: enviado };
      const r = await authenticatedFetch(URL_DA_API, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const lido = (await r.json().catch(() => null)) as (RespostaDoPutDaLoja & { error?: string; motivo?: string }) | null;
      if (r.status === 409 && lido?.motivo === "rev") {
        setConflito(true);
        return setAviso({ texto: "Não salvou: outra pessoa salvou antes.", problema: true });
      }
      if (!r.ok || !lido) return setAviso({ texto: lido?.error ?? NAO_SALVOU, problema: true });
      const gravado = formDaLoja(lido.marca, lido.rastreio);
      setSalvo(gravado);
      setAtualizadoEm(lido.atualizadoEm);
      setConflito(false);
      // Quem digitou durante o envio não perde o que escreveu.
      setForm((atual) => (atual === enviado ? formDepoisDeSalvar(gravado, enviado, lido.naoSalvos) : atual));
      setAviso(
        lido.naoSalvos.length
          ? { texto: `Salvo, menos: ${nomesDosCampos(lido.naoSalvos).join(", ")}. Corrija e salve de novo.`, problema: true }
          : { texto: "Dados da loja salvos.", problema: false },
      );
      if (typeof BroadcastChannel !== "undefined") {
        const canal = new BroadcastChannel(CANAL_DADOS_DA_LOJA);
        canal.postMessage("salvo");
        canal.close();
      }
    } catch {
      setAviso({ texto: NAO_SALVOU, problema: true });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-4">
      <Link href="/painel/pages" className="inline-flex min-h-11 items-center gap-1.5 text-15 font-semibold text-slate-600 hover:text-volt-950">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Páginas
      </Link>
      <h1 className="font-brand text-[22px] font-bold leading-tight text-volt-950">Dados da loja</h1>
      <p className="mb-3 text-13 text-slate-600">Preencha uma vez. Todas as suas páginas usam estes dados.</p>
      {carga === "carregando" && (
        <div role="status">
          <span className="sr-only">Carregando os dados da loja…</span>
          <div aria-hidden="true" className="pn-skeleton h-72 rounded-xl" />
        </div>
      )}
      {carga === "erro" && (
        <ErroDeCarga
          titulo="Não deu para carregar os dados da loja."
          aoTentarDeNovo={() => {
            setCarga("carregando");
            void carregar();
          }}
        />
      )}
      {carga === "nao_achou" && (
        <div className="pn-card rounded-xl p-6">
          <p className="text-15 text-volt-950">Página não encontrada.</p>
          <Link href="/painel/pages" className={cn(SECUNDARIO, "mt-3")}>Voltar para Páginas</Link>
        </div>
      )}
      {carga === "ok" && form && (
        <TelaDosDados
          form={form}
          sugestoes={sugestoes}
          salvando={salvando}
          modelos={modelos}
          enviandoLogo={enviandoLogo}
          aoEnviandoLogo={(sim) => setLogosSubindo((n) => n + (sim ? 1 : -1))}
          conflito={conflito}
          aviso={aviso}
          aoMudar={(muda) => {
            setAviso(null);
            setForm((f) => f && muda(f));
          }}
          aoSalvar={() => void salvar()}
          aoCarregarASalva={() => void carregarASalva()}
        />
      )}
      {folhaDeConfirmacao}
      {folhaDeSaida}
    </div>
  );
}
