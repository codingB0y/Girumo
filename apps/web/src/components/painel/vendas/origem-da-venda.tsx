"use client";

import { useRef, useState } from "react";
import { lerCodigoDigitado } from "@/lib/jornada/codigo-digitado";
import { ROTULOS_DE_ORIGEM, podeContarComoConheceu } from "@/lib/painel/origem-da-venda";
import { mensagemDeErro } from "@/lib/painel/vendas";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { ORIGENS_DECLARADAS, type OrigemDeclarada, type RastroDaVenda, type VendaDoMes } from "@/lib/vendas/tipos";
import { ANEL_DE_FOCO } from "./itens-da-venda";
import { CampoDoCodigo } from "./previa-do-codigo";

const ERRO_AO_MARCAR = "Não deu pra salvar a origem. Tente de novo.";
const CODIGO_TORTO = "Digite o código de 5 letras e números, como 7K3F2.";
const BOTAO = "min-h-11 rounded-[var(--radius-control)] px-3 text-13 font-semibold aria-disabled:opacity-50";

type PainelProps = {
  venda: Pick<VendaDoMes, "id">;
  rastro: RastroDaVenda;
  cliente: string;
  aoFechar: () => void;
  aoSalvar: (aviso: string) => Promise<void>;
  aoMudou: () => Promise<boolean>;
};

/** Ligar pelo código ou anotar o que o cliente contou (`POST /api/vendas/[id]/origem`). */
function PainelDaOrigem({ venda, rastro, cliente, aoFechar, aoSalvar, aoMudou }: PainelProps) {
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  // `aria-disabled` em vez de `disabled`: o foco não cai no `body` enquanto salva.
  const enviandoRef = useRef(false);

  async function enviar(corpo: { codigo: string } | { declarada: OrigemDeclarada }, aviso: string) {
    if (enviandoRef.current) return;
    enviandoRef.current = true;
    setEnviando(true);
    setErro("");
    try {
      const res = await authenticatedFetch(`/api/vendas/${venda.id}/origem`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      if (!res.ok) {
        setErro(mensagemDeErro(await res.json().catch(() => null), ERRO_AO_MARCAR));
        if (res.status === 403 || res.status === 409) void aoMudou();
        return;
      }
      await aoSalvar(aviso);
    } catch {
      setErro(ERRO_AO_MARCAR);
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }

  function ligar() {
    const lido = lerCodigoDigitado(codigo);
    if (!lido) {
      setErro(CODIGO_TORTO);
      return;
    }
    void enviar({ codigo: lido }, `Venda de ${cliente} ligada à conversa.`);
  }

  const idTitulo = `origem-${venda.id}-titulo`;

  return (
    <div className="flex flex-col gap-3">
      <form
        aria-labelledby={idTitulo}
        onSubmit={(e) => {
          e.preventDefault();
          ligar();
        }}
        className="flex flex-col gap-2"
      >
        <h3 id={idTitulo} className="text-[14px] font-semibold text-volt-950">
          Ligar pelo código
        </h3>
        <CampoDoCodigo
          id={`origem-${venda.id}-codigo`}
          rotulo="Código da conversa"
          valor={codigo}
          aoMudar={(valor) => {
            setCodigo(valor);
            setErro("");
          }}
        />
        <button type="submit" aria-disabled={enviando} className={cn(BOTAO, "bg-volt-950 text-paper-0", ANEL_DE_FOCO)}>
          Ligar à venda
        </button>
      </form>

      {podeContarComoConheceu(rastro) && (
        <fieldset>
          <legend className="mb-2 text-[14px] font-semibold text-volt-950">Como conheceu a loja?</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ORIGENS_DECLARADAS.map((origem) => (
              <button
                key={origem}
                type="button"
                aria-pressed={rastro.declarada === origem}
                aria-disabled={enviando}
                onClick={() =>
                  void enviar({ declarada: origem }, `Origem da venda de ${cliente} anotada: ${ROTULOS_DE_ORIGEM[origem]}.`)
                }
                className={cn(
                  BOTAO,
                  "border border-line-200 bg-paper-0 text-volt-950 aria-pressed:border-volt-950 aria-pressed:bg-volt-950 aria-pressed:text-paper-0",
                  ANEL_DE_FOCO,
                )}
              >
                {ROTULOS_DE_ORIGEM[origem]}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {/* Sempre montado: o erro precisa ser anunciado quando aparece. */}
      <p role="alert" className="text-13 text-danger-700 empty:hidden">
        {erro}
      </p>
      <button type="button" onClick={aoFechar} className={cn(BOTAO, "self-start border border-line-200 text-volt-950", ANEL_DE_FOCO)}>
        Cancelar
      </button>
    </div>
  );
}

type Props = {
  venda: Pick<VendaDoMes, "id">;
  rastro: RastroDaVenda;
  cliente: string;
  aberta: boolean;
  aoAbrir: () => void;
  aoFechar: () => void;
  aoFocarTitulo: () => void;
  aoMudou: () => Promise<boolean>;
  /** Anúncio do que foi salvo, numa região fora das linhas. */
  anunciar: (aviso: string) => void;
};

/** A linha "de onde veio" de cada venda e o painel "Origem" dela. */
export function OrigemDaVendaNaLista({ venda, rastro, cliente, aberta, aoAbrir, aoFechar, aoFocarTitulo, aoMudou, anunciar }: Props) {
  const botaoRef = useRef<HTMLButtonElement>(null);
  const painelRef = useRef<HTMLDivElement>(null);
  const idPainel = `painel-origem-${venda.id}`;

  // O foco sai do painel antes de ele desmontar, senão cai no `body`.
  function fechar() {
    if (botaoRef.current) botaoRef.current.focus();
    else aoFocarTitulo();
    aoFechar();
  }

  async function salvou(aviso: string) {
    const atualizou = await aoMudou();
    anunciar(atualizou ? aviso : `${aviso} Não deu pra atualizar a lista agora.`);
    // Resposta atrasada não rouba o foco de quem já está em outra venda.
    const ativo = document.activeElement;
    if (ativo === document.body || painelRef.current?.contains(ativo)) fechar();
    else aoFechar();
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 px-4 pb-3">
        <p data-testid="origem-da-venda" className="min-w-0 flex-1 break-words text-12 text-slate-600">
          {rastro.texto ?? "Sem origem"}
        </p>
        {rastro.podeMarcar && (
          <button
            ref={botaoRef}
            type="button"
            aria-expanded={aberta}
            aria-controls={idPainel}
            aria-label={`${aberta ? "Fechar origem" : "Origem"} da venda de ${cliente}`}
            onClick={aberta ? fechar : aoAbrir}
            className={cn(BOTAO, "shrink-0 border border-line-200 bg-paper-0 text-12 text-volt-950", ANEL_DE_FOCO)}
          >
            {aberta ? "Fechar" : "Origem"}
          </button>
        )}
      </div>
      {aberta && (
        <div ref={painelRef} id={idPainel} className="px-4 pb-4">
          <PainelDaOrigem venda={venda} rastro={rastro} cliente={cliente} aoFechar={fechar} aoSalvar={salvou} aoMudou={aoMudou} />
        </div>
      )}
    </>
  );
}
