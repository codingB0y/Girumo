/* eslint-disable @next/next/no-img-element -- imagens já no tamanho e no recorte de cada largura, com `<picture>` */
import type { ReactNode } from "react";
import { zap, type Letra } from "@/components/home/conteudo";
import { WhatsAppIcon } from "@/components/landing/icons";
import { cn } from "@/lib/utils";
import s from "./encarte.module.css";
import { IMAGENS, type Imagem, type NomeDaImagem } from "./imagens";
import { ETIQUETAS, PRECO, TESTE } from "./textos";

/** Botão que abre a conversa com a Girumo. `onde` é o lugar na página, e vai junto na medição do toque. */
export function BotaoZap({
  mensagem,
  onde,
  plano,
  className,
  dispensaBarra = false,
  children = "Falar no WhatsApp",
}: {
  mensagem: string;
  onde: string;
  plano?: Letra;
  className?: string;
  /** Com este botão à vista, a barra do celular se recolhe. */
  dispensaBarra?: boolean;
  children?: ReactNode;
}) {
  return (
    <a
      className={cn(s.botao, className)}
      href={zap(mensagem)}
      data-outbound="whatsapp_click"
      data-onde={onde}
      data-plano={plano}
      data-dispensa-barra={dispensaBarra || undefined}
    >
      <WhatsAppIcon />
      {children}
    </a>
  );
}

/** Botão do teste grátis. Sem `plano`, o cadastro deixa a pessoa escolher. */
export function BotaoTeste({ onde, plano, className }: { onde: string; plano?: Letra; className?: string }) {
  return (
    <a
      className={cn(s.botao, className)}
      href={plano ? `/signup?plano=${plano}` : "/signup"}
      data-outbound="signup_click"
      data-onde={onde}
      data-plano={plano}
    >
      {TESTE}
    </a>
  );
}

export function Preco({ plano }: { plano: Letra }) {
  return (
    <span className={s.preco}>
      <span className={s.cifrao}>R$</span> <span className={s.valor}>{PRECO[plano]}</span>
    </span>
  );
}

/** Etiqueta de preço: a partir de quanto a oferta vem. */
export function Etiqueta({ oferta }: { oferta: keyof typeof ETIQUETAS }) {
  const plano = ETIQUETAS[oferta];
  return (
    <p className={s.etiqueta}>
      <span>{plano === "g" ? "no de" : "a partir de"}</span> <Preco plano={plano} />
    </p>
  );
}

export function Foto({ nome, className, primeira = false }: { nome: NomeDaImagem; className?: string; primeira?: boolean }) {
  const { alt, outras, ...arquivo }: Imagem = IMAGENS[nome];
  const img = (
    <img {...arquivo} className={className} alt={alt} loading={primeira ? "eager" : "lazy"} fetchPriority={primeira ? "high" : "auto"} />
  );
  if (!outras) return img;
  return (
    <picture>
      {outras.map(({ src, media, width, height }) => (
        <source key={src} media={media} srcSet={src} width={width} height={height} />
      ))}
      {img}
    </picture>
  );
}
