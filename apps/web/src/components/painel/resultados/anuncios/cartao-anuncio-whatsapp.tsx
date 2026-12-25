"use client";

// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de cartao-meta.tsx).
import React, { useCallback, useEffect, useRef, useState } from "react";

import type { CorpoDoCodigo, ListaDeCodigos, Plataforma } from "@/lib/jornada/anuncio-codigo";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { CARTAO } from "../funil/alternar";
import { FormularioDeCriar } from "./anuncio-whatsapp-formulario";
import { ListaDosCodigos, type AcoesDoCodigo } from "./anuncio-whatsapp-lista";
import { Copiar, MensagemParaOAnuncio, PRIMARIO, SECUNDARIO } from "./anuncio-whatsapp-pecas";

const ROTA = "/api/jornada/codigos-de-anuncio";

export const LEMBRETE_PARA_QUEM_VENDE =
  "Venda no WhatsApp: peça à cliente o código que vem na mensagem dela e anote na venda. Venda no Bling: escreva o código nas observações internas do pedido, entre parênteses. Exemplo: (7K3F2)";

/** `fora`: loja sem a Jornada ou pessoa sem permissão; o cartão não existe. */
export type EstadoDosCodigos =
  | { tipo: "carregando" }
  | { tipo: "erro" }
  | { tipo: "fora" }
  | { tipo: "pronto"; lista: ListaDeCodigos; temLidos: boolean; falhou: boolean };

export type CodigoCriado = { codigo: string; plataforma: Plataforma; mensagem: string | null };

export type AcoesDosCodigos = AcoesDoCodigo & {
  tentarDeNovo: () => void;
  buscar: (texto: string) => void;
  criar: (corpo: CorpoDoCodigo) => Promise<string | null>;
};

function Falha({ texto, aoTentarDeNovo }: { texto: string; aoTentarDeNovo: () => void }) {
  return (
    <div role="alert" className="grid justify-items-start gap-2 rounded-lg bg-canvas-100 px-4 py-3.5">
      <p className="text-15 text-volt-950">{texto}</p>
      <button type="button" onClick={aoTentarDeNovo} className={SECUNDARIO}>
        Tentar de novo
      </button>
    </div>
  );
}

export function VistaDosCodigos({ estado, criado, acoes }: { estado: EstadoDosCodigos; criado: CodigoCriado | null; acoes: AcoesDosCodigos }) {
  const [criando, setCriando] = useState(false);
  const pronto = useRef<HTMLDivElement>(null);
  const abrir = useRef<HTMLButtonElement>(null);

  // Criado: o formulário fecha e o foco vai para a mensagem pronta.
  useEffect(() => {
    if (!criado) return;
    setCriando(false);
    pronto.current?.focus();
  }, [criado]);

  if (estado.tipo === "fora") return null;
  return (
    <section aria-labelledby="whatsapp-titulo" className={cn(CARTAO, "grid min-w-0 gap-3.5 px-4 py-5 md:px-6")}>
      <div>
        <h2 id="whatsapp-titulo" className="font-brand text-20 font-bold text-volt-950">
          Anúncio que abre o WhatsApp
        </h2>
        <p className="text-13 text-slate-600">
          Anúncio que abre a conversa direto não passa por página. Cada um ganha um código, que vai no fim da mensagem pronta.
        </p>
      </div>

      {estado.tipo === "carregando" ? (
        <div role="status" aria-label="Carregando os códigos de anúncio">
          <div className="pn-skeleton h-32 rounded-lg" />
        </div>
      ) : estado.tipo === "erro" ? (
        <Falha texto="Não deu para carregar os códigos. Eles continuam guardados e valendo." aoTentarDeNovo={acoes.tentarDeNovo} />
      ) : (
        <>
          {estado.falhou && <Falha texto="Não deu para atualizar a lista agora." aoTentarDeNovo={acoes.tentarDeNovo} />}
          <p className="rounded-lg bg-aviso-fundo px-3 py-2.5 text-15 font-semibold text-volt-950">
            Só entram na conta as vendas em que quem vende colou o código no pedido.
          </p>

          {criado && (
            <div ref={pronto} tabIndex={-1} data-testid="codigo-criado" className="grid min-w-0 gap-2 rounded-lg border border-cobalt-500 p-3.5">
              <p role="status" className="text-15 font-semibold text-volt-950">
                Código {criado.codigo} criado. Cole a mensagem no anúncio.
              </p>
              <MensagemParaOAnuncio plataforma={criado.plataforma} mensagem={criado.mensagem} codigo={criado.codigo} />
            </div>
          )}

          {estado.lista.codigos.length === 0 && (
            <div className="text-15 text-volt-950">
              <p className="font-semibold">Nenhum código ainda.</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>Crie um código para cada anúncio que abre o WhatsApp.</li>
                <li>Cole a mensagem com o código no anúncio.</li>
                <li>Quem vende cola o código na venda. A venda aparece na campanha.</li>
              </ol>
            </div>
          )}

          {criando ? (
            <FormularioDeCriar
              anuncios={estado.lista.anuncios}
              temLidos={estado.temLidos}
              aoBuscar={acoes.buscar}
              aoCriar={acoes.criar}
              aoCancelar={() => {
                setCriando(false);
                acoes.buscar("");
                requestAnimationFrame(() => abrir.current?.focus());
              }}
            />
          ) : (
            <div>
              <button ref={abrir} type="button" onClick={() => setCriando(true)} className={PRIMARIO}>
                Criar código
              </button>
            </div>
          )}

          <ListaDosCodigos codigos={estado.lista.codigos} acoes={acoes} />

          <div className="grid justify-items-start gap-2 border-t border-line-200 pt-3.5">
            <h3 className="text-15 font-semibold text-volt-950">Lembrete para quem vende</h3>
            <p className="text-13 text-slate-600 [overflow-wrap:anywhere]">{LEMBRETE_PARA_QUEM_VENDE}</p>
            <Copiar texto={LEMBRETE_PARA_QUEM_VENDE} rotulo="Copiar lembrete" />
          </div>
        </>
      )}
    </section>
  );
}

const temForma = (v: unknown): v is ListaDeCodigos =>
  typeof v === "object" && v !== null && Array.isArray((v as ListaDeCodigos).codigos) && Array.isArray((v as ListaDeCodigos).anuncios);

/** Só quem tem `ads:manage`, em loja com a Jornada, monta este cartão. 403 e 404 também não mostram nada. */
export function CartaoAnuncioWhatsapp() {
  const [estado, setEstado] = useState<EstadoDosCodigos>({ tipo: "carregando" });
  const [criado, setCriado] = useState<CodigoCriado | null>(null);
  const busca = useRef("");
  // Busca e recarga podem correr juntas: só a última escreve.
  const ultima = useRef(0);

  const carregar = useCallback(async () => {
    const esta = ++ultima.current;
    const texto = busca.current;
    let lista: ListaDeCodigos | null = null;
    try {
      const r = await authenticatedFetch(texto ? `${ROTA}?busca=${encodeURIComponent(texto)}` : ROTA, { cache: "no-store" });
      if (r.status === 403 || r.status === 404) {
        if (esta === ultima.current) setEstado({ tipo: "fora" });
        return;
      }
      const corpo: unknown = await r.json();
      if (r.ok && temForma(corpo)) lista = corpo;
    } catch {
      // Cai no aviso abaixo.
    }
    if (esta !== ultima.current) return;
    setEstado((antes) => {
      // O que já está na tela fica: erro nunca vira lista vazia.
      if (!lista) return antes.tipo === "pronto" ? { ...antes, falhou: true } : { tipo: "erro" };
      const temLidos = (antes.tipo === "pronto" && antes.temLidos) || lista.anuncios.length > 0;
      return { tipo: "pronto", lista, temLidos, falhou: false };
    });
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function escrever(metodo: "POST" | "PATCH", caminho: string, corpo: unknown): Promise<{ erro: string } | { lido: unknown }> {
    try {
      const r = await authenticatedFetch(caminho, {
        method: metodo,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const lido = (await r.json().catch(() => null)) as { error?: unknown } | null;
      if (!r.ok) return { erro: typeof lido?.error === "string" ? lido.error : "Não deu certo. Tente de novo." };
      return { lido };
    } catch {
      return { erro: "Sem conexão. Tente de novo." };
    }
  }

  async function mudar(codigo: string, corpo: unknown): Promise<string | null> {
    const feito = await escrever("PATCH", `${ROTA}/${codigo}`, corpo);
    if ("erro" in feito) return feito.erro;
    // O painel "criado" mostraria a mensagem antiga.
    setCriado((c) => (c?.codigo === codigo ? null : c));
    await carregar();
    return null;
  }

  const acoes: AcoesDosCodigos = {
    tentarDeNovo: () => {
      setEstado((e) => (e.tipo === "erro" ? { tipo: "carregando" } : e));
      void carregar();
    },
    buscar: (texto) => {
      if (texto === busca.current) return;
      busca.current = texto;
      void carregar();
    },
    criar: async (corpo) => {
      const feito = await escrever("POST", ROTA, corpo);
      if ("erro" in feito) return feito.erro;
      const codigo = (feito.lido as { codigo?: unknown } | null)?.codigo;
      if (typeof codigo !== "string") return "Não deu certo. Tente de novo.";
      setCriado({ codigo, plataforma: corpo.plataforma, mensagem: corpo.mensagem ?? null });
      busca.current = "";
      await carregar();
      return null;
    },
    mudar,
    arquivar: (codigo, arquivado) => mudar(codigo, { arquivado }),
  };

  return <VistaDosCodigos estado={estado} criado={criado} acoes={acoes} />;
}
