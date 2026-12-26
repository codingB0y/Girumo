/* eslint-disable @next/next/no-img-element -- as imagens já saem no tamanho e em WebP, e o <picture> troca o recorte no celular */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { IMAGENS, type NomeDaImagem } from "./imagens";
import s from "./pagina.module.css";

/** Imagem de `public/principal`, com o tamanho declarado para a página não pular enquanto carrega. */
export function Imagem({ nome, alt, noTopo }: { nome: NomeDaImagem; alt: string; noTopo?: boolean }) {
  const { src, width, height } = IMAGENS[nome];
  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading={noTopo ? "eager" : "lazy"}
      fetchPriority={noTopo ? "high" : undefined}
      decoding="async"
    />
  );
}

/** A mesma tela em dois recortes: até 900 px de largura entra o `cel`. */
export function ImagemDupla({ pc, cel, ...resto }: { pc: NomeDaImagem; cel: NomeDaImagem; alt: string; noTopo?: boolean }) {
  const { src, width, height } = IMAGENS[cel];
  return (
    <picture>
      <source media="(max-width:900px)" srcSet={src} width={width} height={height} />
      <Imagem nome={pc} {...resto} />
    </picture>
  );
}

/** Tela da Girumo com o selo "Exemplo" na borda. */
export function Tela({ className, legenda, children }: { className?: string; legenda?: string; children: ReactNode }) {
  return (
    <figure className={cn(s.exemplo, className)}>
      {children}
      {legenda && <figcaption>{legenda}</figcaption>}
    </figure>
  );
}
