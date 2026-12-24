"use client";

import React, { useState } from "react";

import { MAX_CHECKOUT, MAX_DOMINIOS, type AjustesDaJornada } from "@/lib/jornada/ajustes";
import { cn } from "@/lib/utils";

import { AJUDA, Aviso, CAMPO, Cartao, gravar, PRINCIPAL, VALE_NO_SITE, type Recado } from "./comum";

function Lista({
  campo, rotulo, ajuda, salvos, podeMudar, aoSalvar,
}: {
  campo: "dominios" | "checkout";
  rotulo: string;
  ajuda: string;
  salvos: string[];
  podeMudar: boolean;
  aoSalvar: (a: AjustesDaJornada) => void;
}) {
  const [texto, setTexto] = useState(salvos.join("\n"));
  const [recado, setRecado] = useState<Recado>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    const r = await gravar("/api/jornada/ajustes", { [campo]: texto.split(/[\s,;]+/).filter(Boolean) });
    setSalvando(false);
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    const ajustes = r.corpo as AjustesDaJornada;
    setTexto(ajustes[campo].join("\n"));
    setRecado({ erro: false, texto: VALE_NO_SITE });
    aoSalvar(ajustes);
  }

  if (!podeMudar) {
    return (
      <div>
        <h3 className="text-15 font-semibold text-volt-950">{rotulo}</h3>
        <p className="font-data mt-1 break-all text-13 text-volt-950">{salvos.join(", ") || "Nenhum ainda."}</p>
      </div>
    );
  }
  return (
    <form onSubmit={salvar} className="space-y-2">
      <label className="block">
        <span className="block text-15 font-semibold text-volt-950">{rotulo}</span>
        <span className={cn(AJUDA, "block")}>{ajuda}</span>
        <textarea rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} className={cn(CAMPO, "font-data mt-1 py-2")} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={salvando} className={PRINCIPAL}>
          {salvando ? "Salvando" : `Salvar ${rotulo.toLowerCase()}`}
        </button>
        <Aviso recado={recado} />
      </div>
    </form>
  );
}

export function Enderecos({ ajustes, aoSalvar }: { ajustes: AjustesDaJornada; aoSalvar: (a: AjustesDaJornada) => void }) {
  return (
    <Cartao titulo="Endereços da loja" ajuda="A Girumo só aceita visita que vem destes endereços.">
      <div className="grid gap-5 md:grid-cols-2">
        <Lista
          campo="dominios"
          rotulo="Sites autorizados"
          ajuda={`Um por linha, até ${MAX_DOMINIOS}. Pode colar o endereço inteiro.`}
          salvos={ajustes.dominios}
          podeMudar={ajustes.podeMudar}
          aoSalvar={aoSalvar}
        />
        <Lista
          campo="checkout"
          rotulo="Domínio do pagamento"
          ajuda={`Onde a cliente paga, se for outro endereço. Até ${MAX_CHECKOUT}.`}
          salvos={ajustes.checkout}
          podeMudar={ajustes.podeMudar}
          aoSalvar={aoSalvar}
        />
      </div>
    </Cartao>
  );
}
