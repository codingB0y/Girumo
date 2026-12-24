"use client";

import React, { useEffect, useRef, useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import {
  COMO_SOLTAR, ENTENDI_AS_LISTAS, HISTORICO, O_QUE_FICA, O_QUE_LE, O_QUE_MUDA, PRECISA_DE, VOLTA,
  type EstadoDoWhatsappNaTela, type NumeroNaTela, type SituacaoNaTela,
} from "@/lib/jornada/conversa/contrato";
import { haQuanto } from "@/lib/jornada/fontes";
import { cn } from "@/lib/utils";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Aviso, Cartao, PRINCIPAL, useLeitura, type Recado } from "./comum";

const ROTA = "/api/jornada/whatsapp";
/** O sino e a volta da conexão chegam com esta âncora (`jornada-whatsapp.ts`, `conversa/rotas.ts`). */
const ANCORA = "whatsapp-do-atendimento";

const ehEstado = (v: unknown): v is EstadoDoWhatsappNaTela => {
  const e = v as { liberada?: unknown; numeros?: unknown } | null;
  return e?.liberada === false || (e?.liberada === true && Array.isArray(e.numeros));
};

const SITUACAO: Record<SituacaoNaTela, { texto: string; cor: string; ponto: string }> = {
  ligado: { texto: "Ligado", cor: "text-success-700", ponto: "bg-success-700" },
  caiu: { texto: "Caiu", cor: "text-danger-700", ponto: "bg-danger-700" },
  conectando: { texto: "Falta terminar na Meta", cor: "text-slate-600", ponto: "bg-slate-600" },
  nao_ligado: { texto: "Não ligado", cor: "text-slate-600", ponto: "bg-slate-600" },
};

const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const conversas = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "conversa" : "conversas"}`;

function Lista({ titulo, itens }: { titulo: string; itens: readonly string[] }) {
  return (
    <div>
      <h4 className="text-15 font-semibold text-volt-950">{titulo}</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-15 text-volt-950">
        {itens.map((t) => <li key={t}>{t}</li>)}
      </ul>
    </div>
  );
}

/** O que muda no aplicativo, dito antes. O botão só anda com a caixa das listas marcada. */
export function AntesDeConectar({ numero, ocupado, aoConectar, aoFechar }: {
  numero: NumeroNaTela; ocupado: boolean; aoConectar: () => void; aoFechar: () => void;
}) {
  const [entendi, setEntendi] = useState(false);
  return (
    <div className="mt-3 space-y-4 rounded-lg bg-canvas-100 p-4">
      <h3 className="font-brand text-16 font-bold text-volt-950">Antes de conectar o {numero.texto}</h3>
      <Lista titulo="O que muda neste número" itens={O_QUE_MUDA} />
      <Lista titulo="O que fica igual" itens={O_QUE_FICA} />
      <Lista titulo="Na hora de conectar" itens={[PRECISA_DE, HISTORICO]} />
      <p className={AJUDA}>{O_QUE_LE}</p>
      <label className="flex min-h-11 items-center gap-3 text-15 font-semibold text-volt-950">
        <input type="checkbox" className="h-5 w-5 shrink-0" checked={entendi} onChange={(e) => setEntendi(e.target.checked)} />
        {ENTENDI_AS_LISTAS}
      </label>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={!entendi || ocupado} onClick={aoConectar} className={PRINCIPAL}>
          {ocupado ? "Abrindo a Meta…" : "Continuar para a Meta"}
        </button>
        <button type="button" onClick={aoFechar} className={BOTAO}>Agora não</button>
      </div>
    </div>
  );
}

export type AcoesDoWhatsapp = { abrir: (chave: string | null) => void; conectar: (chave: string) => void; desligar: (n: NumeroNaTela) => void };

function Numero({ n, agora, podeMudar, aberto, ocupado, acoes }: {
  n: NumeroNaTela; agora: Date; podeMudar: boolean; aberto: boolean; ocupado: boolean; acoes: AcoesDoWhatsapp;
}) {
  const s = SITUACAO[n.situacao];
  const contou = n.situacao === "ligado" || n.situacao === "caiu";
  return (
    <li data-numero={n.id ?? undefined} className="border-b border-line-200 py-4 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64 space-y-1">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-data text-15 font-semibold text-volt-950">{n.texto}</span>
            <span className={cn("inline-flex items-center gap-2 text-13 font-medium", s.cor)}>
              <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", s.ponto)} />
              {s.texto}
            </span>
          </p>
          {contou && (
            <p className={AJUDA}>
              {n.desde && `Desde ${dia(n.desde)}. `}
              {n.ultimoSinal ? `Última mensagem ${haQuanto(n.ultimoSinal, agora)}.` : "Nenhuma mensagem ainda."}
            </p>
          )}
          {contou && <p className="text-15 text-volt-950">{conversas(n.hoje)} hoje · {conversas(n.sete)} em 7 dias</p>}
          {n.motivo && <p className="text-15 text-danger-700">{n.motivo}</p>}
        </div>
        {podeMudar && (
          <div className="flex flex-wrap gap-2">
            {n.situacao !== "ligado" && !aberto && (
              <button type="button" disabled={ocupado} onClick={() => acoes.abrir(n.chave)} aria-label={`Conectar o ${n.texto}`} className={BOTAO}>
                {n.situacao === "caiu" ? "Conectar de novo" : "Conectar"}
              </button>
            )}
            {n.id && (
              <button type="button" disabled={ocupado} onClick={() => acoes.desligar(n)} aria-label={`${contou ? "Desligar" : "Cancelar"} o ${n.texto}`} className={BOTAO}>
                {contou ? "Desligar" : "Cancelar"}
              </button>
            )}
          </div>
        )}
      </div>
      {aberto && podeMudar && <AntesDeConectar numero={n} ocupado={ocupado} aoConectar={() => acoes.conectar(n.chave)} aoFechar={() => acoes.abrir(null)} />}
    </li>
  );
}

export function CartaoDoWhatsapp({ estado, agora, aberto, ocupado, recado, acoes }: {
  estado: EstadoDoWhatsappNaTela; agora: Date; aberto: string | null; ocupado: boolean; recado: Recado; acoes: AcoesDoWhatsapp;
}) {
  if (!estado.liberada) return null;
  const { numeros, podeMudar } = estado;
  return (
    <Cartao titulo="WhatsApp do atendimento" ajuda="Quantas conversas chegam em cada número da loja, pela API oficial da Meta. As vendedoras continuam no aplicativo.">
      <Aviso recado={recado} />
      {numeros.length === 0 ? (
        <p className={AJUDA}>Primeiro salve os telefones em &quot;Números da sua loja&quot;, nesta página.</p>
      ) : (
        <ul>
          {numeros.map((n) => (
            <Numero key={n.chave} n={n} agora={agora} podeMudar={podeMudar} aberto={aberto === n.chave} ocupado={ocupado} acoes={acoes} />
          ))}
        </ul>
      )}
      {!podeMudar && <p className={AJUDA}>Só o dono ou a administração da loja pode conectar ou desligar.</p>}
    </Cartao>
  );
}

async function pedir(metodo: "POST" | "DELETE", caminho: string, corpo: unknown): Promise<{ ok: true; corpo: Record<string, unknown> } | { ok: false; erro: string }> {
  try {
    const r = await fetch(caminho, { method: metodo, headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    const lido = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    if (r.ok) return { ok: true, corpo: lido ?? {} };
    return { ok: false, erro: typeof lido?.error === "string" ? lido.error : "Não deu certo. Tente de novo." };
  } catch {
    return { ok: false, erro: "Sem conexão. Tente de novo." };
  }
}

/** Só a loja com a liberação do admin monta este cartão: nas outras, nem o pedido sai. `numeros`: mudaram na tela, lê de novo. */
export function WhatsappDoAtendimento({ numeros }: { numeros?: string }) {
  const { dados, falhou, carregar } = useLeitura(ROTA, ehEstado);
  const [recado, setRecado] = useState<Recado>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const bloco = useRef<HTMLDivElement>(null);
  const lido = dados !== null;

  const antes = useRef(numeros);
  useEffect(() => {
    if (antes.current !== undefined && antes.current !== numeros) carregar();
    antes.current = numeros;
  }, [numeros, carregar]);

  // A volta da conexão (`?whatsapp=`): mostra uma vez e tira da URL. `?numero=` é só para o sino separar um número do outro.
  useEffect(() => {
    const url = new URL(window.location.href);
    const retorno = url.searchParams.get("whatsapp");
    if (retorno !== null && Object.hasOwn(VOLTA, retorno)) setRecado(VOLTA[retorno as keyof typeof VOLTA]);
    if (retorno === null && !url.searchParams.has("numero")) return;
    url.searchParams.delete("whatsapp");
    url.searchParams.delete("numero");
    window.history.replaceState(null, "", url);
  }, []);
  useEffect(() => {
    if (!lido || window.location.hash !== `#${ANCORA}`) return;
    bloco.current?.scrollIntoView({ block: "center" });
    bloco.current?.focus({ preventScroll: true });
  }, [lido]);

  async function conectar(chave: string) {
    setOcupado(true);
    setRecado(null);
    const r = await pedir("POST", `${ROTA}/conectar`, { chave, entendiAsListas: true });
    // Indo para a Meta, o botão fica travado até a página trocar.
    if (r.ok && typeof r.corpo.authUrl === "string") return window.location.assign(r.corpo.authUrl);
    setOcupado(false);
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    setAberto(null);
    setRecado(VOLTA.conectado);
    carregar();
  }

  async function desligar(n: NumeroNaTela) {
    const contou = n.situacao === "ligado" || n.situacao === "caiu";
    const ok = await pedirConfirmacao({
      titulo: contou ? `Desligar o ${n.texto}` : `Cancelar a conexão do ${n.texto}`,
      texto: contou
        ? `A Girumo para de receber avisos deste número, e o que já contou fica. O aplicativo continua funcionando. Para soltar o número também na Meta e ter as listas de transmissão de volta, faça no celular: ${COMO_SOLTAR}`
        : "Nada muda no aplicativo. Dá para começar de novo quando quiser.",
      rotulo: contou ? "Desligar" : "Cancelar conexão",
      destrutivo: contou,
    });
    if (!ok || !n.id) return;
    setOcupado(true);
    const r = await pedir("DELETE", ROTA, { id: n.id });
    setOcupado(false);
    setRecado(r.ok ? { erro: false, texto: contou ? `Desligado. Para soltar também na Meta: ${COMO_SOLTAR}` : "Cancelado." } : { erro: true, texto: r.erro });
    if (r.ok) carregar();
  }

  return (
    <div id={ANCORA} ref={bloco} tabIndex={-1} className="min-w-0">
      {falhou ? (
        <ErroDeCarga titulo="Não deu para carregar o WhatsApp do atendimento." aoTentarDeNovo={carregar} />
      ) : dados ? (
        <CartaoDoWhatsapp estado={dados} agora={new Date()} aberto={aberto} ocupado={ocupado} recado={recado} acoes={{ abrir: setAberto, conectar, desligar }} />
      ) : (
        <div role="status" aria-label="Carregando o WhatsApp do atendimento" className="pn-skeleton h-48 rounded-xl" />
      )}
      {folhaDeConfirmacao}
    </div>
  );
}
