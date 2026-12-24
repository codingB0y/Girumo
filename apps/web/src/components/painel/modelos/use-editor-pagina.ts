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
import { mesmaFoto } from "@/lib/modelos/publicar";
import { authenticatedFetch } from "@/lib/supabase/client";

import { aplicarNaPagina, lerRespostaDaAcao, type Mudancas, type RespostaLida } from "./publicacao-regras";
import { lerRespostaDosProdutos, type ProdutoDoEditor } from "./formulario";
import { comMarcaNova, useMarcaAoVivo } from "./use-marca-ao-vivo";

export type CargaDoEditor = "carregando" | "ok" | "erro" | "nao_achou" | "sem_modelo";

/** Uma escrita que não é o salvar: publicar, pausar, endereço, busca, voltar versão. O `rev` entra no corpo. */
export type Acao = {
  /** Depois de `/api/site/paginas/[id]`. */
  rota: string;
  metodo: "POST" | "PUT";
  corpo: Record<string, unknown>;
  /** O que a resposta boa muda na página. `antes` = a página como o servidor a tinha no envio. */
  aplicar?: (corpo: { rev: number }, antes: RespostaDoEditor) => Mudancas;
  /** Voltar versão: o rascunho muda no servidor, e sem resposta só recarregando. */
  trocaRascunho?: boolean;
};

export type ResultadoDaAcao =
  | Exclude<RespostaLida, { tipo: "sem_resposta" }>
  /** `conferido`: o que a releitura mostrou. */
  | { tipo: "sem_resposta"; conferido: "nada_mudou" | "mudou" | "nao_deu" }
  /** Outra ação ou um salvamento no ar: nada foi enviado. */
  | { tipo: "ocupado" };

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
  /** O campo que o servidor recusou no último salvamento (`corpo.3.foto`). */
  campoDaFalha: string | null;
  sujo: boolean;
  podeDesfazer: boolean;
  carregar: () => void;
  aplicar: (muda: (c: Conteudo) => Conteudo, chave: string | null) => void;
  alternarEscondida: (parteId: string) => void;
  desfazer: () => void;
  tentarDeNovo: () => void;
  carregarASalva: () => void;
  excluir: () => void;
  /** Uma ação está no ar: o salvar espera. */
  emAcao: boolean;
  acao: (a: Acao) => Promise<ResultadoDaAcao>;
};

export type RespostaDoSalvar = { tipo: "ok"; rev: number } | { tipo: "conflito" } | { tipo: "falhou"; mensagem: string | null; campo?: string };

export function lerRespostaDoPatch(status: number, corpo: unknown): RespostaDoSalvar {
  const c = (typeof corpo === "object" && corpo !== null ? corpo : {}) as { rev?: unknown; error?: unknown; motivo?: unknown; campo?: unknown };
  if (status === 200 && typeof c.rev === "number") return { tipo: "ok", rev: c.rev };
  // 409 sem `motivo` é outra coisa (modelo que saiu do registro), não conflito.
  if (status === 409 && c.motivo === "rev") return { tipo: "conflito" };
  const mensagem = typeof c.error === "string" ? c.error : null;
  return { tipo: "falhou", mensagem, ...(status === 400 && typeof c.campo === "string" ? { campo: c.campo } : {}) };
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
async function lerGravada(url: string): Promise<RespostaDoEditor | null> {
  try {
    const r = await authenticatedFetch(url, { cache: "no-store", signal: AbortSignal.timeout(PRAZO_DO_PEDIDO_MS) });
    return r.ok ? ((await r.json()) as RespostaDoEditor) : null;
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
  const [campoDaFalha, setCampoDaFalha] = useState<string | null>(null);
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
  const [emAcao, setEmAcao] = useState(false);
  /** A página como o servidor a tem, para ler dentro dos pedidos. */
  const noServidor = useRef<RespostaDoEditor | null>(null);
  /** Uma ação ficou sem resposta e a releitura falhou: conferir o `rev` antes da próxima escrita. */
  const duvida = useRef(false);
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
        duvida.current = false;
        noServidor.current = corpo;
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

  /** Troca o que se sabe do servidor, sem passar pela tela de carregando. */
  const adotar = useCallback((r: RespostaDoEditor) => {
    noServidor.current = r;
    setResposta(r);
  }, []);

  // Pelo `adotar`: salvar e publicar partem de `noServidor`, e sem isso devolveriam à tela os dados velhos da loja.
  const juntarDaLoja = useCallback((nova: RespostaDoEditor) => {
    if (noServidor.current) adotar(comMarcaNova(noServidor.current, nova));
  }, [adotar]);
  useMarcaAoVivo(url, juntarDaLoja);

  useEffect(() => {
    if (!modelo || !usa(camposDoModelo(modelo), ["produtos", "link", "rico"])) return;
    let vale = true;
    async function ler(deNovo: boolean) {
      const lista = await buscarProdutos();
      // Na releitura que falha, fica o que já estava na tela.
      if (!vale || (deNovo && !lista)) return;
      setProdutos((antes) => (lista && JSON.stringify(lista) === JSON.stringify(antes) ? antes : (lista ?? [])));
      setProdutosFalharam(lista === null);
    }
    void ler(false);
    const aoVoltar = () => void ler(true);
    window.addEventListener("focus", aoVoltar);
    return () => {
      vale = false;
      window.removeEventListener("focus", aoVoltar);
    };
  }, [modelo, pedidoDeProdutos]);

  const erros = useMemo(() => (modelo && rascunho ? errosDoRascunho(modelo, rascunho.conteudo) : []), [modelo, rascunho]);

  // Cada mudança na tela. `salvo` fica fora das dependências: quem o muda é o próprio salvar, que já diz a situação.
  useEffect(() => {
    if (!rascunho) return;
    atual.current = rascunho;
    // Voltou ao que está salvo: a frase da falha anterior não vale mais.
    if (rascunho === salvo) setFalha(null);
    // O que o servidor recusou mudou na tela: o apontamento não vale mais.
    setCampoDaFalha(null);
    const evento = rascunho === salvo
      ? ({ tipo: "salvou", emDia: true, valido: true } as const)
      : ({ tipo: "mudou", valido: erros.length === 0 } as const);
    setSituacao((s) => (s === "salvando" ? s : proximoSalvar(s, evento)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rascunho]);

  /** Depois de ação sem resposta: relê a página e adota o `rev`, se o rascunho ainda é o mesmo. */
  const conferir = useCallback(async (): Promise<"nada_mudou" | "mudou" | "conflito" | "nao_deu"> => {
    const lida = await lerGravada(url);
    const sabida = noServidor.current;
    if (!lida || !sabida) return "nao_deu";
    duvida.current = false;
    if (lida.pagina.rev === rev.current) return "nada_mudou";
    const foto = (p: RespostaDoEditor["pagina"]) => ({ conteudo: p.rascunho, escondidas: p.escondidas, versaoDoModelo: p.versaoDoModelo });
    // O banco guarda o texto como o esquema o deixa: a segunda conferência compara os dois já lidos por ele.
    const { rascunho: conteudo, escondidas } = sabida.pagina;
    const mesmo = mesmaFoto(foto(lida.pagina), foto(sabida.pagina)) ||
      (modelo !== null && gravacaoPerdida(modelo, [{ conteudo, escondidas } as Rascunho], lida.pagina.rev - 1, lida.pagina) !== null);
    if (!mesmo) return "conflito";
    rev.current = lida.pagina.rev;
    adotar(lida);
    return "mudou";
  }, [url, adotar, modelo]);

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
    setCampoDaFalha(null);
    if (duvida.current) {
      const visto = await conferir();
      if (visto === "conflito" || visto === "nao_deu") {
        emVoo.current = false;
        const evento = { tipo: visto === "conflito" ? ("conflito" as const) : ("falhou" as const) };
        setSituacao((s) => proximoSalvar(s, evento));
        return;
      }
    }
    const corpo: CorpoDoPatchSite = { rev: rev.current, rascunho: enviado.conteudo, escondidas: enviado.escondidas };
    const { status, lida: recebida } = await enviarPatch(url, JSON.stringify(corpo));
    let lida = recebida;
    /** O que o banco passou a ter: o envio de agora, ou um anterior cuja resposta se perdeu. */
    let gravado = enviado;
    if (lida.tipo === "conflito" && perdidos.current.length) {
      const pagina = (await lerGravada(url))?.pagina;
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
      const sabida = noServidor.current;
      if (sabida) {
        const { conteudo, escondidas } = gravado;
        adotar({ ...sabida, pagina: { ...sabida.pagina, rascunho: conteudo, escondidas, versaoDoModelo: modelo.versao, rev: lida.rev } });
      }
      setHistorico((h) => h && fecharPasso(h));
      const evento = { tipo: "salvou", emDia: agora === gravado, valido: errosDoRascunho(modelo, agora.conteudo).length === 0 } as const;
      setSituacao((s) => proximoSalvar(s, evento));
    } else {
      if (lida.tipo === "falhou") {
        setFalha(lida.mensagem);
        setCampoDaFalha(lida.campo ?? null);
        if (resultadoDesconhecido(status, false)) {
          // Pode ter gravado: o que se sabia salvo deixa de valer.
          perdidos.current.push(enviado);
          setSalvo(null);
        }
      }
      const evento = { tipo: lida.tipo };
      setSituacao((s) => proximoSalvar(s, evento));
    }
  }, [modelo, url, adotar, conferir]);

  const acao = useCallback(async (a: Acao): Promise<ResultadoDaAcao> => {
    const antes = noServidor.current;
    if (!antes || emVoo.current) return { tipo: "ocupado" };
    emVoo.current = true;
    setEmAcao(true);
    setFalha(null);
    const carregada = ultima.current;
    try {
      if (duvida.current) {
        const visto = await conferir();
        if (visto === "nao_deu") return { tipo: "sem_resposta", conferido: "nao_deu" };
        if (visto === "conflito") {
          setSituacao((s) => proximoSalvar(s, { tipo: "conflito" }));
          return { tipo: "conflito" };
        }
      }
      let status: number | null = null;
      let json: unknown = null;
      try {
        const r = await authenticatedFetch(url + a.rota, {
          method: a.metodo,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rev: rev.current, ...a.corpo }),
          signal: AbortSignal.timeout(PRAZO_DO_PEDIDO_MS),
        });
        status = r.status;
        json = await r.json().catch(() => null);
      } catch {
        // Sem resposta: tratado abaixo.
      }
      const lida = lerRespostaDaAcao(status, json);
      if (carregada !== ultima.current) return { tipo: "ocupado" };
      if (lida.tipo === "sem_resposta") {
        if (a.trocaRascunho) return { tipo: "sem_resposta", conferido: "nao_deu" };
        duvida.current = true;
        const visto = await conferir();
        if (visto !== "conflito") return { tipo: "sem_resposta", conferido: visto };
        setSituacao((s) => proximoSalvar(s, { tipo: "conflito" }));
        return { tipo: "conflito" };
      }
      if (lida.tipo === "conflito") setSituacao((s) => proximoSalvar(s, { tipo: "conflito" }));
      // A recusa também pode vir com `rev` novo (voltar versão troca o rascunho antes de recusar).
      const novo = lida.tipo === "ok" ? lida.corpo.rev : lida.tipo === "recusa" ? lida.corpo.rev : undefined;
      if (novo !== undefined) {
        rev.current = novo;
        const base = noServidor.current ?? antes;
        adotar(aplicarNaPagina(base, novo, lida.tipo === "ok" ? (a.aplicar?.(lida.corpo, base) ?? {}) : {}));
      }
      return lida;
    } finally {
      emVoo.current = false;
      setEmAcao(false);
      // A tela fechou com a ação no ar: manda o que ficou por salvar.
      const estado = paraSair.current;
      if (saiu.current && estado) {
        const envio = envioAoSair({ ...estado, emVoo: false, descartado: descartado.current, rev: rev.current });
        if (envio) void enviarPatch(estado.url, envio.corpo, envio.keepalive);
      }
    }
  }, [url, adotar, conferir]);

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
    if (situacao !== "pendente" || emAcao) return;
    const espera = setTimeout(() => void salvar(), ESPERA_PARA_SALVAR_MS);
    return () => clearTimeout(espera);
  }, [situacao, rascunho, salvar, emAcao]);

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
    campoDaFalha,
    sujo: rascunho !== null && rascunho !== salvo,
    podeDesfazer: (historico?.passado.length ?? 0) > 0,
    carregar,
    aplicar,
    alternarEscondida,
    desfazer,
    tentarDeNovo: () => void salvar(),
    carregarASalva: carregar,
    excluir: () => void excluir(),
    emAcao,
    acao,
  };
}
