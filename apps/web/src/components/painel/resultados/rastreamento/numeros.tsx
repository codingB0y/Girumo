"use client";

import React, { useState } from "react";

import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import { cn } from "@/lib/utils";

import { AJUDA, Aviso, CAMPO, Cartao, gravar, PRINCIPAL, type Recado } from "./comum";

const DE_ONDE = { numero_da_loja: "conectado na Girumo", chat: "WhatsApp do chat do site" } as const;

/** Os telefones da própria loja. Sem nenhum salvo, é o primeiro passo, no topo, com os conhecidos já marcados. */
export function NumerosDaLoja({
  ajustes, primeiroPasso, aoSalvar,
}: {
  ajustes: AjustesDaJornada;
  primeiroPasso: boolean;
  aoSalvar: (a: AjustesDaJornada) => void;
}) {
  const conhecidos = [
    ...ajustes.telefones.salvos.map((t) => ({ ...t, origem: "salvo" })),
    ...ajustes.telefones.propostos.map((t) => ({ ...t, origem: DE_ONDE[t.de] })),
  ];
  // Proposto só vem marcado enquanto nada foi salvo: depois, desmarcar e salvar tem de valer.
  const [mexidos, setMexidos] = useState<Record<string, boolean>>({});
  const semSalvos = ajustes.telefones.salvos.length === 0;
  const marcado = (t: { chave: string; origem: string }) => mexidos[t.chave] ?? (t.origem === "salvo" || semSalvos);
  const [outros, setOutros] = useState("");
  const [recado, setRecado] = useState<Recado>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    const digitados = outros.split(/[\n,;]+/).map((t) => t.trim()).filter(Boolean);
    const telefones = [...conhecidos.filter(marcado).map((t) => t.chave), ...digitados];
    if (primeiroPasso && telefones.length === 0) return setRecado({ erro: true, texto: "Marque ou escreva ao menos um número." });
    setSalvando(true);
    const r = await gravar("/api/jornada/ajustes", { telefones });
    setSalvando(false);
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    setOutros("");
    setMexidos({});
    setRecado({ erro: false, texto: "Salvo." });
    aoSalvar(r.corpo as AjustesDaJornada);
  }

  const muda = ajustes.podeMudar;
  return (
    <Cartao
      titulo={primeiroPasso ? "Primeiro passo: confirme os números da sua loja" : "Números da sua loja"}
      ajuda="Sem isso, o telefone da vendedora junta clientes diferentes numa pessoa só."
      className={primeiroPasso ? "border-2 border-cobalt-500" : undefined}
    >
      {primeiroPasso && <p className="text-15 text-volt-950">Salve estes números antes de pôr a etiqueta no site: sem eles, a conta de clientes da loja sai errada.</p>}
      <form onSubmit={salvar} className="space-y-3">
        {conhecidos.length > 0 && (
          <ul className="space-y-1">
            {conhecidos.map((t) => (
              <li key={t.chave}>
                <label className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-0.5 text-15 text-volt-950">
                  {muda && (
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={marcado(t)}
                      onChange={(e) => setMexidos({ ...mexidos, [t.chave]: e.target.checked })}
                    />
                  )}
                  <span className="font-data">{t.texto}</span>
                  <span className={AJUDA}>{t.origem === "salvo" ? "" : semSalvos ? t.origem : `${t.origem}, ainda não salvo`}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {conhecidos.length === 0 && <p className={AJUDA}>A Girumo ainda não conhece nenhum número desta loja.</p>}
        {muda && (
          <>
            <label className="block">
              <span className={cn(AJUDA, "block")}>Outros números da loja e das vendedoras, com DDD (um por linha)</span>
              <textarea rows={2} value={outros} onChange={(e) => setOutros(e.target.value)} className={cn(CAMPO, "mt-1 py-2")} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={salvando} className={PRINCIPAL}>
                {salvando ? "Salvando" : "Salvar números"}
              </button>
              <Aviso recado={recado} />
            </div>
          </>
        )}
        <p className={AJUDA}>A Girumo compara pelo DDD e pelos 8 últimos dígitos, por isso o número aparece sem o nono dígito.</p>
      </form>
    </Cartao>
  );
}
