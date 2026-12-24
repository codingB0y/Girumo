"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  abrirConteudo, desfazer as voltar, errosDoRascunho, fecharPasso, iniciarHistorico, mudarEscondida, proximoSalvar, registrar,
  type CampoInvalido, type Historico, type Rascunho, type SituacaoDoSalvar,
} from "@/lib/modelos/editor";
import type { CorpoDoPatchSite, RespostaDoEditor } from "@/lib/modelos/painel-api";
import { modeloPronto } from "@/lib/modelos/registro";
import { camposDoModelo } from "@/lib/modelos/campos";
import { envioAoSair, gravacaoPerdida, resultadoDesconhecido, type EstadoAoSair } from "@/lib/modelos/salvar";
import type { Campo, Conteudo, Modelo } from "@/lib/modelos/tipos";
import { authenticatedFetch } from "@/lib/supabase/client";

import { lerRespostaDosProdutos, type ProdutoDoEditor } from "./formulario";
import { useMarcaAoVivo } from "./use-marca-ao-vivo";

export type CargaDoEditor = "carregando" | "ok" | "erro" | "nao_achou" | "sem_modelo";

/** Tudo o que a tela lê e faz. */
export type EditorPagina = {
  carga: CargaDoEditor;
  resposta: RespostaDoEditor | null;
  modelo: Modelo | null;
  /** O que está na tela. */
  rascunho: Rascunho | null;
  /** Campos que voltaram ao exemplo ao abrir. */
  invalidos: CampoInvalido[];
  erros: (CampoInvalido & { mensagem: string })[];
  produtos: ProdutoDoEditor[] | null;
  produtosFalharam: boolean;
  recarregarProdutos: () => void;
  /** A pessoa escolheu sair sem salvar: nada é enviado na saída. */
  descartar: () => void;
  situacao: SituacaoDoSalvar;
  /** A frase do servidor quando não salvou ou não excluiu. */
  falha: string | null;
  sujo: boolean;
  podeDesfazer: boolean;
  carregar: () => void;
  aplicar: (muda: (c: Conteudo) => Conteudo, chave: string | null) => void;
  alternarEscondida: (parteId: string) => void;
  desfazer: () => void;
  tentarDeNovo: () => void;
  carregarASalva: () => void;
  excluir: () => void;
};

export type RespostaDoSalvar = { tipo: "ok"; rev: number } | { tipo: "conflito" } | { tipo: "falhou"; mensagem: string | null };

export function lerRespostaDoPatch(status: number, corpo: unknown): RespostaDoSalvar {
  const c = (typeof corpo === "object" && corpo !== null ? corpo : {}) as { rev?: unknown; error?: unknown; motivo?: unknown };
  if (status === 200 && typeof c.rev === "number") return { tipo: "ok", rev: c.rev };
  // 409 sem `motivo` é outra coisa (modelo que saiu do registro), não conflito.
  if (status === 409 && c.motivo === "rev") return { tipo: "conflito" };
  return { tipo: "falhou", mensagem: typeof c.error === "string" ? c.error : null };
}

const ESPERA_PARA_SALVAR_MS = 800;
/** Sem resposta até aqui, o pedido é dado como perdido. */
const PRAZO_DO_PEDIDO_MS = 30_000;

const usa = (campos: readonly Campo[], tipos: readonly Campo["tipo"][]): boolean =>
  campos.some((c) => tipos.includes(c.tipo) || (c.tipo === "lista" && usa(c.item, tipos)));

/** `null` = o pedido falhou (ver `lerRespostaDosProdutos`). */
async function buscarProdutos(): Promise<ProdutoDoEditor[] | null> {
  try {
    const r = await authenticatedFetch("/api/site/produtos", { cache: "no-store", signal: AbortSignal.timeout(PRAZO_DO_PEDIDO_MS) });
    return lerRespostaDosProdutos(r.status, await r.json().catch(() => null));
  } catch {
    return null;
  }
}

/** `status` `null` = sem resposta. 401 e 403 vêm em texto puro: sem JSON, fica a frase da tela. */
async function enviarPatch(url: string, corpo: string, keepalive = false): Promise<{ status: number | null; lida: RespostaDoSalvar }> {
  try {
    const r = await authenticatedFetch(url, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: corpo,
      keepalive,
      signal: AbortSignal.timeout(PRAZO_DO_PEDIDO_MS),
    });
    return { status: r.status, lida: lerRespostaDoPatch(r.status, await r.json().catch(() => null)) };
  } catch {
    return { status: null, lida: { tipo: "falhou", mensagem: null } };
  }
}

/** A página como está no banco, ou `null` se não deu para ler. */
async function lerGravada(url: string): Promise<RespostaDoEditor["pagina"] | null> {
  try {
    const r = await authenticatedFetch(url, { cache: "no-store", signal: AbortSignal.timeout(PRAZO_DO_PEDIDO_MS) });
    return r.ok ? ((await r.json()) as RespostaDoEditor).pagina : null;
  } catch {
    return null;
  }
}

/** Estado do editor de uma página-modelo: abre o rascunho e salva sozinho, um pedido por vez, com trava por `rev`. */
export function useEditorPagina(id: string): EditorPagina {
  const router = useRouter();
  const url = `/api/site/paginas/${encodeURIComponent(id)}`;
  const [carga, setCarga] = useState<CargaDoEditor>("carregando");
  const [resposta, setResposta] = useState<RespostaDoEditor | null>(null);
  const [modelo, setModelo] = useState<Modelo | null>(null);
  const [historico, setHistorico] = useState<Historico | null>(null);
  const [invalidos, setInvalidos] = useState<CampoInvalido[]>([]);
  const [produtos, setProdutos] = useState<ProdutoDoEditor[] | null>(null);
  const [produtosFalharam, setProdutosFalharam] = useState(false);
  const [pedidoDeProdutos, setPedidoDeProdutos] = useState(0);
  const [situacao, setSituacao] = useState<SituacaoDoSalvar>("salvo");
  const [falha, setFalha] = useState<string | null>(null);
  /** O rascunho que o servidor tem; `null` = o da tela ainda não foi gravado. */
  const [salvo, setSalvo] = useState<Rascunho | null>(null);
  const rev = useRef(0);
  const atual = useRef<Rascunho | null>(null);
  const emVoo = useRef(false);
  const ultima = useRef(0);
  /** Envios sem resposta conhecida desde o último `rev` confirmado: o banco pode ter qualquer um deles. */
  const perdidos = useRef<Rascunho[]>([]);
  const descartado = useRef(false);
  const saiu = useRef(false);
  const paraSair = useRef<Pick<EstadoAoSair, "modelo" | "atual" | "salvo" | "situacao"> & { url: string } | null>(null);
  const rascunho = historico?.atual ?? null;

  const carregar = useCallback(() => {
    const esta = ++ultima.current;
    setCarga("carregando");
    void (async () => {
      try {
        const r = await authenticatedFetch(url, { cache: "no-store" });
        if (esta !== ultima.current) return;
        if (r.status === 404) return setCarga("nao_achou");
        if (!r.ok) return setCarga("erro");
        const corpo = (await r.json()) as RespostaDoEditor;
        if (esta !== ultima.current) return;
        const pronto = modeloPronto(corpo.pagina.modelo);
        if (!pronto) return setCarga("sem_modelo");
        const aberto = abrirConteudo(pronto, corpo.pagina.rascunho, corpo.pagina.versaoDoModelo);
        const inicial: Rascunho = { conteudo: aberto.conteudo, escondidas: corpo.pagina.escondidas };
        rev.current = corpo.pagina.rev;
        atual.current = null;
        perdidos.current = [];
        setResposta(corpo);
        setModelo(pronto.modelo);
        setInvalidos(aberto.invalidos);
        setHistorico(iniciarHistorico(inicial));
        // Campo que voltou ao exemplo só é gravado junto da primeira mudança de quem edita.
        setSalvo(inicial);
        setSituacao("salvo");
        setFalha(null);
        setCarga("ok");
      } catch {
        if (esta === ultima.current) setCarga("erro");
      }
    })();
  }, [url]);

  useEffect(() => {
    carregar();
  }, [carregar]);
  useMarcaAoVivo(url, setResposta);

  useEffect(() => {
    if (!modelo || !usa(camposDoModelo(modelo), ["produtos", "link"])) return;
    let vale = true;
    void buscarProdutos().then((lista) => {
      if (!vale) return;
      setProdutos(lista ?? []);
      setProdutosFalharam(lista === null);
    });
    return () => {
      vale = false;
    };
  }, [modelo, pedidoDeProdutos]);

  const erros = useMemo(() => (modelo && rascunho ? errosDoRascunho(modelo, rascunho.conteudo) : []), [modelo, rascunho]);

  // Cada mudança na tela. `salvo` fica fora das dependências: quem o muda é o próprio salvar, que já diz a situação.
  useEffect(() => {
    if (!rascunho) return;
    atual.current = rascunho;
    // Voltou ao que está salvo: a frase da falha anterior não vale mais.
    if (rascunho === salvo) setFalha(null);
    const evento = rascunho === salvo
      ? ({ tipo: "salvou", emDia: true, valido: true } as const)
      : ({ tipo: "mudou", valido: erros.length === 0 } as const);
    setSituacao((s) => (s === "salvando" ? s : proximoSalvar(s, evento)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rascunho]);

  const salvar = useCallback(async () => {
    const enviado = atual.current;
    if (!enviado || !modelo || emVoo.current) return;
    if (errosDoRascunho(modelo, enviado.conteudo).length) {
      setSituacao((s) => proximoSalvar(s, { tipo: "mudou", valido: false }));
      return;
    }
    emVoo.current = true;
    const carregada = ultima.current;
    setSituacao((s) => proximoSalvar(s, { tipo: "enviar" }));
    setFalha(null);
    const corpo: CorpoDoPatchSite = { rev: rev.current, rascunho: enviado.conteudo, escondidas: enviado.escondidas };
    const { status, lida: recebida } = await enviarPatch(url, JSON.stringify(corpo));
    let lida = recebida;
    /** O que o banco passou a ter: o envio de agora, ou um anterior cuja resposta se perdeu. */
    let gravado = enviado;
    if (lida.tipo === "conflito" && perdidos.current.length) {
      const pagina = await lerGravada(url);
      const nosso = pagina && gravacaoPerdida(modelo, perdidos.current, rev.current, pagina);
      if (nosso) {
        gravado = nosso;
        lida = { tipo: "ok", rev: pagina.rev };
      } else if (!pagina) {
        // Sem ler o banco não dá para saber: "Tentar de novo" refaz o pedido e a conferência.
        lida = { tipo: "falhou", mensagem: null };
      }
    }
    emVoo.current = false;
    if (carregada !== ultima.current) return;
    if (lida.tipo === "ok") {
      rev.current = lida.rev;
      perdidos.current = [];
      const agora = atual.current ?? enviado;
      if (saiu.current) {
        // A tela já fechou com este pedido no ar: manda o que foi digitado depois dele.
        const resto = envioAoSair({
          modelo, atual: agora, salvo: gravado, situacao: "pendente", emVoo: false, descartado: descartado.current, rev: lida.rev,
        });
        if (resto) void enviarPatch(url, resto.corpo, resto.keepalive);
        return;
      }
      setSalvo(gravado);
      setHistorico((h) => h && fecharPasso(h));
      const evento = { tipo: "salvou", emDia: agora === gravado, valido: errosDoRascunho(modelo, agora.conteudo).length === 0 } as const;
      setSituacao((s) => proximoSalvar(s, evento));
    } else {
      if (lida.tipo === "falhou") {
        setFalha(lida.mensagem);
        if (resultadoDesconhecido(status, false)) {
          // Pode ter gravado: o que se sabia salvo deixa de valer.
          perdidos.current.push(enviado);
          setSalvo(null);
        }
      }
      const evento = { tipo: lida.tipo };
      setSituacao((s) => proximoSalvar(s, evento));
    }
  }, [modelo, url]);

  useEffect(() => {
    paraSair.current = { modelo, atual: rascunho, salvo, situacao, url };
  }, [modelo, rascunho, salvo, situacao, url]);

  // Saiu da tela sem passar pela pergunta (Voltar do navegador): grava o que falta.
  useEffect(() => {
    saiu.current = false;
    return () => {
      saiu.current = true;
      const estado = paraSair.current;
      if (!estado) return;
      const envio = envioAoSair({ ...estado, emVoo: emVoo.current, descartado: descartado.current, rev: rev.current });
      if (envio) void enviarPatch(estado.url, envio.corpo, envio.keepalive);
    };
  }, []);

  // 800 ms depois da última mudança.
  useEffect(() => {
    if (situacao !== "pendente") return;
    const espera = setTimeout(() => void salvar(), ESPERA_PARA_SALVAR_MS);
    return () => clearTimeout(espera);
  }, [situacao, rascunho, salvar]);

  const mudar = useCallback((muda: (r: Rascunho) => Rascunho, chave: string | null) => {
    setHistorico((h) => (h ? registrar(h, muda(h.atual), chave) : h));
  }, []);
  const aplicar = useCallback<EditorPagina["aplicar"]>(
    (muda, chave) =>
      mudar((r) => {
        const conteudo = muda(r.conteudo);
        return conteudo === r.conteudo ? r : { ...r, conteudo };
      }, chave),
    [mudar],
  );
  const alternarEscondida = useCallback(
    (parteId: string) => mudar((r) => ({ ...r, escondidas: mudarEscondida(r.escondidas, parteId) }), null),
    [mudar],
  );
  const desfazer = useCallback(() => setHistorico((h) => (h ? voltar(h) : h)), []);

  const recarregarProdutos = useCallback(() => {
    setProdutos(null);
    setProdutosFalharam(false);
    setPedidoDeProdutos((n) => n + 1);
  }, []);
  const descartar = useCallback(() => {
    descartado.current = true;
  }, []);

  const excluir = useCallback(async () => {
    setFalha(null);
    descartado.current = true;
    try {
      const r = await authenticatedFetch(url, { method: "DELETE" });
      if (r.status === 204) return router.push("/painel/pages");
      descartado.current = false;
      const corpo = (await r.json().catch(() => null)) as { error?: string } | null;
      setFalha(corpo?.error ?? "Não deu pra excluir a página.");
    } catch {
      descartado.current = false;
      setFalha("Sem conexão. A página não foi excluída.");
    }
  }, [url, router]);

  return {
    carga,
    resposta,
    modelo,
    rascunho,
    invalidos,
    erros,
    produtos,
    produtosFalharam,
    recarregarProdutos,
    descartar,
    situacao,
    falha,
    sujo: rascunho !== null && rascunho !== salvo,
    podeDesfazer: (historico?.passado.length ?? 0) > 0,
    carregar,
    aplicar,
    alternarEscondida,
    desfazer,
    tentarDeNovo: () => void salvar(),
    carregarASalva: carregar,
    excluir: () => void excluir(),
  };
}
