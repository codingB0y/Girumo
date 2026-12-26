import { Check, UserRound, Users } from "lucide-react";
import { FOCO_ESCURO } from "@/components/home-shared/estilo";
import {
  SIGNUP_URL,
  destaquesDoPlano,
  nomeDoPlano,
  plano,
  reais,
  temTeste,
  zap,
  type Letra,
} from "@/components/home-shared/home-data";
import { BOTAO, FOCO, H2, MIOLO } from "@/components/home-vitrine/ui";
import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { cn } from "@/lib/utils";

type Estilo = "claro" | "recomendado" | "escuro";

const CARTOES: ReadonlyArray<{ letra: Letra; estilo: Estilo }> = [
  { letra: "p", estilo: "claro" },
  { letra: "m", estilo: "recomendado" },
  { letra: "g", estilo: "escuro" },
];

function PrecoDoPlano({ valor, escuro }: { valor: number; escuro: boolean }) {
  return (
    <p
      className={cn(
        "mt-4 font-brand text-[42px] font-extrabold leading-[1.05] tracking-[-.03em]",
        escuro ? "text-acid-500" : "text-cobalt-500",
      )}
    >
      {reais(valor)}
      <small className={cn("font-body text-[14.5px] font-semibold tracking-normal", escuro ? "text-white/70" : "text-slate-600")}>
        {" "}
        por mês
      </small>
    </p>
  );
}

/** Grupos e equipe em destaque, e a lista do que o plano tem. */
function RecursosDoPlano({ letra, estilo }: { letra: Letra; estilo: Estilo }) {
  const { soma, equipe } = plano(letra);
  const escuro = estilo === "escuro";
  const icone = cn("size-[17px] shrink-0", escuro ? "text-acid-500" : "text-cobalt-500");
  return (
    <>
      <ul
        className={cn(
          "mt-4 grid gap-2 rounded-xl px-3.5 py-3 text-sm font-semibold",
          escuro ? "bg-white/[.08]" : estilo === "recomendado" ? "bg-white" : "bg-[#F4F7F2]",
        )}
      >
        <li className="flex items-center gap-2.5">
          <Users aria-hidden className={icone} />
          Grupos sem limite
        </li>
        <li className="flex items-center gap-2.5">
          <UserRound aria-hidden className={icone} />
          {equipe} pessoas na equipe
        </li>
      </ul>
      <p className={cn("mt-[18px] text-[13px] font-bold", escuro ? "text-acid-500" : "text-cobalt-700")}>{soma ?? "Em destaque"}</p>
      <ul className="mb-[22px] mt-2.5 grid gap-[9px] text-sm">
        {destaquesDoPlano(letra).map((destaque) => (
          <li key={destaque} className="flex gap-2.5">
            <Check
              aria-hidden
              strokeWidth={2.4}
              className={cn("mt-0.5 size-4 shrink-0", escuro ? "text-acid-500" : "text-[#0C7346]")}
            />
            {destaque}
          </li>
        ))}
      </ul>
    </>
  );
}

function CartaoPlano({ letra, estilo }: { letra: Letra; estilo: Estilo }) {
  const { preco, resumo } = plano(letra);
  const escuro = estilo === "escuro";
  const recomendado = estilo === "recomendado";
  const teste = temTeste(letra);
  return (
    <article
      className={cn(
        "relative flex flex-col rounded-[22px] px-6 pb-6 pt-[26px]",
        escuro && "bg-volt-950 text-white",
        recomendado && "order-first border-2 border-cobalt-500 bg-[#EEF3FF] pt-[54px] lg:order-none",
        estilo === "claro" && "border border-[#E3EADF] bg-white",
      )}
    >
      {recomendado && (
        <p className="absolute inset-x-0 top-0 flex h-9 items-center justify-center rounded-t-[19px] bg-cobalt-500 text-[13px] font-bold text-white">
          O que a gente recomenda
        </p>
      )}
      <h3 className="font-brand text-[21px] font-bold">{nomeDoPlano(letra)}</h3>
      <PrecoDoPlano valor={preco} escuro={escuro} />
      <p className={cn("mt-1.5 text-sm", escuro ? "text-white/70" : "text-slate-600")}>{resumo}</p>
      <RecursosDoPlano letra={letra} estilo={estilo} />
      {/* No cartão escuro o anel de foco é acid: o volt sumiria no fundo. */}
      <a
        href={teste ? `${SIGNUP_URL}?plano=${letra}` : zap("Oi! Quero o plano G da Girumo, com a montagem. Como a gente começa?")}
        data-outbound={teste ? "signup_click" : "whatsapp_click"}
        data-onde={`planos-${estilo}`}
        data-plano={letra}
        className={cn(BOTAO, "mt-auto lg:w-full", escuro ? cn("bg-white hover:bg-white/90", FOCO_ESCURO) : FOCO)}
      >
        Quero o {letra.toUpperCase()}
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
          <CartaoPlano key={cartao.letra} {...cartao} />
        ))}
      </div>
      <p className="mx-auto mt-[22px] max-w-[62em] px-[18px] text-center text-[13.5px] text-slate-600">
        Teste 7 dias grátis no P ou no M. No G, você confere a montagem, dá o ok e só depois paga. Instagram no P ou no M:
        mais {reais(MENSAL_CENTS / 100)} por mês e {reais(IMPLANTACAO_CENTS / 100)} pra montar, uma vez só. Pagamento no
        cartão; Pix ainda não.
      </p>
    </section>
  );
}
