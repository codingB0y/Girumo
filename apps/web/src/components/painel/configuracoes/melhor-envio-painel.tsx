// apps/web/src/components/painel/configuracoes/melhor-envio-painel.tsx
"use client";

// React no escopo: o tsx do teste usa o runtime clássico de JSX (mesmo padrão de bling-painel.tsx).
import React from "react";

import { AlertTriangle, ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import type { CartaoMelhorEnvio } from "@/lib/melhor-envio/cartao";
import { cn } from "@/lib/utils";
import { Chip } from "./bling-painel";
import { AJUDA, ANEL, BLOCO, CARTAO, PRIMARIO, SECUNDARIO } from "./bling-painel-estilo";
import type { Tom } from "./bling-painel-texto";
import {
  chipDoMelhorEnvio,
  entregasEm7Dias,
  linhaDaConta,
  recadoDeReautorizar,
  textoAntesDaPrimeira,
  textoDoErro,
  ultimaConsulta,
} from "./melhor-envio-painel-texto";

export type OcupadoDoMelhorEnvio = "conectar" | "desconectar" | null;

export type PropsDoMelhorEnvio = {
  /** Corpo de GET /api/integracoes/melhor-envio. */
  cartao: CartaoMelhorEnvio;
  agora: Date;
  ocupado: OcupadoDoMelhorEnvio;
  onConectar: () => void;
  onDesconectar: () => void;
};

type ConexaoMe = NonNullable<CartaoMelhorEnvio["conexao"]>;

const AVISO = "flex gap-2 text-13 text-warning-700";
const AJUDA_DO_CONECTAR = "melhor-envio-ajuda";

/** Uma seção só, com o mesmo nome em todo estado: é por ela que o leitor de tela acha o Melhor Envio. */
function Cartao({ subtitulo, chip, children }: { subtitulo?: string; chip?: { texto: string; tom: Tom }; children: React.ReactNode }) {
  return (
    <section className={CARTAO} data-testid="configuracoes-melhor-envio" aria-labelledby="melhor-envio-titulo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="melhor-envio-titulo" className="text-20 font-semibold text-volt-950">
          Melhor Envio
          {subtitulo && <span className="font-normal text-slate-600">{` · ${subtitulo}`}</span>}
        </h2>
        {chip && <Chip {...chip} />}
      </div>
      {children}
    </section>
  );
}

const Carregando = () => <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />;
const Alerta = () => <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />;

type PropsDoBotao = { tipo: "conectar" | "desconectar"; rotulo: string; acao: () => void; p: PropsDoMelhorEnvio; descricao?: string };

/** Conectar sai do site (para a tela do Melhor Envio): o ícone e o texto escondido avisam, como no Bling. */
function Botao({ tipo, rotulo, acao, p, descricao }: PropsDoBotao) {
  const conecta = tipo === "conectar";
  return (
    <button
      type="button"
      onClick={acao}
      disabled={p.ocupado !== null}
      aria-describedby={descricao}
      className={cn(conecta ? PRIMARIO : SECUNDARIO, ANEL)}
    >
      {p.ocupado === tipo && <Carregando />}
      {rotulo}
      {conecta && (
        <>
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only"> (abre o Melhor Envio)</span>
        </>
      )}
    </button>
  );
}

function NaoConectado({ p }: { p: PropsDoMelhorEnvio }) {
  return (
    <div className={cn(BLOCO, "max-w-[680px] space-y-4")}>
      <p className="text-15 text-volt-950">
        Avise “entregue” e “não entregue” sozinho: a Girumo lê o andamento das etiquetas da sua conta do Melhor Envio. Só leitura:
        não compra nem altera etiqueta.
      </p>
      <div>
        <Botao tipo="conectar" rotulo="Conectar Melhor Envio" acao={p.onConectar} p={p} descricao={AJUDA_DO_CONECTAR} />
        <p id={AJUDA_DO_CONECTAR} className={cn(AJUDA, "mt-2")}>
          Entre com a conta do Melhor Envio que compra as etiquetas da loja. Se o navegador já estiver nela com outra conta, use uma
          janela anônima.
        </p>
      </div>
    </div>
  );
}

function Conectada({ c, p }: { c: ConexaoMe; p: PropsDoMelhorEnvio }) {
  const consulta = c.ultimaConsultaEm ? ultimaConsulta(c.ultimaConsultaEm, p.agora) : null;
  const antesDaPrimeira = c.primeiraPassadaFeita || c.ultimoErro ? null : textoAntesDaPrimeira(c.ultimaConsultaEm);
  return (
    <>
      <ul className={cn(BLOCO, "space-y-1 text-[14px] text-volt-950")}>
        <li>{linhaDaConta(c, "Conectado à conta ") ?? "Conectado ao Melhor Envio"}</li>
        {antesDaPrimeira ? <li>{antesDaPrimeira}</li> : c.primeiraPassadaFeita && <li>{entregasEm7Dias(p.cartao.entreguesEm7Dias)}</li>}
        {consulta && <li>{consulta}</li>}
      </ul>
      {c.temEtiqueta === false && (
        <p className={cn(AVISO, "mt-4")}>
          <Alerta />
          Esta conta não tem nenhuma etiqueta. Se as etiquetas da loja saem por outra conta do Melhor Envio, desconecte e conecte com
          ela.
        </p>
      )}
      {c.ultimoErro && (
        <p className={cn(AVISO, "mt-4")}>
          <Alerta />
          {`A última consulta falhou: ${textoDoErro(c.ultimoErro)}`}
        </p>
      )}
      <div className="mt-5">
        <Botao tipo="desconectar" rotulo="Desconectar" acao={p.onDesconectar} p={p} />
      </div>
    </>
  );
}

function Reautorizar({ c, p }: { c: ConexaoMe; p: PropsDoMelhorEnvio }) {
  const conta = linhaDaConta(c, "Última conta conectada: ");
  return (
    <div className={BLOCO}>
      <div role="alert" className="text-13 text-danger-700">
        <p className="font-semibold">{recadoDeReautorizar(c.ultimoErro)}</p>
        <p className="mt-1">Clique em Reconectar e entre com a conta do Melhor Envio que compra as etiquetas da loja.</p>
      </div>
      {conta && <p className="mt-3 text-[14px] text-volt-950">{conta}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <Botao tipo="conectar" rotulo="Reconectar" acao={p.onConectar} p={p} />
        <Botao tipo="desconectar" rotulo="Desconectar" acao={p.onDesconectar} p={p} />
      </div>
    </div>
  );
}

/** O desenho do cartão do Melhor Envio em Configurações › Integrações, testado sem navegador. */
export function PainelDoMelhorEnvio(p: PropsDoMelhorEnvio): React.JSX.Element | null {
  const { cartao } = p;
  if (!cartao.liberado) return null;
  if (!cartao.disponivel) {
    return (
      <Cartao>
        <p className="mt-2 text-13 text-slate-600">Integração indisponível no momento</p>
      </Cartao>
    );
  }
  const c = cartao.conexao;
  if (!c) {
    return (
      <Cartao subtitulo="não conectado">
        <NaoConectado p={p} />
      </Cartao>
    );
  }
  return (
    <Cartao chip={chipDoMelhorEnvio(c)}>
      {c.status === "reautorizar" ? <Reautorizar c={c} p={p} /> : <Conectada c={c} p={p} />}
    </Cartao>
  );
}

/** A rota falhou: dizer isso, nunca mostrar "não conectado" (seria estado inventado). */
export function MelhorEnvioComErro({ onTentar }: { onTentar: () => void }): React.JSX.Element {
  return (
    <Cartao>
      <p role="alert" className="mt-2 text-13 text-danger-700">
        Não deu para carregar a integração com o Melhor Envio.
      </p>
      <button type="button" onClick={onTentar} className={cn(SECUNDARIO, ANEL, "mt-4")}>
        Tentar de novo
      </button>
    </Cartao>
  );
}

/** A linha da tela do Rastreio, junto dos avisos: o "entregue" sozinho depende do Melhor Envio. */
export function ConviteParaConectar(): React.JSX.Element {
  return (
    <p className="mt-3 text-13 text-slate-600">
      Para avisar “entregue” e “não entregue” sozinho,{" "}
      <Link href="/painel/configuracoes?secao=integracoes" className={cn("text-cobalt-700 underline underline-offset-2", ANEL)}>
        conecte o Melhor Envio
      </Link>
      .
    </p>
  );
}
