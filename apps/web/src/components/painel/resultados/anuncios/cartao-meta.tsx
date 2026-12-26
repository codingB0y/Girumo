"use client";

// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de aba-anuncios.tsx).
import React, { useCallback, useEffect, useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { ehForaDoPlano } from "@/lib/billing/fora-do-plano-texto";
import type { ContaDaTela, EstadoDaMetaNaTela, RetornoDaMeta } from "@/lib/jornada/gasto/meta-contrato";
import { avisoAoDesconectar } from "@/lib/jornada/publicos/tela";
import { custo } from "@/lib/resultados/anuncios-tela";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const ROTA = "/api/anuncios/meta";
const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const BASE = `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg px-4 text-15 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const PRIMARIO = `${BASE} bg-cobalt-500 text-paper-0 hover:bg-cobalt-700`;
const SECUNDARIO = `${BASE} border border-line-200 bg-paper-0 text-volt-950 hover:border-slate-600`;
const AJUDA = "text-13 text-slate-600";
const CARTAO = "rounded-xl border border-line-200 bg-paper-0 px-4 py-5 md:px-6";

const VOLTA: Record<RetornoDaMeta, string> = {
  conectado: "Conectado. O gasto aparece aqui depois da próxima leitura, em até 6 horas.",
  erro_estado: "A conexão demorou demais ou começou em outra conta. Tente conectar de novo.",
  erro_cancelado: "A conexão foi cancelada na Meta.",
  erro_conta: "Nenhuma conta de anúncios veio da Meta. Conecte de novo e escolha a conta.",
  erro_liberacao: "A conexão com a Meta não está liberada para esta loja.",
  erro_zernio: "Não deu para concluir a conexão agora. Tente de novo.",
  erro_sessao: "Sua conta não pode conectar anúncios. Peça a quem administra a loja.",
};

export type AcoesDaMeta = {
  conectar: () => void;
  desconectar: () => void;
  incluir: (contaId: string, incluida: boolean) => void;
  imposto: (contaId: string, pct: number | null) => void;
};

const porcento = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const quando = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }) : null;
const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function Conta({ conta, sugerido, ocupado, acoes }: { conta: ContaDaTela; sugerido: number; ocupado: boolean; acoes: AcoesDaMeta }) {
  const [digitado, setDigitado] = useState(porcento(sugerido));
  const pct = Number(digitado.trim().replace(",", "."));
  const vale = digitado.trim() !== "" && Number.isFinite(pct) && pct >= 0 && pct <= 100;
  const nome = conta.nome ?? conta.id;
  const lida = quando(conta.ultimaLeitura);
  return (
    <li className="grid gap-2 rounded-lg bg-canvas-100 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words text-15 font-semibold text-volt-950">{nome}</p>
        <label className="flex min-h-11 items-center gap-2 text-15 text-volt-950">
          <input
            type="checkbox"
            className="h-5 w-5 accent-cobalt-500"
            checked={conta.incluida}
            disabled={ocupado}
            onChange={(e) => acoes.incluir(conta.id, e.target.checked)}
          />
          Entra na soma
        </label>
      </div>
      <p className={AJUDA}>{lida ? `Lido em ${lida}.` : "Ainda não foi lida."}</p>
      {conta.erro && <p className="text-13 font-medium text-danger-700">{conta.erro}</p>}
      {conta.aviso && <p className="text-13 font-medium text-volt-950">{conta.aviso}</p>}
      {conta.impostoPct === null ? (
        <div className="flex flex-wrap items-end gap-2">
          <p className="w-full text-13 text-volt-950">O gasto está sem imposto. A Meta costuma cobrar imposto por cima:</p>
          <label className="grid gap-1 text-13 text-slate-600">
            Imposto (%)
            <input
              type="text"
              inputMode="decimal"
              value={digitado}
              onChange={(e) => setDigitado(e.target.value)}
              className={`min-h-11 w-28 rounded-lg border border-line-200 bg-paper-0 px-3 text-[16px] text-volt-950 ${FOCO}`}
            />
          </label>
          <button type="button" disabled={ocupado || !vale} onClick={() => acoes.imposto(conta.id, Math.round(pct * 100) / 100)} className={SECUNDARIO}>
            Confirmar imposto
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-13 text-volt-950">Com imposto de {porcento(conta.impostoPct)}% por cima.</p>
          <button type="button" disabled={ocupado} onClick={() => acoes.imposto(conta.id, null)} className={SECUNDARIO}>
            Tirar o imposto
          </button>
        </div>
      )}
    </li>
  );
}

export function VistaDaMeta({ estado, ocupado, erro, mensagem, acoes }: {
  estado: EstadoDaMetaNaTela;
  ocupado: boolean;
  erro: string | null;
  mensagem: string | null;
  acoes: AcoesDaMeta;
}) {
  if (!("contas" in estado)) return null;
  const conectar = estado.liberada && (!estado.conectada || estado.reautorizar);
  // Fora do plano: só a conexão (reconectar e desconectar). Nada que prometa gasto na tela.
  const travada = estado.foraDoPlano !== undefined;
  return (
    <section aria-labelledby="meta-titulo" className={cn(CARTAO, "grid gap-3.5")}>
      <div>
        <h2 id="meta-titulo" className="font-brand text-20 font-bold text-volt-950">
          Gasto automático da Meta
        </h2>
        {!travada && <p className={AJUDA}>A Girumo só lê o gasto. Não cria, não muda e não pausa anúncio.</p>}
      </div>
      {mensagem && !(travada && mensagem === VOLTA.conectado) && (
        <p role="status" className="pn-aviso rounded-lg">
          {mensagem}
        </p>
      )}
      {erro && (
        <p role="alert" className="text-13 font-medium text-danger-700">
          {erro}
        </p>
      )}
      {travada && !estado.reautorizar && <p className="text-15 text-volt-950">A Meta continua conectada.</p>}
      {estado.reautorizar && <p className="text-15 text-danger-700">A conexão caiu e o gasto parou de atualizar.</p>}
      {conectar && (
        <div>
          <button type="button" disabled={ocupado} onClick={acoes.conectar} className={PRIMARIO}>
            {estado.conectada ? "Conectar de novo" : "Conectar"}
          </button>
        </div>
      )}
      {estado.conectada && !travada && estado.contas.length === 0 && (
        <p className={AJUDA}>Conectado. As contas e o gasto aparecem depois da próxima leitura, em até 6 horas.</p>
      )}
      {estado.contas.length > 0 && (
        <ul className="grid gap-2.5">
          {estado.contas.map((c) => (
            <Conta key={c.id} conta={c} sugerido={estado.impostoSugerido} ocupado={ocupado} acoes={acoes} />
          ))}
        </ul>
      )}
      {estado.campanhas.length > 0 && (
        <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Gasto lido por campanha">
          <table className="w-full text-left">
            <thead>
              <tr className="text-13 text-slate-600">
                <th scope="col" className="py-2 pr-3 font-semibold">Campanha</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">7 dias</th>
                <th scope="col" className="py-2 text-right font-semibold">30 dias</th>
              </tr>
            </thead>
            <tbody>
              {estado.campanhas.map((c) => (
                <tr key={c.nome} className="border-t border-line-200 text-15 text-volt-950">
                  <th scope="row" className="break-words py-2 pr-3 font-medium">{c.nome}</th>
                  <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{custo(c.sete)}</td>
                  <td className="whitespace-nowrap py-2 text-right tabular-nums">{custo(c.trinta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {estado.trocados.length > 0 && (
        <div>
          <p className={AJUDA}>Gasto lançado à mão e gasto automático nunca somam. Nos dias já lidos, o lançamento à mão sai da conta:</p>
          <ul className="mt-1 grid gap-1 text-13 text-volt-950">
            {estado.trocados.map((t, i) => (
              <li key={`${t.campanha}-${i}`} className="break-words">
                {t.campanha}, de {dia(t.de)} a {dia(t.ate)}: trocado pelo automático
              </li>
            ))}
          </ul>
        </div>
      )}
      {estado.conectada && (
        <div>
          {/* `aria-disabled`: o foco fica no botão enquanto as listas são lidas. */}
          <button type="button" aria-disabled={ocupado} onClick={ocupado ? undefined : acoes.desconectar} className={cn(SECUNDARIO, "aria-disabled:cursor-not-allowed aria-disabled:opacity-45")}>
            Desconectar
          </button>
        </div>
      )}
    </section>
  );
}

const temForma = (v: unknown): v is EstadoDaMetaNaTela =>
  typeof v === "object" && v !== null && typeof (v as { conectada?: unknown }).conectada === "boolean";

/** Desconectar deixa na Meta as listas de públicos que já foram mandadas: a pergunta avisa antes. */
async function avisoDasListas(): Promise<string | null> {
  try {
    const r = await authenticatedFetch("/api/jornada/publicos", { cache: "no-store" });
    return avisoAoDesconectar(r.status, await r.json().catch(() => null));
  } catch {
    return avisoAoDesconectar(null, null);
  }
}

/** Só quem tem `ads:manage` monta este cartão. Loja sem liberação não vê nada; falha de leitura também não quebra a aba. */
export function CartaoDaMeta({ aoMudar }: { aoMudar: () => void }) {
  const [estado, setEstado] = useState<EstadoDaMetaNaTela | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();

  const carregar = useCallback(async () => {
    try {
      const r = await authenticatedFetch(ROTA, { cache: "no-store" });
      const corpo: unknown = await r.json();
      if (r.ok && temForma(corpo)) setEstado(corpo);
      // Desconectou uma loja fora do plano: não há mais o que mostrar.
      else if (r.status === 403 && ehForaDoPlano(corpo)) setEstado(null);
    } catch {
      // Sem resposta, o cartão fica como está; o resto da aba não depende dele.
    }
  }, []);

  useEffect(() => {
    // A volta da conexão (`?meta=`): mostra uma vez e tira o parâmetro da URL.
    const url = new URL(window.location.href);
    const retorno = url.searchParams.get("meta");
    if (retorno !== null) {
      if (Object.hasOwn(VOLTA, retorno)) setMensagem(VOLTA[retorno as RetornoDaMeta]);
      url.searchParams.delete("meta");
      window.history.replaceState(null, "", url);
    }
    void carregar();
  }, [carregar]);

  async function pedir(metodo: string, caminho: string, corpo?: unknown): Promise<Record<string, unknown> | null> {
    setOcupado(true);
    setErro(null);
    setMensagem(null);
    try {
      const r = await authenticatedFetch(caminho, {
        method: metodo,
        ...(corpo ? { headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) } : {}),
      });
      const lido = (await r.json().catch(() => null)) as Record<string, unknown> | null;
      if (!r.ok) {
        setErro(typeof lido?.error === "string" ? lido.error : "Não deu certo. Tente de novo.");
        return null;
      }
      return lido ?? {};
    } catch {
      setErro("Sem conexão. Tente de novo.");
      return null;
    } finally {
      setOcupado(false);
    }
  }

  async function mudou(feito: unknown) {
    if (!feito) return;
    await carregar();
    aoMudar();
  }

  const acoes: AcoesDaMeta = {
    conectar: async () => {
      const r = await pedir("POST", `${ROTA}/conectar`);
      if (typeof r?.authUrl === "string") window.location.assign(r.authUrl);
      else await mudou(r);
    },
    desconectar: async () => {
      setOcupado(true);
      const listas = await avisoDasListas();
      setOcupado(false);
      const ok = await pedirConfirmacao({
        titulo: "Desconectar a Meta",
        texto: ["O gasto para de atualizar. O que já foi lido continua guardado.", listas].filter(Boolean).join(" "),
        rotulo: "Desconectar",
        destrutivo: true,
      });
      if (ok) await mudou(await pedir("DELETE", ROTA));
    },
    incluir: async (contaId, incluida) => mudou(await pedir("PATCH", ROTA, { contaId, incluida })),
    imposto: async (contaId, impostoPct) => mudou(await pedir("PATCH", ROTA, { contaId, impostoPct })),
  };

  return (
    <>
      {estado && <VistaDaMeta estado={estado} ocupado={ocupado} erro={erro} mensagem={mensagem} acoes={acoes} />}
      {folhaDeConfirmacao}
    </>
  );
}
