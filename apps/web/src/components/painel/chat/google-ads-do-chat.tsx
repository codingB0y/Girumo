// apps/web/src/components/painel/chat/google-ads-do-chat.tsx
"use client";

import { ChevronRight } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { useRole } from "@/components/painel/role-provider";
import {
  aguardandoConta,
  avisoDasListas,
  conectadoComo,
  contaDeAnuncios,
  gravaSemPerguntar,
  manualPreenchido,
  motivoDaVolta,
  pedeRecarregarEstado,
  perguntaAoDesconectar,
  outraContaNoChat,
  rotuloDaConta,
  situacaoDoGoogleAds,
  textoDoErro,
  TEXTO_DO_GOOGLE_ADS as T,
  type SituacaoDoGoogleAds,
} from "@/lib/chat/google-ads-tela";
import type {
  ContaDoGoogleAds,
  EstadoDoGoogleAds,
  PedidoDeConta,
  RespostaDasContas,
  RespostaDeAtivar,
} from "@/lib/google-ads/contrato";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { AJUDA, AVISO, CAMPO, PRIMARIO, ROTULO, SECUNDARIO, TITULO } from "./classes-da-aba";
import type { EditorDoChat } from "./use-editor-do-chat";

const ROTA = "/api/integracoes/google-ads";
const SEM_REDE = T.erroPadrao;

type Ocupado = null | "conectar" | "contas" | "conta" | "ativar" | "desligar" | "desconectar" | "testar";
type Mensagem = { texto: string; erro: boolean } | null;
type Contas =
  | { carga: "parado" | "carregando" }
  | { carga: "ok"; contas: ContaDoGoogleAds[]; truncado: boolean }
  | { carga: "erro"; texto: string };

async function lerCorpo(r: Response): Promise<unknown> {
  return r.json().catch(() => null);
}

/** `GET /api/integracoes/google-ads`: `null` enquanto carrega ou quando a rota não responde (o bloco cai no manual ou some). */
export function useEstadoDoGoogleAds(): { estado: EstadoDoGoogleAds | null; carregando: boolean; recarregar: () => Promise<void> } {
  const [estado, setEstado] = useState<EstadoDoGoogleAds | null>(null);
  const [carregando, setCarregando] = useState(true);
  const ultima = useRef(0);
  const recarregar = useCallback(async () => {
    const minha = ++ultima.current;
    try {
      const r = await authenticatedFetch(ROTA, { cache: "no-store" });
      const corpo = (await lerCorpo(r)) as EstadoDoGoogleAds | null;
      if (minha !== ultima.current) return;
      setEstado(r.ok && corpo && typeof corpo.disponivel === "boolean" ? corpo : null);
    } catch {
      if (minha === ultima.current) setEstado(null);
    } finally {
      if (minha === ultima.current) setCarregando(false);
    }
  }, []);
  useEffect(() => {
    void recarregar();
    const contador = ultima;
    return () => {
      contador.current++;
    };
  }, [recarregar]);
  return { estado, carregando, recarregar };
}

type Props = {
  editor: EditorDoChat;
  estado: EstadoDoGoogleAds | null;
  carregando: boolean;
  recarregarEstado: () => Promise<void>;
  contaDeServico: string | null;
  /** O bloco manual de hoje (e-mail da conta de serviço, os dois campos e o teste). */
  manual: React.ReactNode;
  onTestar: () => void;
  testando: boolean;
  resultadoDoTeste: string | null;
};

/** Bloco "Google Ads" da aba Instalar: estado e chamadas. As regras ficam em `lib/chat/google-ads-tela`. */
export function GoogleAdsDoChat({ editor, estado, carregando, recarregarEstado, contaDeServico, manual, onTestar, testando, resultadoDoTeste }: Props) {
  const { can } = useRole();
  const podeConectar = can("settings:connection");
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const salvo = editor.salvo;
  const chatId = salvo?.id ?? "";
  const doChat = editor.edicao?.ajustes.googleAds ?? { conta: null, conversao: null };
  const conexao = estado?.conexao ?? null;
  const contasComListas = conexao?.contasComListas ?? null;

  const [ocupado, setOcupado] = useState<Ocupado>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [contas, setContas] = useState<Contas>({ carga: "parado" });
  const [escolhida, setEscolhida] = useState(0);
  const [trocando, setTrocando] = useState(false);
  const [aSalvar, setASalvar] = useState(false);
  const [falhouConta, setFalhouConta] = useState(false);
  const antesDeDesligar = useRef<{ conta: string | null; conversao: string | null } | null>(null);
  const sujoAgora = useRef(false);
  sujoAgora.current = editor.sujo;

  // A volta do Google (`?googleads=`): mostra uma vez e tira o parâmetro da URL, ficando na aba Instalar (molde: o
  // `?melhorenvio=`). O estado já é lido do zero na montagem, então depois de `conectado` ele chega atualizado.
  useEffect(() => {
    const bruto = new URLSearchParams(window.location.search).get("googleads");
    if (bruto === null) return;
    const volta = motivoDaVolta(bruto);
    if (volta) setMensagem({ texto: volta.texto, erro: volta.motivo !== "conectado" });
    window.history.replaceState(null, "", `${window.location.pathname}?aba=instalar${window.location.hash}`);
  }, []);

  let situacao: SituacaoDoGoogleAds = situacaoDoGoogleAds({ estado, contaDeServico, googleAdsDoChat: doChat, carregando });
  // Só dono e administração escolhem a conta; quem perdeu o papel vê o recado de espera.
  if (situacao === "escolher_conta" && !podeConectar) situacao = "aguardando_conta";
  const escolhendo = situacao === "escolher_conta" || (trocando && conexao?.status === "ativa" && conexao.conectadaPorMim && podeConectar);

  const falhou = (texto: string) => setMensagem({ texto, erro: true });

  const sequenciaDeContas = useRef(0);
  const buscarContas = useCallback(async () => {
    const minha = ++sequenciaDeContas.current;
    const vigente = () => minha === sequenciaDeContas.current;
    setContas({ carga: "carregando" });
    setEscolhida(0);
    try {
      const r = await authenticatedFetch(`${ROTA}/contas`, { cache: "no-store" });
      const corpo = await lerCorpo(r);
      if (!vigente()) return;
      if (!r.ok) {
        const codigo = (corpo as { code?: string } | null)?.code;
        if (pedeRecarregarEstado(codigo)) void recarregarEstado();
        return setContas({ carga: "erro", texto: textoDoErro(corpo) });
      }
      const dados = corpo as RespostaDasContas | null;
      if (!dados || !Array.isArray(dados.contas)) return setContas({ carga: "erro", texto: SEM_REDE });
      setContas({ carga: "ok", contas: dados.contas, truncado: dados.truncado === true });
    } catch {
      if (vigente()) setContas({ carga: "erro", texto: SEM_REDE });
    }
  }, [recarregarEstado]);

  // Ao entrar na escolha, busca as contas uma vez.
  const buscou = useRef(false);
  useEffect(() => {
    if (!escolhendo) {
      buscou.current = false;
      return;
    }
    if (buscou.current) return;
    buscou.current = true;
    void buscarContas();
  }, [escolhendo, buscarContas]);

  const gravarConta = useCallback(
    async (c: ContaDoGoogleAds) => {
      setOcupado("conta");
      setMensagem(null);
      setFalhouConta(false);
      try {
        const pedido: PedidoDeConta = { conta: c.id, viaGerente: c.viaGerente };
        const r = await authenticatedFetch(`${ROTA}/conta`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pedido),
        });
        if (!r.ok) {
          const erro = await lerCorpo(r);
          setFalhouConta(true);
          if (pedeRecarregarEstado((erro as { code?: string } | null)?.code)) void recarregarEstado();
          return falhou(textoDoErro(erro));
        }
        setTrocando(false);
        setContas({ carga: "parado" });
        await recarregarEstado();
      } catch {
        setFalhouConta(true);
        falhou(SEM_REDE);
      } finally {
        setOcupado(null);
      }
    },
    [recarregarEstado],
  );

  // Uma conta só, sem lista em outra: grava sozinho.
  const sozinha = !trocando && contas.carga === "ok" && gravaSemPerguntar(contas.contas, contasComListas) ? contas.contas[0] : null;
  const gravouSozinho = useRef(false);
  useEffect(() => {
    if (!escolhendo) {
      gravouSozinho.current = false;
      return;
    }
    if (sozinha && !gravouSozinho.current) {
      gravouSozinho.current = true;
      void gravarConta(sozinha);
    }
  }, [escolhendo, sozinha, gravarConta]);

  async function conectar() {
    setOcupado("conectar");
    setMensagem(null);
    try {
      const r = await authenticatedFetch(`${ROTA}/conectar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat: chatId }),
      });
      const corpo = await lerCorpo(r);
      const url = (corpo as { url?: unknown } | null)?.url;
      if (r.ok && typeof url === "string" && url) {
        // Fica ocupado até a página sair para o Google: um segundo clique abriria outro pedido.
        window.location.assign(url);
        return;
      }
      falhou(textoDoErro(corpo));
    } catch {
      falhou(SEM_REDE);
    }
    setOcupado(null);
  }

  // O "voltar" do navegador pode restaurar a página com o botão ainda girando.
  useEffect(() => {
    const aoVoltar = (e: PageTransitionEvent) => {
      if (e.persisted) setOcupado(null);
    };
    window.addEventListener("pageshow", aoVoltar);
    return () => window.removeEventListener("pageshow", aoVoltar);
  }, []);

  async function ligar() {
    setOcupado("ativar");
    setMensagem(null);
    try {
      const r = await authenticatedFetch(`/api/chat-do-site/${encodeURIComponent(chatId)}/google-ads/ativar`, { method: "POST", cache: "no-store" });
      const corpo = await lerCorpo(r);
      const codigo = (corpo as { code?: string } | null)?.code;
      if (r.status === 409 && codigo === "rev") return falhou(T.rev);
      if (pedeRecarregarEstado(codigo)) void recarregarEstado();
      const dados = corpo as RespostaDeAtivar | null;
      if (!r.ok || !dados?.googleAds || !Number.isInteger(dados.rev)) return falhou(textoDoErro(corpo));
      // O servidor já gravou: o salvo e a edição recebem o mesmo valor, então nada fica por salvar.
      const novo = { conta: dados.googleAds.conta, conversao: dados.googleAds.conversao };
      editor.atualizarSalvo((c) => ({ ...c, rev: dados.rev, ajustes: { ...c.ajustes, googleAds: novo } }));
      editor.mudar((e) => ({ ...e, ajustes: { ...e.ajustes, googleAds: novo } }));
    } catch {
      falhou(SEM_REDE);
    } finally {
      setOcupado(null);
    }
  }

  // Desligar edita e salva: o `salvar` do editor lê a edição de quando foi criado, então espera a renderização.
  useEffect(() => {
    if (!aSalvar) return;
    if (editor.edicao?.ajustes.googleAds.conta !== null || editor.edicao?.ajustes.googleAds.conversao !== null) return;
    setASalvar(false);
    const antes = antesDeDesligar.current;
    antesDeDesligar.current = null;
    void editor
      .salvar()
      .then((ok) => {
        if (ok || !antes) return;
        // Não gravou: a tela volta a mostrar o que o servidor ainda tem.
        editor.mudar((e) => ({ ...e, ajustes: { ...e.ajustes, googleAds: antes } }));
        falhou("Não deu para desligar agora. Tente de novo.");
      })
      .finally(() => setOcupado(null));
  }, [aSalvar, editor]);

  function desligar() {
    setOcupado("desligar");
    setMensagem(null);
    antesDeDesligar.current = doChat;
    editor.mudar((e) => ({ ...e, ajustes: { ...e.ajustes, googleAds: { conta: null, conversao: null } } }));
    setASalvar(true);
  }

  async function desconectar() {
    const texto = perguntaAoDesconectar({ leGasto: conexao?.leGasto === true, contasComListas });
    const ok = await pedirConfirmacao({ titulo: "Desconectar o Google Ads", texto, rotulo: T.desconectar, destrutivo: true });
    if (!ok) return;
    const estavaLigado = situacao === "ligado" && !editor.sujo;
    setOcupado("desconectar");
    setMensagem(null);
    let salvando = false;
    try {
      const r = await authenticatedFetch(ROTA, { method: "DELETE" });
      if (!r.ok) return falhou(textoDoErro(await lerCorpo(r)));
      setTrocando(false);
      setContas({ carga: "parado" });
      await recarregarEstado();
      // Só limpa o chat se a pessoa não começou outra edição enquanto isso: o salvar levaria tudo junto.
      if (estavaLigado && !sujoAgora.current) {
        antesDeDesligar.current = null;
        editor.mudar((e) => ({ ...e, ajustes: { ...e.ajustes, googleAds: { conta: null, conversao: null } } }));
        setASalvar(true);
        salvando = true;
      }
    } catch {
      falhou(SEM_REDE);
    } finally {
      if (!salvando) setOcupado(null);
    }
  }

  if (situacao === "oculto" && !mensagem) return <>{folhaDeConfirmacao}</>;

  const parado = ocupado !== null;
  const sujo = editor.sujo;
  const rotuloDaContaLigada = conexao?.conta ? rotuloDaConta(conexao.conta) : "";

  // O Google pede que o uso dos dados esteja escrito junto do botão que pede a permissão, e à vista de quem já conectou.
  const oQueFaz = (
    <p className={AJUDA}>
      {T.oQueFaz}{" "}
      <a href="/privacidade" target="_blank" rel="noreferrer" className="font-medium text-cobalt-700 underline">
        {T.comoTratamos}
      </a>
    </p>
  );

  function botaoConectar(rotulo: string) {
    return (
      <div className="grid gap-1.5">
        {podeConectar ? (
          <>
            {oQueFaz}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={parado || sujo} onClick={() => void conectar()} className={PRIMARIO}>
                {ocupado === "conectar" ? "Abrindo o Google…" : rotulo}
              </button>
            </div>
            <p className={AJUDA}>{T.deixeMarcadas}</p>
            {sujo && <p className={AJUDA}>{T.salveAntesDeConectar}</p>}
          </>
        ) : (
          <p className={AJUDA}>{T.pecaAoDono}</p>
        )}
      </div>
    );
  }

  function corpoDaEscolha() {
    const sobreAsListas = avisoDasListas(contasComListas);
    return (
      <div className="grid gap-3">
        <p className={AJUDA}>{conectadoComo(conexao?.email ?? null)}</p>
        {(contas.carga === "carregando" || contas.carga === "parado") && <p className={AJUDA}>{T.buscando}</p>}
        {contas.carga === "erro" && (
          <div className="grid gap-2">
            <p className={AVISO}>{contas.texto}</p>
            <div>
              <button type="button" disabled={parado} onClick={() => void buscarContas()} className={SECUNDARIO}>
                {T.tentarDeNovo}
              </button>
            </div>
          </div>
        )}
        {contas.carga === "ok" && contas.contas.length === 0 && (
          <div className="grid gap-2">
            <p className={AJUDA}>{T.semContas}</p>
            {botaoConectar(T.conectarOutro)}
          </div>
        )}
        {contas.carga === "ok" && contas.contas.length === 1 && trocando && <p className={AJUDA}>{T.soUmaConta}</p>}
        {sozinha && !falhouConta && <p className={AJUDA}>{T.buscando}</p>}
        {sozinha && falhouConta && (
          <div>
            <button type="button" disabled={parado} onClick={() => void gravarConta(sozinha)} className={SECUNDARIO}>
              {T.tentarDeNovo}
            </button>
          </div>
        )}
        {contas.carga === "ok" && (contas.contas.length > 1 || (contas.contas.length === 1 && !trocando && !sozinha)) && (
          <div className="grid gap-2">
            <label htmlFor="google-ads-conta" className={ROTULO}>
              {T.qualConta}
            </label>
            <select
              id="google-ads-conta"
              value={escolhida}
              disabled={parado}
              onChange={(e) => setEscolhida(Number(e.target.value))}
              className={cn(CAMPO, "max-w-sm")}
            >
              {contas.contas.map((c, i) => (
                <option key={`${c.id}-${c.viaGerente ?? ""}`} value={i}>
                  {rotuloDaConta(c)}
                </option>
              ))}
            </select>
            {contas.truncado && <p className={AJUDA}>{T.truncado}</p>}
            {sobreAsListas && <p className={AJUDA}>{sobreAsListas}</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" disabled={parado} onClick={() => void gravarConta(contas.contas[escolhida])} className={PRIMARIO}>
                {ocupado === "conta" ? "Gravando…" : T.usarConta}
              </button>
            </div>
          </div>
        )}
        {trocando && (
          <div className="grid gap-2">
            <p className={AJUDA}>{T.depoisDeTrocar}</p>
            <div>
              <button type="button" disabled={ocupado === "conta"} onClick={() => setTrocando(false)} className={SECUNDARIO}>
                {T.cancelar}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  function corpo() {
    if (escolhendo) return corpoDaEscolha();
    switch (situacao) {
      case "carregando":
        return <p className={AJUDA}>{T.carregando}</p>;
      case "so_manual":
        return manual;
      case "conectar":
        return (
          <div className="grid gap-3">
            {podeConectar && <p className={AJUDA}>{T.conectarIntro}</p>}
            {botaoConectar(T.conectar)}
            {contaDeServico !== null && (
              // Aberto pelo que está salvo, não pela edição: texto inválido vira `null` e fecharia o bloco ao digitar.
              <details open={salvo !== null && manualPreenchido(salvo.ajustes.googleAds)} className="group">
                <summary className={cn(SECUNDARIO, "w-fit cursor-pointer list-none")}>
                  <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden="true" />
                  {T.aMao}
                </summary>
                <div className="mt-3 grid gap-3">{manual}</div>
              </details>
            )}
          </div>
        );
      case "reconectar":
        return (
          <div className="grid gap-3">
            <p className={AVISO}>{T.reautorizar}</p>
            {botaoConectar(T.conectarDeNovo)}
          </div>
        );
      case "aguardando_conta":
        return (
          <div className="grid gap-3">
            <p className={AJUDA}>{aguardandoConta(conexao?.email ?? null)}</p>
            {podeConectar && botaoConectar(T.conectarMeuGoogle)}
          </div>
        );
      case "ligar":
        return (
          <div className="grid gap-3">
            <p className={ROTULO}>{contaDeAnuncios(rotuloDaContaLigada)}</p>
            <p className={AJUDA}>{T.faltaLigar}</p>
            {doChat.conta !== null && doChat.conta !== conexao?.conta?.id && <p className={AJUDA}>{outraContaNoChat(doChat.conta)}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={parado || sujo} onClick={() => void ligar()} className={PRIMARIO}>
                {ocupado === "ativar" ? "Ligando…" : T.ligar}
              </button>
              {sujo && <span className={AJUDA}>{T.salveAntesDeLigar}</span>}
            </div>
          </div>
        );
      case "ligado":
        return (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="pn-chip text-13 text-success-700">{T.ligado}</span>
              <span className={AJUDA}>{T.ligadoAviso}</span>
            </div>
            <p className={ROTULO}>
              {contaDeAnuncios(rotuloDaContaLigada)} Conversão nº {doChat.conversao}.
            </p>
            <p className={AJUDA}>{T.secundaria}</p>
            <p className={AJUDA}>{T.seisHoras}</p>
            {oQueFaz}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={parado || testando} onClick={onTestar} className={SECUNDARIO}>
                {testando ? "Testando…" : T.testar}
              </button>
              <button type="button" disabled={parado || sujo} onClick={desligar} className={SECUNDARIO}>
                {ocupado === "desligar" ? "Desligando…" : T.desligar}
              </button>
              {sujo && <span className={AJUDA}>{T.salveAntesDeDesligar}</span>}
            </div>
            {resultadoDoTeste && (
              <p role="status" className="text-13 font-medium text-volt-950">
                {resultadoDoTeste}
              </p>
            )}
          </div>
        );
      default:
        return null;
    }
  }

  const dizConectadoNoRodape = situacao === "ligar" || situacao === "ligado" || situacao === "reconectar";
  const podeTrocar = (situacao === "ligar" || situacao === "ligado") && Boolean(conexao?.conectadaPorMim) && podeConectar && !escolhendo;
  const podeDesconectar = conexao !== null && podeConectar;

  return (
    <div className="grid gap-3 border-t border-line-200 pt-4">
      <h3 className={TITULO}>{T.titulo}</h3>
      <p className={AJUDA}>{T.intro}</p>
      {mensagem && (
        <p role="status" className={mensagem.erro ? AVISO : "text-13 font-medium text-volt-950"}>
          {mensagem.texto}
        </p>
      )}
      {corpo()}
      {conexao && (
        <div className="flex flex-wrap items-center gap-3">
          {dizConectadoNoRodape && <span className={AJUDA}>{conectadoComo(conexao.email)}</span>}
          {podeTrocar && (
            <button type="button" disabled={parado} onClick={() => setTrocando(true)} className={SECUNDARIO}>
              {T.trocarConta}
            </button>
          )}
          {podeDesconectar && (
            <button type="button" disabled={parado} onClick={() => void desconectar()} className={SECUNDARIO}>
              {ocupado === "desconectar" ? "Desconectando…" : T.desconectar}
            </button>
          )}
        </div>
      )}
      {folhaDeConfirmacao}
    </div>
  );
}
