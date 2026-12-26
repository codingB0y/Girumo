import { Check } from "lucide-react";
import { WhatsAppIcon } from "@/components/landing/icons";
import type { LpVariant } from "@/components/lp-shared/lp-data";
import { PLANOS_DE_ANUNCIO, linkDoPlano, type PlanoDeAnuncio } from "@/components/lp-shared/planos";
import { cn } from "@/lib/utils";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-950";

interface EstiloPlanos {
  grade: string;
  cartao: string;
  /** `pt-7` no celular: o selo desce sobre o cartão e encostaria no nome. */
  cartaoDestaque: string;
  selo: string;
  nome: string;
  quem: string;
  quemDestaque: string;
  /** `leading-*` DEPOIS do `text-[…]`: o tailwind-merge do `cn` descarta a entrelinha que vem antes do tamanho. */
  valor: string;
  porMes: string;
  lista: string;
  listaDestaque: string;
  checkDestaque: string;
  cta: string;
  ctaLivre: string;
  ctaDestaque: string;
  /** Cor do anel de foco no botão do recomendado, quando o volt do FOCO some no fundo do cartão. */
  focoDestaque: string;
  /** Ícone do WhatsApp no botão do recomendado (no atacado, como no mockup). */
  ctaComIcone: boolean;
}

/** Entre 1024 e 1279 px o cartão é estreito: fonte e margem menores pra o botão caber numa linha. */
const PILULA =
  "mt-auto inline-flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-full border-2 px-5 text-center text-lg font-extrabold transition-colors lg:px-4 lg:text-base xl:px-7 xl:text-lg";
const PILULA_CLARA = "border-volt-950 bg-paper-0 text-volt-950 hover:bg-[#C4FF74]";

const ESTILO: Record<LpVariant, EstiloPlanos> = {
  piloto: {
    grade: "gap-5",
    cartao:
      "gap-3 rounded-[20px] border border-line-200 bg-white p-[22px] text-volt-950 shadow-[0_1px_2px_rgba(7,25,35,.06),0_12px_32px_rgba(7,25,35,.08)] lg:gap-4 lg:p-7",
    cartaoDestaque: "border-transparent bg-volt-950 pt-7 text-paper-0",
    selo:
      "-top-[15px] left-5 rounded-full border-2 border-volt-950 bg-acid-500 px-4 py-2 text-xs font-black uppercase tracking-[.02em] text-volt-950 lg:-top-4 lg:left-7 lg:text-[13px]",
    nome: "text-[22px] font-extrabold lg:text-2xl",
    quem: "text-[15px] text-slate-600",
    quemDestaque: "text-[#C5CFCD]",
    valor: "font-extrabold tracking-[-.03em] text-[46px] lg:text-[52px] leading-[1.04]",
    porMes: "text-base font-bold",
    lista: "text-[15px] leading-[1.4]",
    listaDestaque: "",
    checkDestaque: "text-acid-500",
    cta: PILULA,
    ctaLivre: PILULA_CLARA,
    ctaDestaque: "border-acid-500 bg-acid-500 text-volt-950 hover:bg-[#C4FF74]",
    // O recomendado do piloto é volt-950: anel volt ali não aparece.
    focoDestaque: "focus-visible:outline-acid-500",
    ctaComIcone: false,
  },
  atacado: {
    grade: "gap-5 lg:gap-[22px]",
    cartao: "gap-3 rounded-[22px] border-2 border-volt-950 bg-white p-5 text-volt-950 lg:gap-3.5 lg:rounded-3xl lg:p-[26px]",
    cartaoDestaque: "bg-acid-500 pt-7 shadow-[0_6px_0_#071923] lg:shadow-[0_8px_0_#071923]",
    selo:
      "-top-4 right-4 rotate-3 rounded-full border-2 border-volt-950 bg-volt-950 px-4 py-2 text-xs font-black uppercase tracking-[.02em] text-paper-0 lg:-top-[18px] lg:right-[22px] lg:text-[13px]",
    nome: "font-[family-name:var(--font-spartan)] text-[26px] font-black leading-none tracking-[-.02em] lg:text-[28px]",
    quem: "text-[15px] font-medium text-slate-600",
    quemDestaque: "font-bold text-volt-950",
    valor:
      "font-[family-name:var(--font-spartan)] font-black tracking-[-.02em] text-[46px] lg:text-[52px] leading-none",
    porMes: "text-base font-extrabold",
    lista: "text-sm font-medium leading-[1.4] lg:text-[15px]",
    listaDestaque: "font-bold",
    checkDestaque: "",
    cta: PILULA,
    ctaLivre: PILULA_CLARA,
    ctaDestaque: "border-volt-950 bg-volt-950 text-paper-0 hover:bg-volt-800",
    focoDestaque: "",
    ctaComIcone: true,
  },
};

function Preco({ valor, e }: { valor: number; e: EstiloPlanos }) {
  return (
    <p>
      <span className={cn("tabular-nums", e.valor)}>R$ {valor}</span>
      <span className={e.porMes}>/mês</span>
    </p>
  );
}

interface CartaoProps {
  plano: PlanoDeAnuncio;
  variant: LpVariant;
}

function Cartao({ plano, variant }: CartaoProps) {
  const e = ESTILO[variant];
  const destaque = plano.recomendado;

  return (
    <article
      className={cn(
        // Lado a lado, as cinco faixas (nome, resumo, preço, lista e botão) batem de um cartão para o outro.
        "relative flex flex-col lg:row-span-5 lg:grid lg:grid-rows-subgrid",
        e.cartao,
        destaque && e.cartaoDestaque,
      )}
    >
      {destaque && <span className={cn("absolute whitespace-nowrap", e.selo)}>O que a gente recomenda</span>}
      <h3 className={e.nome}>
        {plano.letra.toUpperCase()} · {plano.nome}
      </h3>
      <p className={cn(e.quem, destaque && e.quemDestaque)}>{plano.resumo}</p>

      <Preco valor={plano.preco} e={e} />

      <ul className={cn("flex flex-col gap-2 lg:gap-2.5", e.lista, destaque && e.listaDestaque)}>
        {plano.soma && <li className="font-bold">{plano.soma}</li>}
        {plano.itens.map((item) => (
          <li key={item} className="flex gap-2 lg:gap-2.5">
            <Check
              aria-hidden
              className={cn("mt-0.5 size-[17px] shrink-0 lg:size-[18px]", destaque && e.checkDestaque)}
            />
            {item}
          </li>
        ))}
      </ul>

      <div className="mt-auto flex flex-col gap-3 lg:self-end">
        {!plano.temTeste && (
          <p className={cn(e.quem, destaque && e.quemDestaque)}>Sem teste grátis: a gente fecha com você no WhatsApp.</p>
        )}
        <a
          href={linkDoPlano(plano)}
          data-outbound="whatsapp_click"
          data-plano={plano.letra}
          className={cn(e.cta, destaque ? e.ctaDestaque : e.ctaLivre, FOCO, destaque && e.focoDestaque)}
        >
          {destaque && e.ctaComIcone && <WhatsAppIcon className="size-5 shrink-0 text-acid-500 lg:size-[22px]" />}
          Quero o {plano.letra.toUpperCase()}
        </a>
      </div>
    </article>
  );
}

interface PlanCardsProps {
  variant: LpVariant;
  className?: string;
}

/** Os três tamanhos inteiros, na ordem P, M, G, também no celular. Todo número sai do catálogo. */
export function PlanCards({ variant, className }: PlanCardsProps) {
  const e = ESTILO[variant];

  return (
    <div className={cn("flex flex-col gap-3.5", className)}>
      {/* pt: o selo do recomendado sobra 16–18 px acima do cartão. */}
      <div className={cn("grid pt-5 lg:grid-cols-3 lg:items-stretch", e.grade)}>
        {PLANOS_DE_ANUNCIO.map((plano) => (
          <Cartao key={plano.letra} plano={plano} variant={variant} />
        ))}
      </div>
    </div>
  );
}
