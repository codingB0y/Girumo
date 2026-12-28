"use client";

import React, { useEffect, useId, useRef, useState } from "react";

import { Check, Copy } from "lucide-react";

import { irAte } from "@/components/painel/ir-ate";
import { ANCORA_DO_LINK, linkParaPostar, LUGARES } from "@/lib/jornada/link-para-postar";
import { cn } from "@/lib/utils";

import { Aviso, CAMPO, Cartao, CODIGO } from "./comum";

/** O link da loja com a marca do lugar, copiado num toque. `medidos`: os hosts em que a visita é contada. */
export function LinkParaPostar({ medidos }: { medidos: readonly string[] }) {
  const [colado, setColado] = useState("");
  const [erro, setErro] = useState("");
  const [pronto, setPronto] = useState<{ marca: string; link: string; copiado: boolean } | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const id = useId();

  // O botão da linha "Direto" do funil chega com a âncora: o campo só existe depois da leitura, então quem rola é a tela.
  useEffect(() => (window.location.hash === `#${ANCORA_DO_LINK}` && campo.current ? irAte(campo.current) : undefined), []);

  async function copiar(marca: string) {
    const r = linkParaPostar(colado, marca, medidos);
    if ("erro" in r) {
      setErro(r.erro);
      campo.current?.focus();
      return;
    }
    let copiado = true;
    try {
      await navigator.clipboard.writeText(r.link);
    } catch {
      copiado = false;
    }
    setPronto({ marca, link: r.link, copiado });
  }

  return (
    <Cartao titulo="Link para postar" ajuda="Cole um link da loja e toque em onde vai postar: ele sai copiado com a origem. Sem isso, a visita entra no funil como “Direto”.">
      <div>
        <label htmlFor={id} className="mb-1 block text-13 font-semibold text-volt-950">
          Link da loja
        </label>
        <input
          ref={campo}
          id={id}
          value={colado}
          onChange={(e) => {
            setColado(e.target.value);
            setErro("");
            setPronto(null);
          }}
          onFocus={(e) => e.target.select()}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
          placeholder={`https://${medidos[0]}`}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={CAMPO}
        />
        {erro && (
          <p id={`${id}-erro`} role="alert" className="mt-1 text-13 text-danger-700">
            {erro}
          </p>
        )}
      </div>
      <ul className="divide-y divide-line-200 overflow-hidden rounded-lg border border-line-200">
        {LUGARES.map(({ nome, marca }) => {
          const este = pronto?.copiado && pronto.marca === marca;
          const Icone = este ? Check : Copy;
          return (
            <li key={marca}>
              <button
                type="button"
                onClick={() => void copiar(marca)}
                className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-15 text-volt-950 transition-colors hover:bg-canvas-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cobalt-500"
              >
                {nome}
                <span className={cn("flex shrink-0 items-center gap-2 text-13 font-semibold", este ? "text-success-700" : "text-slate-600")}>
                  <Icone className="h-4 w-4" aria-hidden="true" />
                  {este ? "Copiado" : "Copiar"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {pronto && (
        <>
          <Aviso
            recado={pronto.copiado ? { erro: false, texto: "Copiado. Agora é só colar." } : { erro: true, texto: "O navegador não deixou copiar. Copie daqui:" }}
          />
          <code className={CODIGO}>{pronto.link}</code>
        </>
      )}
    </Cartao>
  );
}
