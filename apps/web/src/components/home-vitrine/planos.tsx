import { Check, Smartphone, Users } from "lucide-react";
import { SIGNUP_URL, type Plan } from "@/components/lp3/landing-data";
import { FOCO_ESCURO } from "@/components/home-shared/estilo";
import { plano, reais, type NomePlano } from "@/components/home-shared/home-data";
import { BOTAO, FOCO, H2, MIOLO } from "@/components/home-vitrine/ui";
import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { cn } from "@/lib/utils";

type Estilo = "claro" | "recomendado" | "escuro";

interface Cartao {
  nome: NomePlano;
  estilo: Estilo;
  publico: string;
  celulares: string;
  grupos: string;
  destaques: readonly string[];
}

/* Recursos conferidos em PLANS (lp3/landing-data) em 15/10/2026; o do Growth
   usa as palavras de lá ("Agenda semanal em 1 clique"). */
const CARTOES: readonly Cartao[] = [
  {
    nome: "Essencial",
    estilo: "claro",
    publico: "Pra começar, com até 5 grupos.",
    celulares: "1 celular conectado",
    grupos: "Até 5 grupos",
    destaques: ["Texto, foto e vídeo em todos", "Agenda dia e hora", "Aviso por e-mail se desconectar", "Só posta em grupo"],
  },
  {
    nome: "Growth",
    estilo: "recomendado",
    publico: "Pra quem opera dezenas de grupos.",
    celulares: "2 celulares conectados",
    grupos: "Grupos sem limite",
    destaques: [
      "Tudo do Essencial",
      "Grupo lotou, o próximo nasce",
      "Página com a sua marca",
      "Contatos: quem entrou e quem saiu",
      "Agenda semanal em 1 clique",
      "Venda com a origem",
    ],
  },
  {
    nome: "Operação",
    estilo: "escuro",
    publico: "Pra quem quer a gente do lado no começo.",
    celulares: "2 celulares conectados",
    grupos: "Grupos sem limite",
    destaques: ["Tudo do Growth", "Montagem junto com a gente", "Revisão mensal 1:1", "Prioridade no suporte"],
  },
];

function PrecoDoPlano({ p, escuro }: { p: Plan; escuro: boolean }) {
  return (
    <p
      className={cn(
        "mt-4 font-brand text-[42px] font-extrabold leading-[1.05] tracking-[-.03em]",
        escuro ? "text-acid-500" : "text-cobalt-500",
      )}
    >
      {reais(p.price)}
      <small className={cn("font-body text-[14.5px] font-semibold tracking-normal", escuro ? "text-white/70" : "text-slate-600")}>
        {" "}
        por mês
      </small>
    </p>
  );
}

/** Celulares e grupos em destaque, e a lista do que o plano tem. */
function RecursosDoPlano({ cartao, escuro, recomendado }: { cartao: Cartao; escuro: boolean; recomendado: boolean }) {
  const icone = cn("size-[17px] shrink-0", escuro ? "text-acid-500" : "text-cobalt-500");
  return (
    <>
      <ul
        className={cn(
          "mt-4 grid gap-2 rounded-xl px-3.5 py-3 text-sm font-semibold",
          escuro ? "bg-white/[.08]" : recomendado ? "bg-white" : "bg-[#F4F7F2]",
        )}
      >
        <li className="flex items-center gap-2.5">
          <Smartphone aria-hidden className={icone} />
          {cartao.celulares}
        </li>
        <li className="flex items-center gap-2.5">
          <Users aria-hidden className={icone} />
          {cartao.grupos}
        </li>
      </ul>
      <p className={cn("mt-[18px] text-[13px] font-bold", escuro ? "text-acid-500" : "text-cobalt-700")}>Em destaque</p>
      <ul className="mb-[22px] mt-2.5 grid gap-[9px] text-sm">
        {cartao.destaques.map((destaque) => (
          <li key={destaque} className="flex items-center gap-2.5">
            <Check aria-hidden strokeWidth={2.4} className={cn("size-4 shrink-0", escuro ? "text-acid-500" : "text-[#0C7346]")} />
            {destaque}
          </li>
        ))}
      </ul>
    </>
  );
}

function CartaoPlano({ cartao }: { cartao: Cartao }) {
  const p = plano(cartao.nome);
  const escuro = cartao.estilo === "escuro";
  const recomendado = cartao.estilo === "recomendado";
  return (
    <article
      className={cn(
        "relative flex flex-col rounded-[22px] px-6 pb-6 pt-[26px]",
        escuro && "bg-volt-950 text-white",
        recomendado && "order-first border-2 border-cobalt-500 bg-[#EEF3FF] pt-[54px] lg:order-none",
        cartao.estilo === "claro" && "border border-[#E3EADF] bg-white",
      )}
    >
      {recomendado && (
        <p className="absolute inset-x-0 top-0 flex h-9 items-center justify-center rounded-t-[19px] bg-cobalt-500 text-[13px] font-bold text-white">
          O que a gente recomenda
        </p>
      )}
      <h3 className="font-brand text-[21px] font-bold">{cartao.nome}</h3>
      <PrecoDoPlano p={p} escuro={escuro} />
      <p className={cn("mt-1.5 text-sm", escuro ? "text-white/70" : "text-slate-600")}>{cartao.publico}</p>
      <RecursosDoPlano cartao={cartao} escuro={escuro} recomendado={recomendado} />
      {/* No cartão escuro o anel de foco é acid: o volt sumiria no fundo. */}
      <a
        href={SIGNUP_URL}
        data-outbound="signup_click"
        data-onde={`planos-${cartao.estilo}`}
        className={cn(BOTAO, "mt-auto lg:w-full", escuro ? cn("bg-white hover:bg-white/90", FOCO_ESCURO) : FOCO)}
      >
        Quero o {cartao.nome}
      </a>
    </article>
  );
}

/** Os três planos, no preço mensal. */
export function VitrinePlanos() {
  return (
    <section data-secao="planos" id="planos" aria-labelledby="planos-titulo" className="scroll-mt-4 py-[60px] lg:py-24">
      <div className={MIOLO}>
        <h2 id="planos-titulo" className={cn(H2, "text-center")}>
          Planos e preços pra sua loja
        </h2>
      </div>
      <div className={cn(MIOLO, "mt-[26px] grid gap-[18px] lg:mt-10 lg:grid-cols-3 lg:gap-4")}>
        {CARTOES.map((cartao) => (
          <CartaoPlano key={cartao.nome} cartao={cartao} />
        ))}
      </div>
      <p className="mx-auto mt-[22px] max-w-[62em] px-[18px] text-center text-[13.5px] text-slate-600">
        Teste 7 dias grátis em qualquer plano. Instagram é complemento: {reais(MENSAL_CENTS / 100)} por mês, mais{" "}
        {reais(IMPLANTACAO_CENTS / 100)} de implantação. Pagamento no cartão; Pix ainda não.
      </p>
    </section>
  );
}
