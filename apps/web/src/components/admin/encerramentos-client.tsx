"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

import type { LojaNaTela, TelaDosEncerramentos } from "@/lib/encerramento/tela";
import { cn } from "@/lib/utils";

import { ApagarLoja, pedirExclusao, type Resultado } from "./apagar-loja";

const CARTAO = "rounded-2xl border border-volt-950/[0.06] bg-white p-5 shadow-sm";
const BOTAO = "inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition disabled:opacity-50";

async function pedir(rota: "chave" | "acessos", corpo: object = {}): Promise<Resultado> {
  try {
    const res = await fetch(`/api/admin/encerramentos/${rota}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const data = await res.json();
    return res.ok ? { type: "success", message: data.message } : { type: "error", message: data.error ?? "Erro desconhecido" };
  } catch {
    return { type: "error", message: "A resposta não chegou. Atualize a página e confira antes de tentar de novo." };
  }
}

/** Nulo: começou outra coisa, e a resposta de antes sai da tela. */
type Avisar = (r: Resultado | null) => void;

/** Um botão que chama o servidor uma vez e espera. */
function Agir({ rotulo, fazer, avisar, className }: { rotulo: string; fazer: () => Promise<Resultado>; avisar: Avisar; className?: string }) {
  const [indo, setIndo] = useState(false);
  return (
    <button
      type="button"
      disabled={indo}
      onClick={async () => {
        setIndo(true);
        avisar(null);
        const resultado = await fazer();
        setIndo(false);
        avisar(resultado);
      }}
      className={cn(BOTAO, "border-red-200 bg-white text-red-600 hover:bg-red-50", className)}
    >
      {indo && <Loader2 className="h-4 w-4 animate-spin" />}
      {rotulo}
    </button>
  );
}

/** Desligar é na hora; ligar pede confirmação, que diz o que sai e o que não sai. */
function Chave({ chave, avisar }: { chave: NonNullable<TelaDosEncerramentos["chave"]>; avisar: Avisar }) {
  const [confirmando, setConfirmando] = useState(false);
  const [indo, setIndo] = useState(false);

  async function tocar() {
    if (!chave.ligada) return setConfirmando(!confirmando);
    setIndo(true);
    avisar(null);
    const resultado = await pedir("chave", { ligada: false });
    setIndo(false);
    avisar(resultado);
  }

  return (
    <section className={CARTAO}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-bold">Apagar sem o toque</h2>
          <p className="mt-1 text-sm text-aco">
            {chave.ligada
              ? "Ligada: a rotina da manhã apaga sozinha a loja que o dono encerrou, três dias antes do prazo."
              : "Desligada: nenhuma loja sai sozinha. A rotina da manhã só avisa."}
          </p>
          {chave.mudou && <p className="mt-1 text-xs text-aco/70">{chave.mudou}</p>}
        </div>
        <button type="button" role="switch" aria-checked={chave.ligada} aria-label="Apagar sem o toque" disabled={indo} onClick={tocar} className="pn-interruptor shrink-0">
          <span className="pn-interruptor__bolinha" />
        </button>
      </div>

      {confirmando && !chave.ligada && (
        <div className="mt-4 space-y-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-700">
          <p>
            Toda manhã, a rotina vai apagar sozinha cada loja que o dono encerrou, três dias antes do prazo.{" "}
            <strong>Não tem volta.</strong>
          </p>
          <p>Não entram: loja suspensa, loja com um plano valendo e loja sem dono. Essas continuam esperando por você.</p>
          <p>{chave.naManha}</p>
          <div className="flex flex-wrap gap-2">
            <Agir
              rotulo="Ligar a chave"
              fazer={() => pedir("chave", { ligada: true })}
              avisar={(r) => {
                if (r) setConfirmando(false);
                avisar(r);
              }}
              className="border-red-600 bg-red-600 text-white hover:bg-red-700"
            />
            <button type="button" onClick={() => setConfirmando(false)} className={cn(BOTAO, "border-red-200 text-red-600 hover:bg-white")}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function Loja({ loja, avisar }: { loja: LojaNaTela; avisar: Avisar }) {
  const { id, nome, sai } = loja;
  return (
    <li className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div>
        {nome === null ? (
          <p className="text-sm font-semibold">
            Loja <span className="font-data">{id.slice(0, 8)}</span>
          </p>
        ) : (
          <Link href={`/admin/tenants/${id}`} className="text-sm font-semibold underline-offset-2 hover:underline">
            {nome}
          </Link>
        )}
        <p className="mt-0.5 text-sm text-aco">{loja.quando}</p>
        {sai ? (
          <details className="mt-1 text-sm">
            <summary className="cursor-pointer">Sai: {sai.resumo}</summary>
            <ul className="mt-2 grid gap-x-6 gap-y-0.5 font-data text-xs text-aco sm:grid-cols-2 lg:grid-cols-3">
              {sai.tabelas.map(([tabela, linhas]) => (
                <li key={tabela} className="flex justify-between gap-3">
                  <span className="truncate">{tabela}</span>
                  <span>{linhas}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="mt-1 text-sm text-red-700">Não deu para contar o que ela guarda.</p>
        )}
      </div>
      {loja.trava ? (
        <p className="text-sm font-medium text-amber-700">{loja.trava}</p>
      ) : nome === null ? (
        <Agir rotulo="Terminar de apagar" fazer={() => pedirExclusao(id, "", false)} avisar={avisar} />
      ) : (
        <ApagarLoja tenantId={id} nome={nome} ativa={loja.ativa} aoComecar={() => avisar(null)} aoTerminar={avisar} />
      )}
    </li>
  );
}

/** `lojas` nulo: não deu para ler, e o aviso do topo já diz. */
function Lista({ titulo, lojas, vazio, rodape, avisar }: { titulo: string; lojas: LojaNaTela[] | null; vazio: string; rodape?: string; avisar: Avisar }) {
  return (
    <section className={CARTAO}>
      <h2 className="font-display mb-3 text-base font-bold">
        {titulo}
        {lojas && lojas.length > 0 && ` (${lojas.length})`}
      </h2>
      {lojas === null ? (
        <p className="text-sm text-red-700">Não deu para ler.</p>
      ) : lojas.length === 0 ? (
        <p className="text-sm text-aco">{vazio}</p>
      ) : (
        <ul className="divide-y divide-volt-950/[0.06]">
          {lojas.map((l) => (
            <Loja key={l.id} loja={l} avisar={avisar} />
          ))}
        </ul>
      )}
      {rodape && <p className="mt-3 text-sm text-aco">{rodape}</p>}
    </section>
  );
}

export function EncerramentosClient({ tela }: { tela: TelaDosEncerramentos }) {
  const router = useRouter();
  const [aviso, setAviso] = useState<Resultado | null>(null);
  // As que estão por terminar saem das outras listas, e podem ter vencido.
  const foraEssas = tela.paradas?.length ? "Nenhuma, fora as que estão por terminar." : null;

  function avisar(r: Resultado | null) {
    setAviso(r);
    if (r) router.refresh();
  }

  return (
    <>
      {tela.falhas.length > 0 && (
        <div role="alert" data-estado="erro" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-red-700">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
          <p className="text-sm">
            <strong>Esta página está incompleta.</strong> Não deu para ler: {tela.falhas.join(", ")}. Atualize a página antes de decidir.
          </p>
        </div>
      )}
      {/* Gruda no topo: a loja apagada sai da lista, e a resposta não pode sumir junto. */}
      <div role="status" className="sticky top-20 z-10">
        {aviso && (
          <p className={cn("rounded-xl border px-4 py-3 text-sm font-medium", aviso.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700")}>
            {aviso.message}
          </p>
        )}
      </div>

      {tela.chave && <Chave chave={tela.chave} avisar={avisar} />}
      {(tela.paradas === null || tela.paradas.length > 0) && <Lista titulo="Por terminar" lojas={tela.paradas} vazio="" avisar={avisar} />}
      <Lista titulo="Vencidas" lojas={tela.vencidas} vazio={foraEssas ?? "Nenhuma loja passou dos 90 dias."} avisar={avisar} />
      <Lista titulo="Vencem em até 30 dias" lojas={tela.aVencer} vazio={foraEssas ?? "Nenhuma loja vence nos próximos 30 dias."} avisar={avisar} />
      {tela.noPrazo !== null && tela.noPrazo.length > 0 && <Lista titulo="Com mais de 30 dias pela frente" lojas={tela.noPrazo} vazio="" avisar={avisar} />}
      <Lista
        titulo="Sem dono"
        lojas={tela.semDono}
        vazio="Toda loja no ar tem dono."
        rodape={tela.semDono?.length ? "Não têm data de encerramento e nunca saem sozinhas. Quem decide é você." : undefined}
        avisar={avisar}
      />

      {tela.acessosVencidos !== null && tela.acessosVencidos > 0 && (
        <section className={CARTAO}>
          <h2 className="font-display text-base font-bold">Registros de acesso com mais de 6 meses</h2>
          <p className="mb-3 mt-1 text-sm text-aco">
            {tela.acessosVencidos === 1 ? "1 registro já devia ter saído" : `${tela.acessosVencidos} registros já deviam ter saído`}. A rotina da
            manhã apaga sozinha o que passa dos 6 meses que a lei manda guardar, e desta vez não conseguiu.
          </p>
          <Agir rotulo="Apagar os registros vencidos" fazer={() => pedir("acessos")} avisar={avisar} />
        </section>
      )}

      <section className={CARTAO}>
        <h2 className="font-display mb-3 text-base font-bold">Últimas exclusões</h2>
        {tela.ultimas === null ? (
          <p className="text-sm text-red-700">Não deu para ler.</p>
        ) : tela.ultimas.length === 0 ? (
          <p className="text-sm text-aco">Nenhuma loja foi apagada até hoje.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {tela.ultimas.map((u) => (
              <li key={u.id}>
                <span className="font-data text-xs text-aco" title={u.loja}>
                  {u.loja.slice(0, 8)}
                </span>{" "}
                {u.texto}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
