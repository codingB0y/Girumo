// apps/web/src/components/painel/chat/roteiro-finais.tsx
"use client";

import React, { useState } from "react";

import { editarFim, fimEmUso, novoFim, removerFim, textoDasRegras, tirarRegra, type ListaDoRoteiro } from "@/lib/chat/lista";
import { LIMITES } from "@/lib/chat/schema";
import type { ChatFlow, Destino, NoFim } from "@/lib/chat/tipos";
import { cn } from "@/lib/utils";

import { ESTILO, type MudarRoteiro } from "./roteiro-blocos";

/** O que acontece com quem passa, pelo destino do chat (aba Instalar, PR 9). */
export const TEXTO_DO_DESTINO: Record<Destino["tipo"], string> = {
  whatsapp: "Abre o WhatsApp da vendedora com o resumo já escrito.",
  grupo: "Leva para o grupo da campanha.",
  mensagem: "Mostra o texto do final e o horário de atendimento.",
};

function descricaoDoFim(f: NoFim, destino: Destino["tipo"]): string {
  if (f.result === "qualificado") return f.tag ? `${TEXTO_DO_DESTINO[destino]} Etiqueta ${f.tag}.` : TEXTO_DO_DESTINO[destino];
  return f.exit?.label ? `${f.text} Botão: ${f.exit.label}.` : f.text;
}

function FormularioDoFim({ fim, emUso, mudarRoteiro, aoFechar }: { fim: NoFim; emUso: boolean; mudarRoteiro: MudarRoteiro; aoFechar: () => void }) {
  const id = fim.id;
  const qualificado = fim.result === "qualificado";
  const botao = fim.exit ?? { label: "", url: "" };
  function mudarBotao(m: { label?: string; url?: string }) {
    const novo = { ...botao, ...m };
    mudarRoteiro((r) => editarFim(r, id, { exit: novo.label || novo.url ? novo : null }));
  }
  return (
    <div className="grid gap-4 border-t border-line-200 p-3.5 lg:p-4">
      <label className="grid gap-1.5">
        <span className={ESTILO.rotulo}>{qualificado ? "Nome do final" : "Motivo (aparece nos relatórios)"}</span>
        <input
          value={fim.name}
          maxLength={LIMITES.name}
          onChange={(e) => {
            const name = e.target.value;
            mudarRoteiro((r) => editarFim(r, id, { name }));
          }}
          className={ESTILO.campo}
        />
      </label>
      <label className="grid gap-1.5">
        <span className={ESTILO.rotulo}>O que o chat diz no final</span>
        <textarea
          value={fim.text}
          rows={3}
          maxLength={LIMITES.textoDoNo}
          onChange={(e) => {
            const text = e.target.value;
            mudarRoteiro((r) => editarFim(r, id, { text }));
          }}
          className={ESTILO.campo}
        />
        <span className={ESTILO.ajuda}>{"{nome} vira o primeiro nome da pessoa, se ela já disse."}</span>
      </label>
      {qualificado ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className={ESTILO.rotulo}>Etiqueta</span>
            <input
              value={fim.tag ?? ""}
              maxLength={LIMITES.tag}
              onChange={(e) => {
                const tag = e.target.value;
                mudarRoteiro((r) => editarFim(r, id, { tag }));
              }}
              className={ESTILO.campo}
            />
          </label>
          <label className="grid gap-1.5">
            <span className={ESTILO.rotulo}>Código</span>
            <input
              value={fim.code ?? ""}
              maxLength={LIMITES.code}
              onChange={(e) => {
                const code = e.target.value;
                mudarRoteiro((r) => editarFim(r, id, { code }));
              }}
              className={ESTILO.campo}
            />
          </label>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className={ESTILO.rotulo}>Texto do botão</span>
            <input value={botao.label} maxLength={LIMITES.rotuloDaSaida} onChange={(e) => mudarBotao({ label: e.target.value })} className={ESTILO.campo} />
          </label>
          <label className="grid gap-1.5">
            <span className={ESTILO.rotulo}>Endereço do botão</span>
            <input
              type="url"
              inputMode="url"
              placeholder="https://"
              value={botao.url}
              maxLength={LIMITES.url}
              onChange={(e) => mudarBotao({ url: e.target.value })}
              className={ESTILO.campo}
            />
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!emUso && (
          <button
            type="button"
            onClick={() => {
              mudarRoteiro((r) => removerFim(r, id));
              aoFechar();
            }}
            className={cn(ESTILO.fantasma, "text-danger-700 hover:text-danger-700")}
          >
            Apagar final
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={aoFechar} className={ESTILO.secundario}>
          Pronto
        </button>
      </div>
    </div>
  );
}

/** "Finais": a regra (só leitura, com "Tirar a regra"), os cartões dos finais e "Novo final". */
export function FinaisDoRoteiro({
  lista,
  roteiro,
  destino,
  mudarRoteiro,
}: {
  lista: ListaDoRoteiro;
  roteiro: ChatFlow;
  destino: Destino["tipo"];
  mudarRoteiro: MudarRoteiro;
}) {
  const [aberto, setAberto] = useState<string | null>(null);
  const regra = textoDasRegras(lista);
  const podeCriar = lista.finais.length < LIMITES.fins;
  return (
    <section aria-labelledby="titulo-finais" className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="titulo-finais" className="font-brand text-20 font-bold text-volt-950">
          Finais
        </h2>
        <button
          type="button"
          disabled={!podeCriar}
          onClick={() => {
            // O id é determinístico: o mesmo cálculo aqui e dentro de `mudar` dá o mesmo final; abre o cartão dele.
            const novo = novoFim(roteiro);
            if (!novo) return;
            mudarRoteiro((r) => novoFim(r)?.roteiro ?? r);
            setAberto(novo.id);
          }}
          className={ESTILO.secundario}
        >
          Novo final
        </button>
      </div>
      {regra && (
        <div className={cn(ESTILO.cartao, "grid gap-2 p-3.5 lg:p-4")}>
          <span className="text-13 font-semibold uppercase tracking-wide text-slate-600">Regra</span>
          <p className="text-15 text-volt-950">{regra}</p>
          <div className="flex flex-wrap items-center gap-3">
            <span className={ESTILO.ajuda}>Editar a regra chega na fase 2.</span>
            <button type="button" onClick={() => mudarRoteiro(tirarRegra)} className={ESTILO.fantasma}>
              Tirar a regra
            </button>
          </div>
        </div>
      )}
      <ul className="grid gap-2.5">
        {lista.finais.map((f) => {
          const estaAberto = aberto === f.id;
          return (
            <li key={f.id} className={cn(ESTILO.cartao, "overflow-hidden")}>
              <div className="flex items-start gap-3 p-3.5 lg:p-4">
                <div className="grid min-w-0 flex-1 gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("pn-chip", f.result === "qualificado" ? "bg-success-700/10 text-success-700" : "bg-danger-700/10 text-danger-700")}>
                      {f.result === "qualificado" ? "Qualificado" : "Desqualificado"}
                    </span>
                    <span className={ESTILO.titulo}>{f.name}</span>
                  </div>
                  <p className="text-13 text-slate-600">{descricaoDoFim(f, destino)}</p>
                </div>
                <button
                  type="button"
                  aria-expanded={estaAberto}
                  onClick={() => setAberto(estaAberto ? null : f.id)}
                  className={ESTILO.fantasma}
                >
                  Editar
                </button>
              </div>
              {estaAberto && <FormularioDoFim fim={f} emUso={fimEmUso(lista, f.id)} mudarRoteiro={mudarRoteiro} aoFechar={() => setAberto(null)} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
