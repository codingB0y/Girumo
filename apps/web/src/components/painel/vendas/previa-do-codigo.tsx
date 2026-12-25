"use client";

import { useEffect, useRef, useState } from "react";
import { lerCodigoDigitado } from "@/lib/jornada/codigo-digitado";
import { frasesDasAcoes, mancheteDaVisita, textoDeAntes } from "@/lib/painel/origem-da-venda";
import { mensagemDeErro, quandoFoi } from "@/lib/painel/vendas";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { AnuncioDoCodigo, CodigoAchado } from "@/lib/vendas/tipos";
import { ANEL_DE_FOCO, CLASSE_DO_CAMPO, CLASSE_DO_ROTULO } from "./itens-da-venda";

const ESPERA_MS = 400;
const NAO_ACHEI = "Não achei esse código.";
const FALHA = "Não deu pra buscar o código agora.";

type Leitura = { codigo: string } & ({ achado: CodigoAchado } | { erro: string; repetir: boolean });

async function buscarCodigo(codigo: string, sinal: AbortSignal): Promise<Leitura> {
  const res = await authenticatedFetch(`/api/jornada/codigo/${codigo}`, { cache: "no-store", signal: sinal });
  const corpo: unknown = await res.json().catch(() => null);
  if (res.ok && corpo) return { codigo, achado: corpo as CodigoAchado };
  if (res.status === 404) return { codigo, erro: NAO_ACHEI, repetir: false };
  return { codigo, erro: res.status === 429 ? mensagemDeErro(corpo, FALHA) : FALHA, repetir: true };
}

/** Código fixo do anúncio que abre o WhatsApp: não há visita para mostrar. */
function Anuncio({ anuncio }: { anuncio: AnuncioDoCodigo }) {
  return (
    <div className="flex flex-col gap-1.5 break-words rounded-xl border border-line-200 bg-paper-0 px-4 py-3 text-13 text-slate-600">
      <p className="text-[14px] font-semibold text-volt-950">
        Veio do anúncio “{anuncio.nome ?? anuncio.campanha}” ({anuncio.canal})
      </p>
      {anuncio.nome && <p>Campanha: {anuncio.campanha}</p>}
      <p>O anúncio abre o WhatsApp direto, sem passar por página.</p>
    </div>
  );
}

function AparelhoDividido() {
  return (
    <p className="rounded-xl border border-line-200 bg-paper-0 px-4 py-3 text-13 text-slate-600">
      Este aparelho é usado por mais de uma pessoa: o que cada uma fez não aparece aqui.
    </p>
  );
}

function Visita({ achado }: { achado: Extract<CodigoAchado, { ultima: unknown }> }) {
  const { ultima, antes } = achado;
  const agora = new Date();
  const acoes = frasesDasAcoes(ultima.acoes);
  return (
    <div className="flex flex-col gap-1.5 break-words rounded-xl border border-line-200 bg-paper-0 px-4 py-3 text-13 text-slate-600">
      <p className="text-[14px] font-semibold text-volt-950">{mancheteDaVisita(ultima)}</p>
      <p className="font-data text-12">{quandoFoi(ultima.quando, agora)}</p>
      {ultima.pagina && <p className="break-all">Entrou por {ultima.pagina}</p>}
      {ultima.produtos.length > 0 && <p>Viu: {ultima.produtos.join(", ")}</p>}
      {acoes.length > 0 && (
        <ul className="list-disc pl-4 text-volt-950">
          {acoes.map((frase) => (
            <li key={frase}>{frase}</li>
          ))}
        </ul>
      )}
      {antes && <p>{textoDeAntes(antes, agora)}</p>}
    </div>
  );
}

function Achado({ achado }: { achado: CodigoAchado }) {
  if ("anuncio" in achado) return <Anuncio anuncio={achado.anuncio} />;
  return "ultima" in achado ? <Visita achado={achado} /> : <AparelhoDividido />;
}

/**
 * O que o cliente viu no site, pelo código da conversa. Só chama a rota com um
 * código que se lê inteiro; resposta atrasada de um código antigo é descartada.
 * A região viva fica sempre montada: inserida já com texto, não seria anunciada.
 */
export function PreviaDoCodigo({ texto }: { texto: string }) {
  const codigo = lerCodigoDigitado(texto);
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const [parado, setParado] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const regiao = useRef<HTMLDivElement>(null);
  const atual = leitura && leitura.codigo === codigo ? leitura : null;

  // A dica de código torto espera ela parar de digitar.
  useEffect(() => {
    const espera = setTimeout(() => setParado(texto), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [texto]);

  useEffect(() => {
    if (!codigo) return;
    const cancelar = new AbortController();
    const espera = setTimeout(() => {
      buscarCodigo(codigo, cancelar.signal)
        .catch((): Leitura => ({ codigo, erro: FALHA, repetir: true }))
        .then((lida) => {
          if (!cancelar.signal.aborted) setLeitura(lida);
        });
    }, ESPERA_MS);
    return () => {
      clearTimeout(espera);
      cancelar.abort();
    };
  }, [codigo, tentativa]);

  const torto = !codigo && texto.trim() !== "" && parado === texto;

  return (
    <div ref={regiao} tabIndex={-1} role="status" data-testid="previa-do-codigo" className="empty:hidden">
      {torto && <p className="text-13 text-slate-600">O código tem 5 letras e números, como 7K3F2.</p>}
      {codigo && !atual && <p className="text-13 text-slate-600">Procurando o código…</p>}
      {atual && "achado" in atual && <Achado achado={atual.achado} />}
      {atual && "erro" in atual && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-13 text-danger-700">{atual.erro}</p>
          {atual.repetir && (
            <button
              type="button"
              onClick={() => {
                // O botão some no clique: o foco fica na prévia, não no `body`.
                regiao.current?.focus();
                setLeitura(null);
                setTentativa((n) => n + 1);
              }}
              className={cn("min-h-11 px-2 text-13 font-semibold text-cobalt-500", ANEL_DE_FOCO)}
            >
              Tentar de novo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type CampoProps = {
  id: string;
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  /** Complemento do rótulo, como "(opcional)". */
  complemento?: string;
  /** Linha fixa de ajuda, lida junto com o campo. */
  ajuda?: string;
};

/** Campo do código com a prévia embaixo. Enter fica por conta do `<form>` de quem usa. */
export function CampoDoCodigo({ id, rotulo, valor, aoMudar, complemento, ajuda }: CampoProps) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <label htmlFor={id} className={CLASSE_DO_ROTULO}>
          {rotulo} {complemento && <span className="font-normal text-slate-600">{complemento}</span>}
        </label>
        <input
          id={id}
          value={valor}
          onChange={(e) => aoMudar(e.target.value)}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={40}
          placeholder="Ex.: 7K3F2"
          aria-describedby={ajuda ? `${id}-ajuda` : undefined}
          className={cn(CLASSE_DO_CAMPO, "font-data")}
        />
        {ajuda && (
          <p id={`${id}-ajuda`} className="mt-1 text-12 text-slate-600">
            {ajuda}
          </p>
        )}
      </div>
      <PreviaDoCodigo texto={valor} />
    </div>
  );
}
