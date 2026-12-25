// React no escopo: o tsx do teste usa o runtime clássico de JSX.
import React, { type ReactNode, type Ref } from "react";

import { BOTAO, CARTAO } from "@/components/painel/resultados/funil/alternar";
import { ANEL_DE_FOCO } from "@/components/painel/vendas/itens-da-venda";
import { linkParaChamar } from "@/lib/chat/conversas";
import { dayBR, dayBROf, diaMesBR, horaBR } from "@/lib/date-br";
import type { FichaDaPessoa } from "@/lib/jornada/pessoas";
import {
  avisoDoTeto, comoSabeQueEAMesma, linhaDoTempo, nomeDaPessoa, PALAVRA_DA_CERTEZA, resumoDaPessoa, type EventoDaLinha,
} from "@/lib/jornada/tela-clientes";
import { formatPhoneBR } from "@/lib/phone";
import { cn } from "@/lib/utils";

export type PropsDaFicha = {
  ficha: FichaDaPessoa;
  agora: Date;
  /** Unir, baixar e esquecer: só quem tem `settings:connection`. */
  podeMudar: boolean;
  baixando: boolean;
  erroDoBaixar: string;
  aoUnir: () => void;
  aoBaixar: () => void;
  aoEsquecer: () => void;
  /** O "Ligar à venda" da tela de Vendas, para o pedido sem origem (`orders.id`). */
  ligarVenda: (pedidoId: string) => ReactNode;
  refDoTitulo?: Ref<HTMLHeadingElement>;
};

const COR_DO_EVENTO: Record<EventoDaLinha["tipo"], string> = {
  visita: "bg-cobalt-500", contato: "bg-warning-700", pedido: "bg-volt-950", pago: "bg-success-700",
};
const LEGENDA: readonly (readonly [EventoDaLinha["tipo"], string])[] = [
  ["visita", "Visita"], ["contato", "Contato"], ["pedido", "Pedido"], ["pago", "Pagamento"],
];

/** "02/12" no ano de agora; "02/12/2025" fora dele. */
const dia = (iso: string, agora: Date): string => {
  const completo = dayBROf(iso) ?? "";
  const curto = diaMesBR(iso) ?? "";
  return completo.slice(0, 4) === dayBR(agora).slice(0, 4) ? curto : `${curto}/${completo.slice(0, 4)}`;
};

function Cartao({ rotulo, valor, nota }: { rotulo: string; valor: string; nota: string }) {
  return (
    <div className={cn(CARTAO, "min-w-0 px-3 py-2.5")}>
      <dt className="text-12 text-slate-600">{rotulo}</dt>
      <dd className="break-words font-brand text-15 font-bold text-volt-950">{valor}</dd>
      {nota && <dd className="text-12 text-slate-600">{nota}</dd>}
    </div>
  );
}

function Momento({ e, p, ultimo }: { e: EventoDaLinha; p: PropsDaFicha; ultimo: boolean }) {
  return (
    <li data-montado={e.montado} className="grid grid-cols-[52px_12px_minmax(0,1fr)] gap-x-2.5">
      <p className="text-right font-data text-12 tabular-nums text-slate-600">
        <span className="block">{dia(e.em, p.agora)}</span>
        <span className="block">{horaBR(e.em)}</span>
      </p>
      <div aria-hidden="true" className="relative flex justify-center">
        <span
          className={cn(
            "z-10 mt-1 h-3 w-3 rounded-full",
            e.montado ? "border-2 border-dashed border-warning-700 bg-paper-0" : COR_DO_EVENTO[e.tipo],
          )}
        />
        {!ultimo && <span className="absolute bottom-0 top-4 w-px bg-line-200" />}
      </div>
      <div className={cn("min-w-0 pb-4", e.montado && "mb-3 rounded-lg border border-dashed border-line-200 px-2.5 py-2")}>
        <h4 className="text-[14px] font-semibold text-volt-950">{e.titulo}</h4>
        {e.montado && (
          <p className="mb-1 inline-block rounded bg-porta-ativa px-1.5 text-12 font-semibold text-volt-950">Montado depois</p>
        )}
        {e.linhas.map((linha, i) => (
          <p key={i} className="break-words text-13 text-slate-600">{linha}</p>
        ))}
        {e.certeza !== null && (
          <p className="mt-0.5 text-12 text-slate-600">
            <span className="font-semibold text-volt-950">{`Certeza: ${PALAVRA_DA_CERTEZA[e.certeza]}`}</span>
            {e.porQue ? ` · ${e.porQue}` : ""}
          </p>
        )}
        {e.ligarAVenda && (
          <div className="mt-2 overflow-hidden rounded-lg border border-line-200 bg-paper-0">
            <p className="px-4 pb-1 pt-3 text-13 font-semibold text-warning-700">Esta venda ainda não tem origem.</p>
            {p.ligarVenda(e.ligarAVenda)}
          </div>
        )}
      </div>
    </li>
  );
}

const LINK = "min-h-11 text-13 font-semibold underline underline-offset-2 aria-disabled:opacity-50";

/** A ficha de uma pessoa. Só desenha: nome, campanha e produto saem como texto. */
export function FichaDaPessoaNaTela(p: PropsDaFicha) {
  const { ficha, agora } = p;
  const nome = nomeDaPessoa({ nome: ficha.nome, telefone: ficha.telefone, codigo: ficha.codigos[0] ?? null });
  const telefone = formatPhoneBR(ficha.telefone);
  const cidade = [...ficha.visitas].sort((a, b) => Date.parse(b.em) - Date.parse(a.em)).find((v) => v.cidade);
  const embaixo = [
    telefone === nome ? null : telefone,
    cidade ? [cidade.cidade, cidade.estado].filter(Boolean).join(", ") : null,
  ].filter(Boolean).join(" · ");
  const chamar = ficha.anonima ? null : linkParaChamar(ficha.telefone);
  const resumo = resumoDaPessoa(ficha);
  const eventos = linhaDoTempo(ficha);
  const elos = comoSabeQueEAMesma(ficha);
  const teto = avisoDoTeto(ficha);
  const quando = (iso: string | null) => (iso ? dia(iso, agora) : "");

  return (
    <article className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 ref={p.refDoTitulo} tabIndex={-1} className={cn("break-words font-brand text-20 font-bold text-volt-950", ANEL_DE_FOCO)}>
            {nome}
          </h2>
          {embaixo && <p className="text-13 text-slate-600">{embaixo}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {chamar && (
            <a href={chamar} target="_blank" rel="noopener noreferrer" className={cn(BOTAO, "!bg-volt-950 !text-paper-0")}>
              Chamar no WhatsApp
            </a>
          )}
          {p.podeMudar && !ficha.anonima && (
            <button type="button" onClick={p.aoUnir} className={BOTAO}>Unir com outra pessoa</button>
          )}
        </div>
      </header>

      <dl className="grid gap-2 sm:grid-cols-3">
        <Cartao
          rotulo="Como conheceu a loja"
          valor={resumo.conheceu.valor}
          nota={resumo.conheceu.contada ? "Contada pela cliente" : quando(resumo.conheceu.em)}
        />
        <Cartao rotulo="Último pedido veio de" valor={resumo.chegou.valor} nota={quando(resumo.chegou.em)} />
        <Cartao rotulo="Comprou" valor={resumo.comprou.valor} nota={resumo.comprou.nota} />
      </dl>
      {teto && <p className="text-13 text-slate-600">{teto}</p>}

      <section aria-labelledby="caminho-titulo" className={cn(CARTAO, "p-3 sm:p-4")}>
        <h3 id="caminho-titulo" className="font-brand text-15 font-bold text-volt-950">O caminho</h3>
        <ul aria-label="Legenda das cores" className="mb-3 mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {LEGENDA.map(([tipo, rotulo]) => (
            <li key={tipo} className="flex items-center gap-1.5 text-12 text-slate-600">
              <span aria-hidden="true" className={cn("h-2.5 w-2.5 rounded-full", COR_DO_EVENTO[tipo])} />
              {rotulo}
            </li>
          ))}
        </ul>
        {eventos.length === 0 ? (
          <p className="text-13 text-slate-600">Ainda não há nada no caminho desta pessoa.</p>
        ) : (
          <ol>
            {eventos.map((e, i) => (
              <Momento key={e.chave} e={e} p={p} ultimo={i === eventos.length - 1} />
            ))}
          </ol>
        )}
      </section>

      {elos.length > 0 && (
        <section aria-labelledby="elos-titulo" className={cn(CARTAO, "space-y-1 p-3 sm:p-4")}>
          <h3 id="elos-titulo" className="font-brand text-15 font-bold text-volt-950">
            Como a Girumo sabe que é a mesma pessoa
          </h3>
          <ul className="list-disc pl-5 text-13 text-slate-600">
            {elos.map((elo) => (
              <li key={elo.porQue}>{`${elo.porQue} (${PALAVRA_DA_CERTEZA[elo.certeza].toLowerCase()})`}</li>
            ))}
          </ul>
        </section>
      )}

      {p.podeMudar && (
        <div className="space-y-1">
          <div className="flex flex-wrap gap-x-6">
            <button type="button" aria-disabled={p.baixando} onClick={p.aoBaixar} className={cn(LINK, "text-volt-950", ANEL_DE_FOCO)}>
              {p.baixando ? "Baixando…" : "Baixar os dados desta pessoa"}
            </button>
            {!ficha.anonima && (
              <button type="button" onClick={p.aoEsquecer} className={cn(LINK, "text-danger-700", ANEL_DE_FOCO)}>
                Esquecer esta pessoa
              </button>
            )}
          </div>
          <p role="alert" className="text-13 text-danger-700 empty:hidden">{p.erroDoBaixar}</p>
        </div>
      )}
    </article>
  );
}
