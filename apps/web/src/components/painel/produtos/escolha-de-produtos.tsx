"use client";

import React, { useState } from "react";

import { nomeDoSku } from "@/lib/modelos/catalogo/produtos";
import { precoDeVenda } from "@/lib/modelos/sacola/conferir";
import { ENTRADA, SECUNDARIO, type ProdutoDoEditor } from "@/components/painel/modelos/formulario";
import { casaBusca } from "@/lib/produtos/tela";

import { CartaoDoProduto, SelosDoProduto } from "./cartao-do-produto";

const POR_VEZ = 50;

/** O cartão de um SKU: o preço que a cliente paga e o que impede de aparecer. `null` = saiu do catálogo. */
export function CartaoDoSku({ produto, sku }: { produto: ProdutoDoEditor | null; sku: string }) {
  if (!produto) {
    return (
      <CartaoDoProduto nome={sku} foto={null} preco={null}>
        <SelosDoProduto foraDoCatalogo />
      </CartaoDoProduto>
    );
  }
  const preco = precoDeVenda(produto);
  return (
    <CartaoDoProduto nome={nomeDoSku(produto)} foto={produto.fotos[0]?.url} preco={{ de: preco, ate: preco }}>
      <SelosDoProduto
        foraDoCatalogo={produto.ativo === false}
        semEstoque={produto.ativo !== false && !produto.temEstoque}
        escondido={!produto.vitrine.visivel}
      />
    </CartaoDoProduto>
  );
}

/** Busca e marca SKUs, com um teto. Serve a qualquer tela que escolha produtos. */
export function EscolhaDeProdutos({ produtos, marcados, max, aoMudar }: {
  produtos: readonly ProdutoDoEditor[];
  marcados: readonly string[];
  max: number;
  aoMudar: (skus: string[]) => void;
}) {
  const [termo, setTermo] = useState("");
  const [limite, setLimite] = useState(POR_VEZ);
  const achados = produtos.filter((p) => casaBusca(termo, nomeDoSku(p), p.nome, p.categoria, p.sku));
  return (
    <div className="grid gap-2">
      <input
        type="search"
        className={ENTRADA}
        aria-label="Buscar produto para escolher"
        placeholder="Buscar por nome, categoria ou código"
        value={termo}
        onChange={(e) => {
          setTermo(e.target.value);
          setLimite(POR_VEZ);
        }}
      />
      {achados.length === 0 && <p className="text-13 text-slate-600">Nenhum produto com essa busca.</p>}
      <ul className="grid max-h-80 overflow-y-auto">
        {achados.slice(0, limite).map((p) => {
          const marcado = marcados.includes(p.sku);
          return (
            <li key={p.sku}>
              <label className="flex min-h-11 items-center gap-3 py-1">
                <input
                  type="checkbox"
                  className="h-5 w-5 flex-none accent-volt-950"
                  checked={marcado}
                  disabled={!marcado && marcados.length >= max}
                  onChange={() => aoMudar(marcado ? marcados.filter((s) => s !== p.sku) : [...marcados, p.sku])}
                />
                <CartaoDoSku produto={p} sku={p.sku} />
              </label>
            </li>
          );
        })}
      </ul>
      {achados.length > limite && (
        <button type="button" className={SECUNDARIO} onClick={() => setLimite((l) => l + POR_VEZ)}>
          {`Mostrar mais (${achados.length - limite} restantes)`}
        </button>
      )}
    </div>
  );
}
