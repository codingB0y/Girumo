// apps/web/src/components/painel/chat/aba-instalar.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Copy, ExternalLink, Mail, MessageCircle, Trash2 } from "lucide-react";

import { Interruptor } from "@/components/painel/instagram/interruptor";
import { useToast } from "@/components/toast";
import {
  avisoDeLeadEmDobro,
  avisoDoGoogleAds,
  contaDoGoogleNaTela,
  lerContaDoGoogle,
  lerConversaDoGoogle,
  avisoDoDestino,
  avisoDoPixelDoServidor,
  CODIGO_DO_BOTAO,
  CODIGO_DO_ENCAIXE,
  lerSiteNovo,
  linhaDeInstalacao,
  linksParaMandar,
  numeroDaVendedora,
  numeroNaTela,
  sitesComConversa,
  sitesPorSalvar,
  situacaoDoSite,
  situacaoDoTeste,
  TEXTO_DA_INSTALACAO,
  textoParaQuemCuidaDoSite,
  type RespostaDaInstalacao,
} from "@/lib/chat/instalar";
import { normalizarDominio } from "@/lib/chat/dominios";
import { MAX_DOMINIOS } from "@/lib/chat/painel";
import { pendenciasDaPublicacao } from "@/lib/chat/publicar";
import { LIMITES_DA_APARENCIA } from "@/lib/chat/schema";
import type { Ajustes, Destino } from "@/lib/chat/tipos";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import type { PropsDaAba } from "./abas";
import { abrirConversaDeTeste } from "./conversa-de-teste";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const CAMPO =
  "min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 py-2.5 text-[16px] leading-snug text-volt-950 aria-invalid:border-danger-700 focus-visible:outline-2 focus-visible:outline-cobalt-500";
const ROTULO = "text-15 font-semibold text-volt-950";
const AJUDA = "text-13 text-slate-600";
const AVISO = "text-13 font-medium text-danger-700";
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const PRIMARIO = `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg bg-cobalt-500 px-5 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const CARTAO = "pn-card grid gap-4 rounded-xl p-4 lg:p-5";
const TITULO = "font-brand text-15 font-bold text-volt-950";
const CODIGO = "overflow-x-auto whitespace-pre rounded-lg bg-canvas-100 p-3 font-data text-13 text-volt-950";
const OPCAO = "flex min-h-11 items-start gap-3 rounded-xl border border-line-200 p-3 has-[:checked]:border-2 has-[:checked]:border-volt-950";
const MARCA = "mt-0.5 h-5 w-5 flex-none accent-cobalt-500";

type Carga = "carregando" | "ok" | "erro";

/** Sites com a última conversa, campanhas com pixel e links de campanha (`GET …/instalacao`). */
function useInstalacao(id: string): { dados: RespostaDaInstalacao | null; carga: Carga; lidoEm: Date } {
  const [dados, setDados] = useState<RespostaDaInstalacao | null>(null);
  const [carga, setCarga] = useState<Carga>("carregando");
  const [lidoEm, setLidoEm] = useState(() => new Date());
  useEffect(() => {
    let cancelado = false;
    void (async () => {
      try {
        const r = await authenticatedFetch(`/api/chat-do-site/${encodeURIComponent(id)}/instalacao`, { cache: "no-store" });
        const corpo = (await r.json().catch(() => null)) as RespostaDaInstalacao | null;
        if (cancelado) return;
        if (!r.ok || !corpo || !Array.isArray(corpo.sites)) return setCarga("erro");
        setDados(corpo);
        setLidoEm(new Date());
        setCarga("ok");
      } catch {
        if (!cancelado) setCarga("erro");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [id]);
  return { dados, carga, lidoEm };
}

function Passo({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  const id = `chat-instalar-${n}`;
  return (
    <section aria-labelledby={id} className={CARTAO}>
      <h2 id={id} className={cn(TITULO, "flex items-center gap-2")}>
        <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-volt-950 text-13 text-paper-0">
          {n}
        </span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** Aba Instalar (PR 9): a linha, os sites, como abre, o destino, o pixel e o teste. */
export function AbaInstalar({ editor }: PropsDaAba) {
  const toast = useToast();
  const id = editor.salvo?.id ?? "";
  const { dados, carga, lidoEm } = useInstalacao(id);
  const [siteNovo, setSiteNovo] = useState("");
  const [erroDoSite, setErroDoSite] = useState<string | null>(null);
  const destinoSalvo = editor.edicao?.ajustes.destino;
  const [numero, setNumero] = useState(() => (destinoSalvo?.tipo === "whatsapp" ? numeroNaTela(destinoSalvo.numero) : ""));
  const [erroDoNumero, setErroDoNumero] = useState<string | null>(null);
  const [privacidade, setPrivacidade] = useState(() => editor.edicao?.ajustes.privacidadeUrl ?? "");
  const [erroDaPrivacidade, setErroDaPrivacidade] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [contaGoogle, setContaGoogle] = useState(() => contaDoGoogleNaTela(editor.edicao?.ajustes.googleAds.conta ?? null));
  const [erroDaContaGoogle, setErroDaContaGoogle] = useState<string | null>(null);
  const [conversaGoogle, setConversaGoogle] = useState(() => editor.edicao?.ajustes.googleAds.conversao ?? "");
  const [erroDaConversaGoogle, setErroDaConversaGoogle] = useState<string | null>(null);
  const [testandoGoogle, setTestandoGoogle] = useState(false);
  const [resultadoGoogle, setResultadoGoogle] = useState<string | null>(null);

  // "Descartar" volta a edição ao salvo sem remontar a aba: os campos de texto acompanham a edição.
  // Texto inválido vale "" na edição, então ele não é sobrescrito enquanto a pessoa digita.
  const numeroNaEdicao = destinoSalvo?.tipo === "whatsapp" ? destinoSalvo.numero : null;
  const privacidadeNaEdicao = editor.edicao?.ajustes.privacidadeUrl ?? "";
  useEffect(() => {
    if (numeroNaEdicao === null) return;
    const lido = numeroDaVendedora(numero);
    if ((lido.ok ? lido.numero : "") !== numeroNaEdicao) {
      setNumero(numeroNaTela(numeroNaEdicao));
      setErroDoNumero(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numeroNaEdicao]);
  const contaGoogleNaEdicao = editor.edicao?.ajustes.googleAds.conta ?? null;
  const conversaGoogleNaEdicao = editor.edicao?.ajustes.googleAds.conversao ?? null;
  useEffect(() => {
    const lida = lerContaDoGoogle(contaGoogle);
    if ((lida === "invalida" ? null : lida) !== contaGoogleNaEdicao) {
      setContaGoogle(contaDoGoogleNaTela(contaGoogleNaEdicao));
      setErroDaContaGoogle(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contaGoogleNaEdicao]);
  useEffect(() => {
    const lida = lerConversaDoGoogle(conversaGoogle);
    if ((lida === "invalida" ? null : lida) !== conversaGoogleNaEdicao) {
      setConversaGoogle(conversaGoogleNaEdicao ?? "");
      setErroDaConversaGoogle(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversaGoogleNaEdicao]);
  useEffect(() => {
    const limpo = privacidade.trim();
    if ((/^https:\/\/\S+$/.test(limpo) ? limpo : "") !== privacidadeNaEdicao) {
      setPrivacidade(privacidadeNaEdicao);
      setErroDaPrivacidade(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [privacidadeNaEdicao]);

  const { edicao, salvo } = editor;
  if (!edicao || !salvo) return <></>;
  const ajustes = edicao.ajustes;
  const destino = ajustes.destino;
  const links = dados?.links ?? [];
  const campanhas = dados?.campanhasComPixel ?? [];
  // `aplicarSalvo` guarda os domínios como foram digitados: a tela mostra e compara o normalizado.
  const dominiosNaTela = edicao.dominios.map((d) => normalizarDominio(d) ?? d);
  const sites = sitesComConversa(dominiosNaTela, dados?.sites ?? []);
  const { novos, removidos } = sitesPorSalvar(salvo.dominios, edicao.dominios);
  const pendencias = pendenciasDaPublicacao(edicao);
  const pendenciaDoDestino = pendencias.find((p) => p.codigo === "destino-whatsapp" || p.codigo === "destino-grupo");
  const pendenciaDeSite = pendencias.find((p) => p.codigo === "sem-site");
  const linha = linhaDeInstalacao(salvo.publicId);
  const mandar = linksParaMandar(textoParaQuemCuidaDoSite(linha, dominiosNaTela));
  const teste = situacaoDoTeste(sites, lidoEm);
  const campo = editor.erro?.campo ?? null;
  const erroDe = (caminho: string) => (campo === caminho ? editor.erro?.mensagem : undefined);
  const seletorDoPixel = ajustes.pixel.servidor && campanhas.length > 0;
  const contaDeServico = dados?.googleAds?.contaDeServico ?? null;
  const googleAdsVisivel = contaDeServico !== null;
  // Erro que não tem campo visível na aba: aparece no topo (a casca já trouxe a pessoa para cá).
  const erroSolto =
    campo &&
    ((campo.startsWith("ajustes") &&
      campo !== "ajustes.destino.trackedLinkId" &&
      !(googleAdsVisivel && (campo === "ajustes.googleAds.conta" || campo === "ajustes.googleAds.conversao"))) ||
      campo === "dominios" ||
      (campo === "campaignId" && !seletorDoPixel))
      ? editor.erro?.mensagem
      : null;

  function mudarAjustes(f: (a: Ajustes) => Ajustes) {
    if (editor.erro?.campo) editor.limparErro();
    editor.mudar((e) => ({ ...e, ajustes: f(e.ajustes) }));
  }
  function mudarDestino(d: Destino) {
    mudarAjustes((a) => ({ ...a, destino: d }));
  }
  function mudarDominios(f: (atuais: string[]) => string[]) {
    if (editor.erro?.campo) editor.limparErro();
    editor.mudar((e) => ({ ...e, dominios: f(e.dominios) }));
  }

  function adicionarSite() {
    const lido = lerSiteNovo(siteNovo, edicao!.dominios.map((d) => normalizarDominio(d) ?? d));
    if (!lido.ok) return setErroDoSite(lido.erro);
    mudarDominios((atuais) => [...atuais, lido.dominio]);
    setSiteNovo("");
    setErroDoSite(null);
  }

  function escolherWhatsapp() {
    const lido = numeroDaVendedora(numero);
    mudarDestino({ tipo: "whatsapp", numero: lido.ok ? lido.numero : "" });
  }

  function mudarNumero(texto: string) {
    setNumero(texto);
    const lido = numeroDaVendedora(texto);
    setErroDoNumero(lido.ok ? null : lido.erro);
    mudarDestino({ tipo: "whatsapp", numero: lido.ok ? lido.numero : "" });
  }

  function mudarPrivacidade(texto: string) {
    setPrivacidade(texto);
    const limpo = texto.trim();
    if (limpo !== "" && !/^https:\/\/\S+$/.test(limpo)) {
      setErroDaPrivacidade("Use o endereço completo, começando com https://.");
      mudarAjustes((a) => ({ ...a, privacidadeUrl: null }));
      return;
    }
    setErroDaPrivacidade(null);
    mudarAjustes((a) => ({ ...a, privacidadeUrl: limpo === "" ? null : limpo }));
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(linha);
      toast("Linha copiada.");
    } catch {
      toast("Não deu pra copiar. Selecione a linha e copie à mão.", "error");
    }
  }

  function mudarContaGoogle(texto: string) {
    setContaGoogle(texto);
    setResultadoGoogle(null);
    const lida = lerContaDoGoogle(texto);
    setErroDaContaGoogle(lida === "invalida" ? "Use os 10 números da conta, como 123-456-7890." : null);
    mudarAjustes((a) => ({ ...a, googleAds: { ...a.googleAds, conta: lida === "invalida" ? null : lida } }));
  }

  function mudarConversaGoogle(texto: string) {
    setConversaGoogle(texto);
    setResultadoGoogle(null);
    const lida = lerConversaDoGoogle(texto);
    setErroDaConversaGoogle(lida === "invalida" ? "Use só números, o que vem depois de ctId= no endereço." : null);
    mudarAjustes((a) => ({ ...a, googleAds: { ...a.googleAds, conversao: lida === "invalida" ? null : lida } }));
  }

  async function copiarEmail() {
    try {
      await navigator.clipboard.writeText(contaDeServico ?? "");
      toast("E-mail copiado.");
    } catch {
      toast("Não deu pra copiar. Selecione o e-mail e copie à mão.", "error");
    }
  }

  async function testarGoogle() {
    setTestandoGoogle(true);
    setResultadoGoogle(null);
    try {
      const r = await authenticatedFetch(`/api/chat-do-site/${encodeURIComponent(salvo!.id)}/google-ads/teste`, { method: "POST", cache: "no-store" });
      const corpo = (await r.json().catch(() => null)) as { texto?: unknown; error?: unknown } | null;
      const texto = r.ok ? corpo?.texto : corpo?.error;
      setResultadoGoogle(typeof texto === "string" && texto ? texto : "Não deu pra testar agora. Tente de novo em alguns minutos.");
    } catch {
      setResultadoGoogle("Não deu pra testar agora. Tente de novo em alguns minutos.");
    } finally {
      setTestandoGoogle(false);
    }
  }

  async function testar() {
    setAbrindo(true);
    let abriu = false;
    try {
      abriu = await abrirConversaDeTeste(salvo!.id, () => editor.salvar());
    } catch {
      abriu = false;
    } finally {
      setAbrindo(false);
    }
    if (!abriu) toast("Não deu pra abrir a conversa de teste.", "error");
  }

  const avisoDestino = dados && destino.tipo === "grupo" && links.length === 0 ? avisoDoDestino(ajustes, links) : null;
  const avisoDobro = avisoDeLeadEmDobro(ajustes, links);
  const avisoGoogle = avisoDoGoogleAds(ajustes);
  const googleSalvo = salvo.ajustes.googleAds;
  const googleCompleto = ajustes.googleAds.conta !== null && ajustes.googleAds.conversao !== null;
  const googlePorSalvar = googleSalvo.conta !== ajustes.googleAds.conta || googleSalvo.conversao !== ajustes.googleAds.conversao;
  const avisoPixel = dados ? avisoDoPixelDoServidor(ajustes, edicao.campaignId, campanhas) : null;

  return (
    <div className="mt-4 grid max-w-3xl gap-4">
      {erroSolto && (
        <p role="alert" className="rounded-lg border border-danger-700 bg-paper-0 p-3 text-15 text-danger-700">
          {erroSolto}
        </p>
      )}
      {carga === "erro" && (
        <p role="status" className={AVISO}>
          Não deu pra ler a situação dos sites e as campanhas. Recarregue a página.
        </p>
      )}

      <Passo n={1} titulo="Cole esta linha no site">
        <p className={AJUDA}>
          Antes de <code className="font-data">{"</body>"}</code>, em todas as páginas onde o chat pode aparecer. Serve em qualquer site
          que aceite um script: loja pronta, WordPress ou site próprio.
        </p>
        <pre className={CODIGO}>
          <code>{linha}</code>
        </pre>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copiar()} className={PRIMARIO}>
            <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
            Copiar a linha
          </button>
          <details className="relative">
            <summary className={cn(SECUNDARIO, "cursor-pointer list-none")}>Mandar para quem cuida do site</summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={mandar.whatsapp} target="_blank" rel="noopener noreferrer" className={SECUNDARIO}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                Pelo WhatsApp
              </a>
              <a href={mandar.email} className={SECUNDARIO}>
                <Mail className="h-4 w-4" aria-hidden="true" />
                Por e-mail
              </a>
            </div>
          </details>
        </div>
      </Passo>

      <Passo n={2} titulo="Sites autorizados">
        <p className={AJUDA}>O chat só abre nos endereços desta lista. Colado em outro site, ele não aparece.</p>
        <ul className="grid gap-2">
          {sites.map((s, i) => (
            <li key={s.dominio} className="grid gap-1 rounded-xl border border-line-200 p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1 truncate font-data text-15 text-volt-950">{s.dominio}</span>
                {novos.includes(s.dominio) ? (
                  <span className="pn-chip bg-aviso-fundo text-13 text-warning-700">{TEXTO_DA_INSTALACAO.siteFaltaSalvar}</span>
                ) : (
                  <span className={cn("pn-chip text-13", s.ultimaConversa ? "text-volt-950" : "text-slate-600")}>
                    {carga === "carregando" ? "…" : situacaoDoSite(s.ultimaConversa, lidoEm)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => mudarDominios((atuais) => atuais.filter((_, j) => j !== i))}
                  className={SECUNDARIO}
                  aria-label={`Remover ${s.dominio}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Remover
                </button>
              </div>
              {erroDe(`dominios.${i}`) && <p className={AVISO}>{erroDe(`dominios.${i}`)}</p>}
            </li>
          ))}
        </ul>
        {(novos.length > 0 || removidos.length > 0) && (
          <div role="status" className="pn-aviso flex flex-wrap items-center gap-3 rounded-xl p-3">
            <div className="grid min-w-0 flex-1 gap-0.5 text-13 font-medium">
              {novos.length > 0 && <p>{TEXTO_DA_INSTALACAO.siteNovoPorSalvar}</p>}
              {removidos.length > 0 && <p>{TEXTO_DA_INSTALACAO.siteRemovidoPorSalvar}</p>}
            </div>
            <button type="button" disabled={editor.salvando} onClick={() => void editor.salvar()} className={PRIMARIO}>
              {editor.salvando ? "Salvando…" : "Salvar"}
            </button>
          </div>
        )}
        <form
          className="grid gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            adicionarSite();
          }}
        >
          <label htmlFor="chat-site-novo" className={ROTULO}>
            Adicionar site
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="chat-site-novo"
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="loja-exemplo.com.br"
              value={siteNovo}
              aria-invalid={erroDoSite ? true : undefined}
              aria-describedby={erroDoSite ? "chat-site-novo-erro" : undefined}
              onChange={(e) => {
                setSiteNovo(e.target.value);
                setErroDoSite(null);
              }}
              className={cn(CAMPO, "min-w-0 flex-1 font-data")}
            />
            <button type="submit" disabled={edicao.dominios.length >= MAX_DOMINIOS} className={SECUNDARIO}>
              Adicionar site
            </button>
          </div>
          {erroDoSite && (
            <p id="chat-site-novo-erro" className={AVISO}>
              {erroDoSite}
            </p>
          )}
          {pendenciaDeSite && <p className={AVISO}>{pendenciaDeSite.texto}</p>}
          <p className={AJUDA}>
            {edicao.dominios.length} de {MAX_DOMINIOS} sites. Tirar um site da lista pode levar alguns minutos para valer.
          </p>
        </form>
      </Passo>

      <Passo n={3} titulo="Como o chat abre">
        <p className={AJUDA}>Os três levam à mesma conversa.</p>
        <div className="flex items-start gap-3 rounded-xl border border-line-200 p-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className={ROTULO}>Balão flutuante</span>
            <span className={AJUDA}>Aparece no canto de todas as páginas. Não precisa de mais nada.</span>
            <span className={AJUDA}>
              Para esconder o balão numa página só, acrescente <code className="font-data">data-girumo-chat-balao=&quot;nao&quot;</code> na linha
              dessa página.
            </span>
          </div>
          <Interruptor
            ligado={edicao.aparencia.balao.ligado}
            rotulo="Balão flutuante"
            aoMudar={(ligado) => {
              if (editor.erro?.campo) editor.limparErro();
              editor.mudar((e) => ({ ...e, aparencia: { ...e.aparencia, balao: { ...e.aparencia.balao, ligado } } }));
            }}
          />
        </div>
        <div className="grid gap-2 rounded-xl border border-line-200 p-3">
          <span className={ROTULO}>Dentro da página</span>
          <span className={AJUDA}>O chat ocupa um bloco seu. Coloque o bloco abaixo onde ele deve ficar (a altura muda com data-altura, de 320 a 2000).</span>
          <pre className={CODIGO}>
            <code>{CODIGO_DO_ENCAIXE}</code>
          </pre>
        </div>
        <div className="grid gap-2 rounded-xl border border-line-200 p-3">
          <span className={ROTULO}>Num botão seu</span>
          <span className={AJUDA}>
            Qualquer botão ou link com data-girumo-chat-abrir abre a conversa. Com data-girumo-chat-contexto, o texto vai junto no resumo
            como “Interesse”. Por código: window.GirumoChat.abrir().
          </span>
          <pre className={CODIGO}>
            <code>{CODIGO_DO_BOTAO}</code>
          </pre>
        </div>
      </Passo>

      <Passo n={4} titulo="Para onde vai quem passa">
        <fieldset className="grid gap-2">
          <legend className="sr-only">Para onde vai quem passa</legend>
          <label className={OPCAO}>
            <input type="radio" name="chat-destino" checked={destino.tipo === "whatsapp"} onChange={escolherWhatsapp} className={MARCA} />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className={ROTULO}>WhatsApp da vendedora, com o resumo já escrito</span>
              <span className={AJUDA}>
                O visitante vê o texto, toca em enviar e a vendedora recebe as respostas e o código da etiqueta.
              </span>
              {destino.tipo === "whatsapp" && (
                <span className="mt-1 grid max-w-xs gap-1.5">
                  <span className={ROTULO}>Número que recebe</span>
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    placeholder="(11) 90000-0000"
                    value={numero}
                    aria-label="Número que recebe"
                    aria-invalid={erroDoNumero ? true : undefined}
                    onChange={(e) => mudarNumero(e.target.value)}
                    className={cn(CAMPO, "font-data")}
                  />
                  {erroDoNumero && <span className={AVISO}>{erroDoNumero}</span>}
                </span>
              )}
            </span>
          </label>
          <label className={OPCAO}>
            <input
              type="radio"
              name="chat-destino"
              checked={destino.tipo === "grupo"}
              onChange={() => mudarDestino({ tipo: "grupo", trackedLinkId: "" })}
              className={MARCA}
            />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className={ROTULO}>Grupo de uma campanha</span>
              <span className={AJUDA}>Usa o link rastreado da campanha. A entrada no grupo entra no mesmo relatório.</span>
              {destino.tipo === "grupo" && links.length > 0 && (
                <select
                  aria-label="Campanha do grupo"
                  value={destino.trackedLinkId}
                  onChange={(e) => mudarDestino({ tipo: "grupo", trackedLinkId: e.target.value })}
                  className={cn(CAMPO, "mt-1 max-w-sm")}
                >
                  <option value="">Escolha a campanha</option>
                  {links.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nome}
                    </option>
                  ))}
                </select>
              )}
              {erroDe("ajustes.destino.trackedLinkId") && <span className={AVISO}>{erroDe("ajustes.destino.trackedLinkId")}</span>}
            </span>
          </label>
          <label className={OPCAO}>
            <input
              type="radio"
              name="chat-destino"
              checked={destino.tipo === "mensagem"}
              onChange={() => mudarDestino({ tipo: "mensagem" })}
              className={MARCA}
            />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className={ROTULO}>Só agradecer</span>
              <span className={AJUDA}>A loja chama depois, pela tela Conversas.</span>
            </span>
          </label>
        </fieldset>
        {pendenciaDoDestino && <p className={AVISO}>{pendenciaDoDestino.texto}</p>}
        {avisoDestino && <p className={AVISO}>{avisoDestino}</p>}
        <label className="grid gap-1.5">
          <span className={ROTULO}>Política de privacidade da loja (opcional)</span>
          <input
            type="url"
            inputMode="url"
            placeholder="https://loja-exemplo.com.br/privacidade"
            value={privacidade}
            maxLength={LIMITES_DA_APARENCIA.url}
            aria-invalid={erroDaPrivacidade ? true : undefined}
            onChange={(e) => mudarPrivacidade(e.target.value)}
            className={cn(CAMPO, "font-data")}
          />
          <span className={erroDaPrivacidade ? AVISO : AJUDA}>
            {erroDaPrivacidade ?? "O link aparece no aviso antes de o chat pedir o número."}
          </span>
        </label>
      </Passo>

      <Passo n={5} titulo="Anúncios e pixel">
        <div className="flex items-start gap-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className={ROTULO}>Guardar de qual anúncio a pessoa veio</span>
            <span className={AJUDA}>
              Campanha, conjunto e anúncio (UTMs) e o clique do Meta ficam no navegador por 90 dias, no endereço do próprio site. Sempre
              ligado.
            </span>
          </div>
          <Interruptor ligado rotulo="Guardar de qual anúncio a pessoa veio" desabilitado aoMudar={() => undefined} />
        </div>
        <div className="flex items-start gap-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className={ROTULO}>Avisar o pixel que já está no site</span>
            <span className={AJUDA}>Dispara o evento Lead só quando a conversa termina qualificada.</span>
          </div>
          <Interruptor
            ligado={ajustes.pixel.navegador}
            rotulo="Avisar o pixel que já está no site"
            aoMudar={(navegador) => mudarAjustes((a) => ({ ...a, pixel: { ...a.pixel, navegador } }))}
          />
        </div>
        <div className="flex items-start gap-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className={ROTULO}>Enviar o Lead também pelo servidor</span>
            <span className={AJUDA}>Mesmo código do evento do site: o Meta conta uma vez só.</span>
          </div>
          <Interruptor
            ligado={ajustes.pixel.servidor}
            rotulo="Enviar o Lead também pelo servidor"
            aoMudar={(servidor) => mudarAjustes((a) => ({ ...a, pixel: { ...a.pixel, servidor } }))}
          />
        </div>
        {seletorDoPixel && (
          <label className="grid max-w-sm gap-1.5">
            <span className={ROTULO}>Pixel usado no envio pelo servidor</span>
            <select
              value={edicao.campaignId ?? ""}
              onChange={(e) => {
                if (editor.erro?.campo) editor.limparErro();
                const campaignId = e.target.value === "" ? null : e.target.value;
                editor.mudar((x) => ({ ...x, campaignId }));
              }}
              className={CAMPO}
            >
              <option value="">Escolha a campanha</option>
              {campanhas.map((c) => (
                <option key={c.id} value={c.id}>
                  O da campanha “{c.nome}”
                </option>
              ))}
            </select>
            {erroDe("campaignId") && <span className={AVISO}>{erroDe("campaignId")}</span>}
          </label>
        )}
        {avisoPixel && <p className={AVISO}>{avisoPixel}</p>}
        {avisoDobro && (
          <p role="status" className={AVISO}>
            {avisoDobro}
          </p>
        )}
        <p className={AJUDA}>Conversa desqualificada ou largada no meio não dispara evento nenhum. O Meta aprende só com quem serve.</p>
        <p className={AJUDA}>
          Quem usa o Gerenciador de tags do Google recebe o evento girumo_lead no dataLayer quando a conversa termina qualificada.
        </p>
        <p className={AJUDA}>
          Quando a conversa termina sem atendimento, o dataLayer recebe o evento girumo_parou, com o id do final em girumo_fim. Dá para usar
          para tirar essas pessoas dos anúncios.
        </p>
        {googleAdsVisivel && (
          <div className="grid gap-3 border-t border-line-200 pt-4">
            <h3 className={TITULO}>Google Ads</h3>
            <p className={AJUDA}>
              Quando a conversa termina com um contato aprovado e a pessoa veio de um anúncio do Google, o Girumo avisa o Google Ads pelo
              servidor. Funciona mesmo quando o navegador bloqueia a tag do site.
            </p>
            <div className="grid gap-1.5">
              <span className={ROTULO}>
                No Google Ads, abra Administrador, depois Acesso e segurança, e adicione este e-mail como usuário com acesso Padrão:
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-canvas-100 p-3 font-data text-13 text-volt-950">{contaDeServico}</code>
                <button type="button" onClick={() => void copiarEmail()} className={SECUNDARIO}>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  Copiar
                </button>
              </div>
            </div>
            <label className="grid max-w-sm gap-1.5">
              <span className={ROTULO}>ID da conta do Google Ads</span>
              <input
                value={contaGoogle}
                onChange={(e) => mudarContaGoogle(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                placeholder="123-456-7890"
                aria-invalid={Boolean(erroDaContaGoogle || erroDe("ajustes.googleAds.conta"))}
                className={CAMPO}
              />
              <span className={erroDaContaGoogle || erroDe("ajustes.googleAds.conta") ? AVISO : AJUDA}>
                {erroDaContaGoogle ?? erroDe("ajustes.googleAds.conta") ?? "São os 10 números no topo do Google Ads. Pode colar com os traços."}
              </span>
            </label>
            <label className="grid max-w-sm gap-1.5">
              <span className={ROTULO}>ID da ação de conversão</span>
              <input
                value={conversaGoogle}
                onChange={(e) => mudarConversaGoogle(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                aria-invalid={Boolean(erroDaConversaGoogle || erroDe("ajustes.googleAds.conversao"))}
                className={CAMPO}
              />
              <span className={erroDaConversaGoogle || erroDe("ajustes.googleAds.conversao") ? AVISO : AJUDA}>
                {erroDaConversaGoogle ??
                  erroDe("ajustes.googleAds.conversao") ??
                  "Abra a ação de conversão no Google Ads e copie o número que vem depois de ctId= no endereço da página."}
              </span>
            </label>
            {avisoGoogle && <p className={AVISO}>{avisoGoogle}</p>}
            <p className={AJUDA}>
              Use a mesma ação de conversão da tag do site só se o Google já liberou mais de uma fonte de dados para ela. Senão, crie uma ação
              de importação e deixe como secundária, para não contar duas vezes.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={testandoGoogle || !googleCompleto || googlePorSalvar || Boolean(erroDaContaGoogle || erroDaConversaGoogle)}
                onClick={() => void testarGoogle()}
                className={SECUNDARIO}
              >
                {testandoGoogle ? "Testando…" : "Testar conexão"}
              </button>
              {googleCompleto && googlePorSalvar && <span className={AJUDA}>Salve antes de testar</span>}
            </div>
            {resultadoGoogle && (
              <p role="status" className="text-13 font-medium text-volt-950">
                {resultadoGoogle}
              </p>
            )}
          </div>
        )}
      </Passo>

      <Passo n={6} titulo="Testar">
        <div className="grid gap-0.5">
          <span className={cn("pn-chip w-fit text-13", teste.instalado ? "text-volt-950" : "text-slate-600")}>{teste.titulo}</span>
          <span className={AJUDA}>{teste.texto}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={abrindo} onClick={() => void testar()} className={SECUNDARIO}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Abrir conversa de teste
          </button>
          <span className={AJUDA}>O teste não conta nos números nem dispara pixel.</span>
        </div>
      </Passo>

      <div className="flex justify-end">
        <button type="button" disabled={!editor.sujo || editor.salvando} onClick={() => void editor.salvar()} className={PRIMARIO}>
          {editor.salvando ? "Salvando…" : "Salvar instalação"}
        </button>
      </div>
    </div>
  );
}
