/**
 * A folha da "montagem em uma semana". As datas andam sozinhas: a semana marcada é sempre a segunda-feira depois da próxima,
 * para a página não mostrar um mês que já passou.
 */

/** Da segunda da montagem até a segunda seguinte. O domingo fica livre. */
const TAREFAS: readonly (string | null)[] = [
  "Link único dos grupos",
  "Página do grupo e bio",
  "Bling ligado",
  "Instagram ligado",
  "Posts da semana na agenda",
  "Acesso da vendedora",
  null,
  "Você confere e dá o ok",
];

const DIA_MS = 86_400_000;
const LINHAS = 3;

export interface FolhaDaSemana {
  mes: string;
  ano: number;
  dias: { chave: string; dia: number; tarefa: string | null }[];
}

export function folhaDaSemana(agora: Date): FolhaDaSemana {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
  const base = Date.parse(`${hoje}T12:00:00Z`);
  const desdeSegunda = (new Date(base).getUTCDay() + 6) % 7;
  const primeira = base + (7 - desdeSegunda) * DIA_MS;
  const montagem = new Date(primeira + 7 * DIA_MS);

  const mes = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(montagem);
  return {
    mes: mes.charAt(0).toUpperCase() + mes.slice(1),
    ano: montagem.getUTCFullYear(),
    dias: Array.from({ length: LINHAS * 7 }, (_, i) => {
      const data = new Date(primeira + i * DIA_MS);
      return { chave: data.toISOString().slice(0, 10), dia: data.getUTCDate(), tarefa: TAREFAS[i - 7] ?? null };
    }),
  };
}
