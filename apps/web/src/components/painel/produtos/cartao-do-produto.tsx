"use client";

import React, { useState } from "react";
import { ImageOff } from "lucide-react";

import { urlDaImagem } from "@/lib/bio/render/partes";
import { faixaEmReais } from "@/lib/produtos/texto";
import { cn } from "@/lib/utils";

/** A foto do produto, ou o lugar dela quando o produto não tem (ou o endereço quebrou). */
export function FotoDoProduto({ url, className }: { url: string | null | undefined; className?: string }) {
  const [quebrada, setQuebrada] = useState<string | null>(null);
  const caixa = cn("h-[58px] w-[46px] flex-none rounded-lg bg-canvas-100 object-cover", className);
  if (!url || quebrada === url) {
    return (
      <span role="img" aria-label="Sem foto" className={cn(caixa, "grid place-items-center text-slate-600")}>
        <ImageOff className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  // A da loja sai pequena pelo otimizador.
  const src = url.startsWith("/api/p/media/") ? (urlDaImagem(url.slice("/api/p/media/".length), 256) ?? url) : url;
  // eslint-disable-next-line @next/next/no-img-element -- a da Yampi é de fora e a da loja já vem do otimizador.
  return <img src={src} alt="" loading="lazy" decoding="async" className={caixa} onError={() => setQuebrada(url)} />;
}

export function SeloDoProduto({ children, alerta }: { children: React.ReactNode; alerta?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap rounded-full px-2 text-13 font-medium",
        alerta ? "bg-danger-700/10 text-danger-700" : "bg-canvas-100 text-slate-600",
      )}
    >
      {children}
    </span>
  );
}

/** Os avisos que valem na lista, no editor de páginas e onde mais o produto for escolhido. */
export function SelosDoProduto({ escondido, semEstoque, foraDoCatalogo, escondidas = 0 }: {
  escondido?: boolean; semEstoque?: boolean; foraDoCatalogo?: boolean; escondidas?: number;
}) {
  return (
    <>
      {foraDoCatalogo && <SeloDoProduto alerta>fora do catálogo</SeloDoProduto>}
      {semEstoque && <SeloDoProduto alerta>sem estoque</SeloDoProduto>}
      {escondido ? <SeloDoProduto>escondido</SeloDoProduto> : escondidas > 0 && <SeloDoProduto>{`${escondidas} escondidas`}</SeloDoProduto>}
    </>
  );
}

/** Foto, nome, preço e avisos numa linha: o cartão que a lista e a escolha de produtos dividem. */
export function CartaoDoProduto({ nome, embaixo, foto, preco, detalhe, children }: {
  nome: string;
  /** Embaixo do nome, menor (o título da Yampi, quando a loja deu outro nome). */
  embaixo?: string;
  foto: string | null | undefined;
  /** `null` = o produto saiu do catálogo e não há preço. */
  preco: { de: number; ate: number } | null;
  /** Depois do preço (o estoque, por exemplo). */
  detalhe?: string;
  /** Os selos. */
  children?: React.ReactNode;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <FotoDoProduto url={foto} />
      <span className="min-w-0 text-left">
        <span className="block text-15 font-semibold text-volt-950 [overflow-wrap:anywhere]">{nome}</span>
        {embaixo && <span className="block text-13 text-slate-600 [overflow-wrap:anywhere]">{embaixo}</span>}
        <span className="block text-13 tabular-nums text-slate-600">
          {[preco && faixaEmReais(preco), detalhe].filter(Boolean).join(" · ")}
        </span>
        <span className="flex flex-wrap gap-1">{children}</span>
      </span>
    </span>
  );
}
