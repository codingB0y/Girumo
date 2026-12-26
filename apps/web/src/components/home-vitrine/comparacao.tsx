import { COMPARACAO } from "@/components/home/conteudo";
import { plano, reais, type Letra } from "@/components/home-shared/home-data";
import { TabelaDePlanos, type Linha } from "@/components/home-vitrine/tabela-planos";

const LETRAS: readonly Letra[] = ["p", "m", "g"];

/* O que muda de um plano pro outro, da lista em `components/home/conteudo.ts`. */
const DIFERENCAS: readonly Linha[] = [
  ...COMPARACAO.filter(({ p, m, g }) => p !== m || m !== g).map(({ item, p, m, g }) => ({ recurso: item, valores: [p, m, g] as const })),
  { recurso: "Teste grátis de 7 dias", valores: [true, true, "paga depois do ok"] },
];

/* O que todo plano tem: só aparece em "Todos os detalhes", depois das diferenças,
   pra nenhuma linha mudar de lugar quando o seletor troca. */
const EM_TODOS: readonly Linha[] = [
  "Grupos sem limite",
  "Um link que leva pro grupo com vaga",
  "Grupo lotou, o próximo nasce",
  "Texto, foto e vídeo em todos os grupos",
  "Agenda dia e hora",
  "Quanto cada grupo vendeu",
  "Página do grupo com a sua marca",
  "Aviso por e-mail se o celular desconectar",
  "O número dos grupos nunca manda mensagem no privado",
].map((recurso) => ({ recurso, valores: [true, true, true] as const }));

/** Compare os planos. A lista fica no servidor: ao navegador só vão as linhas. */
export function VitrineComparacao() {
  return (
    <TabelaDePlanos
      colunas={LETRAS.map((letra) => ({ nome: letra.toUpperCase(), preco: `${reais(plano(letra).preco)}/mês` }))}
      diferencas={DIFERENCAS}
      emTodos={EM_TODOS}
    />
  );
}
