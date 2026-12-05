// apps/web/src/components/painel/configuracoes/melhor-envio.tsx
"use client";

import { type JSX, useCallback, useEffect, useRef, useState } from "react";
import { useConfirmacao } from "@/components/painel/confirmacao";
import { useRastreioLiberado } from "@/components/painel/rastreio/use-rastreio-liberado";
import { useToast } from "@/components/toast";
import type { CartaoMelhorEnvio } from "@/lib/melhor-envio/cartao";
import type { MotivoDoRetorno } from "@/lib/melhor-envio/conexao";
import { authenticatedFetch } from "@/lib/supabase/client";
import { RetornoDoBling } from "./bling-painel";
import { ConviteParaConectar, MelhorEnvioComErro, PainelDoMelhorEnvio, type OcupadoDoMelhorEnvio } from "./melhor-envio-painel";
import { convidarAConectar, faixaDoRetorno, mensagemDoRetornoMe } from "./melhor-envio-painel-texto";

type Carga = "carregando" | "ok" | "erro" | "proibido";

const ROTA = "/api/integracoes/melhor-envio";
const INDISPONIVEL = "Integração indisponível no momento";

/** Corpo de erro das rotas do Melhor Envio; 503 traz só `"indisponivel"`, que não é frase. */
async function erroDaResposta(res: Response, padrao: string): Promise<string> {
  if (res.status === 503) return INDISPONIVEL;
  const corpo = (await res.json().catch(() => ({}))) as { error?: unknown };
  return typeof corpo.error === "string" && corpo.error ? corpo.error : padrao;
}

/**
 * Configurações › Integrações › Melhor Envio: estado e chamadas. O desenho é `PainelDoMelhorEnvio`, testado sem
 * navegador. Só com o Rastreio liberado e para dono e administração (`settings:connection`): para os outros o cartão
 * nem aparece e a rota nem é chamada.
 */
export function MelhorEnvio(): JSX.Element | null {
  const pode = useRastreioLiberado();
  const toast = useToast();
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const [carga, setCarga] = useState<Carga>("carregando");
  const [cartao, setCartao] = useState<CartaoMelhorEnvio | null>(null);
  const [agora, setAgora] = useState(() => new Date());
  const [ocupado, setOcupado] = useState<OcupadoDoMelhorEnvio>(null);
  const [retorno, setRetorno] = useState<MotivoDoRetorno | null>(null);

  // Só a última chamada de `carregar` escreve estado; o desmonte também invalida.
  const ultimaCarga = useRef(0);

  const carregar = useCallback(async () => {
    const minha = ++ultimaCarga.current;
    setCarga((atual) => (atual === "ok" ? atual : "carregando"));
    try {
      const res = await authenticatedFetch(ROTA);
      if (minha !== ultimaCarga.current) return;
      if (res.status === 403) {
        setCarga("proibido");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const dados = (await res.json()) as CartaoMelhorEnvio;
      if (minha !== ultimaCarga.current) return;
      setCartao(dados);
      setAgora(new Date());
      setCarga("ok");
    } catch {
      if (minha === ultimaCarga.current) setCarga("erro");
    }
  }, []);

  useEffect(() => {
    if (pode) void carregar();
    return () => {
      // É um contador, não um nó do DOM: queremos mesmo o valor de agora.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      ultimaCarga.current++;
    };
  }, [pode, carregar]);

  // A volta do OAuth (`retorno`) chega com `?melhorenvio=`: mostra uma vez e tira da URL. O `secao` fica, para um
  // F5 continuar na porta Integrações sem repetir a mensagem.
  useEffect(() => {
    const busca = new URLSearchParams(window.location.search);
    const motivo = busca.get("melhorenvio");
    if (motivo === null) return;
    if (mensagemDoRetornoMe(motivo)) setRetorno(motivo as MotivoDoRetorno);
    busca.delete("melhorenvio");
    const resto = busca.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${resto ? `?${resto}` : ""}${window.location.hash}`);
  }, []);

  // "Voltar" na tela do Melhor Envio pode restaurar a página do bfcache com o Conectar ainda girando.
  useEffect(() => {
    const aoVoltar = (e: PageTransitionEvent) => {
      if (e.persisted) setOcupado(null);
    };
    window.addEventListener("pageshow", aoVoltar);
    return () => window.removeEventListener("pageshow", aoVoltar);
  }, []);

  async function conectar() {
    setOcupado("conectar");
    try {
      const res = await authenticatedFetch(`${ROTA}/conectar`, { method: "POST" });
      if (res.ok) {
        const { url } = (await res.json()) as { url?: unknown };
        if (typeof url === "string" && url) {
          // Continua "ocupado" até a página sair para o Melhor Envio: um segundo clique abriria outro state.
          window.location.assign(url);
          return;
        }
      }
      toast(await erroDaResposta(res, "Não foi possível começar a conexão com o Melhor Envio."), "error");
    } catch {
      toast("Erro de conexão.", "error");
    }
    setOcupado(null);
  }

  async function desconectar() {
    const ok = await pedirConfirmacao({
      titulo: "Desconectar o Melhor Envio",
      texto: "Desconectar o Melhor Envio? Os avisos de “entregue” e “não entregue” voltam a depender da Yampi.",
      rotulo: "Desconectar",
      destrutivo: true,
    });
    if (!ok) return;
    setOcupado("desconectar");
    try {
      const res = await authenticatedFetch(ROTA, { method: "DELETE" });
      if (!res.ok) {
        toast(await erroDaResposta(res, "Não foi possível desconectar o Melhor Envio."), "error");
        return;
      }
      setRetorno(null);
      toast("Melhor Envio desconectado.");
      await carregar();
    } catch {
      toast("Erro de conexão.", "error");
    } finally {
      setOcupado(null);
    }
  }

  if (!pode || carga === "proibido") return null;

  function conteudo(): JSX.Element {
    if (carga === "erro") return <MelhorEnvioComErro onTentar={() => void carregar()} />;
    if (carga === "carregando" || !cartao) {
      return (
        <div className="pn-skeleton h-40 rounded-[var(--radius-control)]" role="status">
          <span className="sr-only">Carregando a integração com o Melhor Envio</span>
        </div>
      );
    }
    return (
      <PainelDoMelhorEnvio
        cartao={cartao}
        agora={agora}
        ocupado={ocupado}
        onConectar={() => void conectar()}
        onDesconectar={() => void desconectar()}
      />
    );
  }

  const faixa = faixaDoRetorno(retorno, cartao);
  return (
    <div className="space-y-3">
      {/* Montada antes do cartão: a mensagem do `?melhorenvio=` entra numa região que já existe e é lida. */}
      <div aria-live="polite" aria-atomic="true">
        {faixa && <RetornoDoBling {...faixa} />}
      </div>
      {conteudo()}
      {folhaDeConfirmacao}
    </div>
  );
}

/**
 * A linha "conecte o Melhor Envio" da tela do Rastreio. Lê o cartão sozinha e some quando não cabe (já conectado,
 * integração indisponível, rota falhando): é um convite, não um estado.
 */
export function ConviteDoMelhorEnvio(): JSX.Element | null {
  const pode = useRastreioLiberado();
  const [convidar, setConvidar] = useState(false);

  useEffect(() => {
    if (!pode) return;
    let vivo = true;
    authenticatedFetch(ROTA)
      .then(async (res) => (res.ok ? ((await res.json()) as CartaoMelhorEnvio) : null))
      .then((c) => {
        if (vivo) setConvidar(c !== null && convidarAConectar(c));
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [pode]);

  return pode && convidar ? <ConviteParaConectar /> : null;
}
