"use client";

import { fieldKeysIn, planRemoveBlock, removeBlock } from "@/lib/ig/flow/blocks-edit";
import { canAddFollowGate, canAddReminder, hasFollowGate, hasReminder, setFollowGate, setReminder, updateNode } from "@/lib/ig/flow/edit";
import { nomeDoBloco, rotuloDaSaida, tituloDoBloco } from "@/lib/ig/flow/labels";
import { emLinha, linearize, type Passo, type Ramo } from "@/lib/ig/flow/linearize";
import { nodeById, reachableIds, triggerOf } from "@/lib/ig/flow/graph";
import { buttonIndex, type FlowDef, type FlowNode } from "@/lib/ig/flow/types";
import { primeiroDirectId, type Issue } from "@/lib/ig/flow/validate";
import type { Numeros } from "@/lib/ig/numeros";
import { useConfirmacao } from "@/components/painel/confirmacao";
import { NovoBlocoAqui } from "./adicionar-bloco";
import type { Confirmar } from "./bloco-comum";
import { BlocoForm, type CampanhaOpcao } from "./bloco-form";
import { ICONE } from "./icones";
import { Interruptor } from "./interruptor";
import { Ligacoes, temLigacaoLivre } from "./ligacoes";
import { NumerosDoBloco } from "./numeros-do-bloco";

type Editar = (fn: (d: FlowDef) => FlowDef) => void;
type Contexto = { def: FlowDef; campanhas: CampanhaOpcao[]; issues: Issue[]; editar: Editar; primeiroDirectAposComentario: string | null; chaves: string[]; confirmar: Confirmar; numeros: Numeros | null };

/** O bloco apagado leva o foco junto: ele vai para o título do roteiro. */
const focarRoteiro = () => requestAnimationFrame(() => document.getElementById("roteiro")?.focus());

/** Fora de `Trilha` de propósito: declarado dentro, o React remontaria o formulário a cada tecla. */
function Bloco({ ctx, node, indice, ramos, fim }: { ctx: Contexto; node: FlowNode; indice: number | null; ramos: Ramo[]; fim?: Passo["proximo"] }) {
  const { def, editar } = ctx;
  const Icone = ICONE[node.type];
  const removivel = node.type === "tag" || node.type === "media" || node.type === "message" || node.type === "handoff" || (node.type === "condition" && (node.check === "field" || node.check === "tag"));
  // O caminho principal de uma mensagem com botões é o 1º botão de ir, que pode não ser o b0.
  const podeAdicionar = fim && (fim.out === "next" || fim.out === "replied" || fim.out === "v0" || buttonIndex(fim.out) !== null);
  // Convite, "Segue a loja?" e "Clicou?" seguem as receitas e os interruptores: o resto aceita bloco novo em qualquer saída solta.
  const saidasLivres = node.type === "message" || node.type === "tag" || node.type === "media" || (node.type === "condition" && (node.check === "field" || node.check === "tag"));
  const remover = async () => {
    const { loose } = planRemoveBlock(def, node.id);
    if (loose.length > 0) {
      const nomes = loose.map((id) => { const n = nodeById(def, id); return n ? `“${tituloDoBloco(n)}”` : id; }).join(", ");
      const ok = await ctx.confirmar({ titulo: "Remover bloco", texto: `Ao remover, ${nomes} ficam sem caminho e vão para “Blocos soltos”.`, rotulo: "Remover", destrutivo: true });
      if (!ok) return;
    }
    editar((d) => removeBlock(d, node.id));
    focarRoteiro();
  };
  return (
    <li className="grid grid-cols-[36px_minmax(0,1fr)] gap-x-4 border-t border-line-200 py-5 first:border-0">
      <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full border border-line-200 font-data text-13 text-slate-600">{indice ?? "↳"}</span>
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-15 font-semibold text-volt-950">
          <Icone className="h-4 w-4 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
          {tituloDoBloco(node)}
        </h3>
        {ctx.numeros && <NumerosDoBloco node={node} numeros={ctx.numeros} />}
        <div className="mt-3 max-w-[560px]">
          <BlocoForm
            node={node}
            def={def}
            confirmar={ctx.confirmar}
            primeiroDepoisDoComentario={node.id === ctx.primeiroDirectAposComentario}
            campanhas={ctx.campanhas}
            issues={ctx.issues}
            chaves={ctx.chaves}
            aoMudar={(patch) => editar((d) => updateNode(d, node.id, patch))}
            editarDef={editar}
          />
          {temLigacaoLivre(node) && <Ligacoes def={def} node={node} editar={editar} />}
          {podeAdicionar && fim && <NovoBlocoAqui def={def} de={node.id} saida={fim.out} editar={editar} />}
          {removivel && (
            <button
              type="button"
              aria-label={`Remover bloco: ${tituloDoBloco(node)} (${node.id})`}
              onClick={() => void remover()}
              className="mt-4 text-13 font-medium text-volt-950 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500"
            >
              Remover bloco
            </button>
          )}
        </div>
        {(ramos.length > 0 || fim) && (
          <ul className="mt-4 grid gap-2">
            {fim && !fim.to && (
              <li className="text-13 text-slate-600"><span className="font-medium text-volt-950">{rotuloDaSaida(fim.out, node)}</span> · Parou aqui</li>
            )}
            {ramos.map((r) => {
              const volta = r.volta ? nodeById(def, r.volta) : undefined;
              return (
                <li key={r.out} className="text-13 text-slate-600">
                  <span className="font-medium text-volt-950">{rotuloDaSaida(r.out, node)}</span>
                  {volta ? ` · vai pra “${nomeDoBloco(volta)}”` : r.alvo ? "" : " · Parou aqui"}
                  {!volta && !r.alvo && saidasLivres && <NovoBlocoAqui def={def} de={node.id} saida={r.out} editar={editar} />}
                  {r.alvo && (
                    <ol className="mt-2 border-l-2 border-line-200 pl-4">
                      {emLinha(r.alvo).map((p) => <Bloco key={p.node.id} ctx={ctx} node={p.node} indice={null} ramos={p.ramos} />)}
                    </ol>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </li>
  );
}

export function Trilha({ def, campanhas, issues, editar, numeros }: { def: FlowDef; campanhas: CampanhaOpcao[]; issues: Issue[]; editar: Editar; numeros: Numeros | null }) {
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const passos = linearize(def);
  // O primeiro direct depois do gatilho de comentário (sem botão): Etiqueta e Se… antes dele não mandam nada.
  const gatilho = triggerOf(def);
  const primeiroDirectAposComentario = gatilho?.on === "comment" ? primeiroDirectId(def, gatilho.id) : null;
  const ctx: Contexto = { def, campanhas, issues, editar, primeiroDirectAposComentario, chaves: fieldKeysIn(def), confirmar: pedirConfirmacao, numeros };
  const alcancados = reachableIds(def);
  const soltos = def.nodes.filter((n) => !alcancados.has(n.id));
  const podeLembrar = hasReminder(def) || canAddReminder(def);

  return (
    <>
    <section aria-labelledby="roteiro" className="rounded-[10px] border border-line-200 bg-paper-0 px-5">
      <header className="flex h-12 items-center justify-between">
        <h2 id="roteiro" tabIndex={-1} className="text-15 font-semibold text-volt-950 outline-none">Roteiro</h2>
        <span className="text-12 text-slate-600">{passos.length} {passos.length === 1 ? "passo" : "passos"}</span>
      </header>
      <ol>
        {passos.map((p, i) => <Bloco key={p.node.id} ctx={ctx} node={p.node} indice={i + 1} ramos={p.ramos} fim={p.proximo} />)}
      </ol>
      {soltos.length > 0 && (
        <section aria-labelledby="soltos" className="border-t border-line-200 py-4">
          <h3 id="soltos" className="text-13 font-semibold text-volt-950">Blocos soltos <span className="font-normal text-slate-600">nenhum caminho chega neles: ligue a um passo ou remova</span></h3>
          <ul className="mt-2 grid gap-2">
            {soltos.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-4 text-13 text-volt-950">
                {tituloDoBloco(n)}
                <button type="button" aria-label={`Remover bloco solto: ${tituloDoBloco(n)} (${n.id})`} onClick={() => {
                  editar((d) => removeBlock(d, n.id));
                  focarRoteiro();
                }} className="font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500">
                  Remover
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <footer className="border-t border-line-200 py-4">
        <h3 className="text-13 font-semibold text-volt-950">Dá pra acrescentar <span className="font-normal text-slate-600">cada um vira um passo ou um desvio</span></h3>
        <ul className="mt-2 grid gap-3">
          {(hasFollowGate(def) || canAddFollowGate(def)) && (
            <li className="flex items-start justify-between gap-4">
              <span><span className="block text-13 font-medium text-volt-950">Pedir resposta e conferir se segue a loja</span><span className="text-12 text-slate-600">A resposta abre 24 h de conversa. Só recebe o link quem segue.</span></span>
              <Interruptor ligado={hasFollowGate(def)} aoMudar={(on) => editar((d) => setFollowGate(d, on))} rotulo="Pedir resposta e conferir se segue a loja" />
            </li>
          )}
          <li className="flex items-start justify-between gap-4">
            <span><span className="block text-13 font-medium text-volt-950">Lembrar quem não clicou</span><span className="text-12 text-slate-600">{podeLembrar ? "Um segundo direct com o link, horas depois." : "Precisa da resposta da pessoa antes: depois de um comentário só sai um direct."}</span></span>
            <Interruptor ligado={hasReminder(def)} aoMudar={(on) => editar((d) => setReminder(d, on))} rotulo="Lembrar quem não clicou" desabilitado={!podeLembrar} />
          </li>
        </ul>
      </footer>
    </section>
    {folhaDeConfirmacao}
    </>
  );
}
