import { ENDERECO } from "@/components/home/conteudo";
import { requireAdmin } from "@/lib/admin-guard";
import { getAcquisitionReport, type AcquisitionReport, type ReportRow } from "@/lib/analytics/acquisition-report";

export const dynamic = "force-dynamic";

const PERIODOS = [7, 30] as const;

const PAGINAS = [
  { rota: "/", nome: "Página principal" },
  { rota: ENDERECO, nome: `Página em ${ENDERECO}` },
  { rota: "/lp3", nome: "Página em /lp3" },
] as const;

const PLANOS: Record<string, string> = { p: "Plano P", m: "Plano M", g: "Plano G", "": "Sem plano escolhido" };

export default async function AdminPaginaPage() {
  await requireAdmin();
  const relatorios = await Promise.all(
    PAGINAS.map(({ rota }) => Promise.all(PERIODOS.map((dias) => getAcquisitionReport(rota, dias)))),
  );

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      {/* No celular o botão do menu fica por cima do canto esquerdo. */}
      <div className="pl-12 lg:pl-0">
        <h1 className="font-display text-2xl font-extrabold tracking-tight">Páginas de venda</h1>
        <p className="mt-1 text-sm text-aco/70">Quem abriu a página, onde tocou e de onde veio. Horário de Brasília.</p>
      </div>
      {PAGINAS.map(({ rota, nome }, i) => (
        <section key={rota} aria-labelledby={`pagina-${i}`} className="space-y-4">
          <h2 id={`pagina-${i}`} className="font-display text-lg font-bold">
            {nome}
          </h2>
          <div className="grid gap-6 xl:grid-cols-2">
            {PERIODOS.map((dias, j) => (
              <Periodo key={dias} id={`pagina-${i}-${dias}`} dias={dias} relatorio={relatorios[i][j]} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Periodo({ id, dias, relatorio }: { id: string; dias: number; relatorio: AcquisitionReport }) {
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 rounded-2xl border border-volt-950/[0.06] bg-white p-5 shadow-sm"
    >
      <h3 id={id} className="font-display text-base font-bold">
        Últimos {dias} dias
      </h3>
      {relatorio.visits === 0 ? (
        <p className="mt-4 text-sm text-aco/70">Ainda não teve visita.</p>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <Numero rotulo="Visitas" valor={relatorio.visits} />
            <Numero rotulo="Chegaram ao preço" valor={relatorio.reachedPrice} />
          </dl>
          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            <Lista titulo="Toques no WhatsApp" linhas={relatorio.whatsapp} nome={(n) => n || "Botão sem nome"} />
            <Lista titulo="Toques em criar conta" linhas={relatorio.signups} nome={(n) => PLANOS[n] ?? n} />
            <Lista titulo="Dúvidas mais abertas" linhas={relatorio.questions} nome={(n) => n.replace(/-/g, " ") || "Sem nome"} />
            <Lista titulo="De onde vieram" linhas={relatorio.sources} nome={(n) => n} />
          </div>
        </>
      )}
    </section>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="rounded-xl bg-canvas-100 p-4">
      <dt className="text-xs text-aco/70">{rotulo}</dt>
      <dd className="font-display mt-1 text-2xl font-extrabold tabular-nums">{valor}</dd>
    </div>
  );
}

function Lista({ titulo, linhas, nome }: { titulo: string; linhas: ReportRow[]; nome: (bruto: string) => string }) {
  return (
    <div className="min-w-0">
      <h4 className="text-sm font-bold">{titulo}</h4>
      {linhas.length === 0 ? (
        <p className="mt-2 text-sm text-aco/55">Nenhum ainda.</p>
      ) : (
        <ul className="mt-2 divide-y divide-canvas-100 text-sm">
          {linhas.map((linha) => (
            <li key={linha.name} className="flex items-baseline justify-between gap-3 py-1.5">
              <span className="min-w-0 break-words">{nome(linha.name)}</span>
              <span className="font-data font-semibold tabular-nums">{linha.total}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
