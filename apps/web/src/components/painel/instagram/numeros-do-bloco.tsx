import type { FlowNode } from "@/lib/ig/flow/types";
import { levaLinkDoGrupo } from "@/lib/ig/flow/buttons";
import { numerosDoBloco, type Numeros } from "@/lib/ig/numeros";

/** Embaixo do título do bloco: quantos chegaram, quantos não responderam, quantos clicaram no link do grupo e por onde saíram. */
export function NumerosDoBloco({ node, numeros }: { node: FlowNode; numeros: Numeros }) {
  const { chegaram, pararam, andando, clicaram, saidas } = numerosDoBloco(node, numeros);
  const gatilho = node.type === "trigger";
  if (chegaram === 0) return <p className="mt-1 text-12 text-slate-600">{gatilho ? "Ninguém chamou neste período" : "Ninguém chegou aqui neste período"}</p>;
  const partes = [
    `${chegaram} ${gatilho ? (chegaram === 1 ? "chamou" : "chamaram") : chegaram === 1 ? "chegou" : "chegaram"}`,
    ...(pararam > 0 ? [`${pararam} não ${pararam === 1 ? "respondeu" : "responderam"}`] : []),
    ...(andando > 0 ? [`${andando} ainda respondendo`] : []),
    ...(clicaram !== undefined && levaLinkDoGrupo(node) ? [`desses, ${clicaram} ${clicaram === 1 ? "clicou" : "clicaram"} no link do grupo`] : []),
  ];
  return (
    <div className="mt-1 max-w-[560px] text-12 text-slate-600">
      <p className="tabular-nums">{partes.join(" · ")}</p>
      {saidas.length > 0 && (
        <ul className="mt-2 grid gap-1" aria-label="Por onde saíram">
          {saidas.map((s) => (
            <li key={s.chave} className="flex justify-between gap-4 border-t border-line-200 pt-1">
              <span className="min-w-0 truncate">{s.rotulo}</span>
              <span className="shrink-0 tabular-nums"><span className="font-semibold text-volt-950">{s.pessoas}</span> · {s.porcento}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
