import { PERIODOS, cliquesIncompletos, type Dias, type Numeros } from "@/lib/ig/numeros";
import type { Carga } from "@/lib/painel/types";

/** `temLink`: o fluxo manda o link do grupo, então quem clicou entra no resumo. */
type Props = { numeros: Numeros | null; temLink: boolean; carga: Carga; dias: Dias; aoMudarDias: (d: Dias) => void; aoTentar: () => void };

function itens(n: Numeros, temLink: boolean): Array<[number, string]> {
  return [
    [n.chamaram, n.chamaram === 1 ? "chamou" : "chamaram"],
    [n.terminaram, n.terminaram === 1 ? "foi até o fim" : "foram até o fim"],
    ...(temLink && n.clicaram !== undefined ? [[n.clicaram, n.clicaram === 1 ? "clicou no link do grupo" : "clicaram no link do grupo"] as [number, string]] : []),
    [n.pararam, n.pararam === 1 ? "parou no meio" : "pararam no meio"],
    [n.andando, "ainda respondendo"],
    ...(n.interrompidos > 0 ? [[n.interrompidos, n.interrompidos === 1 ? "interrompido" : "interrompidos"] as [number, string]] : []),
  ];
}

/** O resumo do fluxo no período. Os mesmos números, bloco a bloco, ficam no roteiro e no mapa. */
export function FaixaNumeros({ numeros, temLink, carga, dias, aoMudarDias, aoTentar }: Props) {
  return (
    <section aria-label="Números do fluxo" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-[10px] border border-line-200 bg-paper-0 px-5 py-3">
      <div aria-live="polite" className="min-w-0 text-13 text-slate-600">
        {carga === "carregando" && <span role="status" aria-label="Carregando números" className="pn-skeleton block h-5 w-64 rounded-[var(--radius-chip)]" />}
        {carga === "erro" && (
          <p>
            Não deu pra carregar os números.{" "}
            <button type="button" onClick={aoTentar} className="text-cobalt-500">Tentar de novo</button>
          </p>
        )}
        {numeros && numeros.chamaram === 0 && <p>Ninguém chamou neste período.</p>}
        {numeros && numeros.chamaram > 0 && (
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {itens(numeros, temLink).map(([n, texto]) => (
              <li key={texto}><span className="font-data text-15 font-semibold tabular-nums text-volt-950">{n}</span> {texto}</li>
            ))}
          </ul>
        )}
        {temLink && numeros && numeros.chamaram > 0 && numeros.clicaram !== undefined && cliquesIncompletos(numeros.dias, Date.now()) && (
          <p className="mt-1 text-12">Cliques contados a partir de 20/12: quem clicou antes não aparece.</p>
        )}
      </div>
      <label className="flex items-center gap-2 text-12 text-slate-600">
        Período
        <select
          value={dias}
          onChange={(e) => aoMudarDias(Number(e.target.value) as Dias)}
          className="h-9 rounded-[var(--radius-control)] border border-line-200 bg-paper-0 px-2 text-13 text-volt-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500"
        >
          {PERIODOS.map((d) => <option key={d} value={d}>Últimos {d} dias</option>)}
        </select>
      </label>
    </section>
  );
}
