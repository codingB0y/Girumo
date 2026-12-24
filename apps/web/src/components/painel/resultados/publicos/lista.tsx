"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { Interruptor } from "@/components/painel/instagram/interruptor";
import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import type { ResumoDasConversoes } from "@/lib/jornada/conversoes/painel";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import {
  contagemDaLista, envioNaCelula, googlePronto, HREF_DO_GOOGLE_ADS, MINIMO, motivoDeVazia, ninguemPodeIr, NOME_DO_USO, ordenar, PLATAFORMA,
  recomendacoes, soExcluir, textoDaRegra, type Plataforma, type PublicoDaTela,
} from "@/lib/jornada/publicos/tela";
import { cn } from "@/lib/utils";

import { BOTAO, CARTAO } from "../funil/alternar";
import { AJUDA, Aviso, gravar, PRINCIPAL, TITULO, type Recado } from "../rastreamento/comum";
import { FolhaDeLigar } from "./ligar";
import { FolhaDeMontar } from "./montar";

const LINK = "inline-flex min-h-11 items-center font-semibold text-cobalt-700 underline sm:min-h-9";
const ACAO = "inline-flex min-h-11 items-center text-13 font-semibold text-cobalt-700 underline md:min-h-9";
const PLATAFORMAS: readonly Plataforma[] = ["meta", "google"];

type Props = {
  dados: PublicosDaLoja;
  aviso: AjustesDaJornada["aviso"] | null;
  google: ResumoDasConversoes["google"] | null;
  aoMudar: (dados: PublicosDaLoja) => void;
  aoMudarAjustes: () => void;
};

type Contexto = {
  dados: PublicosDaLoja;
  google: ResumoDasConversoes["google"] | null;
  alternar: (p: PublicoDaTela, plataforma: Plataforma, ligar: boolean) => void;
  editar: (p: PublicoDaTela) => void;
  parar: (p: PublicoDaTela, ativa: boolean) => void;
  apagar: (p: PublicoDaTela) => void;
};

function Celula({ p, plataforma, c }: { p: PublicoDaTela; plataforma: Plataforma; c: Contexto }) {
  const envio = p[plataforma];
  // Sem conexão pronta não há o que ligar; o que já está ligado ainda se desliga.
  const semConexao = plataforma === "meta" && c.dados.meta.conexao !== "pronta" && !envio?.ligado;
  if (envio === undefined || semConexao) return <p className={AJUDA}>falta conectar a conta de anúncio</p>;
  const problema = plataforma === "google" ? googlePronto(c.google) : null;
  const ligado = !!envio?.ligado;
  if (!p.ativa && !ligado) return <p className={AJUDA}>parada: ninguém entra</p>;
  if (problema && !ligado) {
    return (
      <p className={AJUDA}>
        {problema} <Link href={HREF_DO_GOOGLE_ADS} className={ACAO}>Conectar</Link>
      </p>
    );
  }
  const situacao = envioNaCelula(envio, p.liberadas, plataforma, p.ativa);
  return (
    <div className="space-y-1">
      {c.dados.podeMudar ? (
        <Interruptor ligado={ligado} aoMudar={(v) => c.alternar(p, plataforma, v)} rotulo={`Mandar “${p.nome}” para ${PLATAFORMA[plataforma].o}`} />
      ) : (
        <p className="text-13 font-semibold text-volt-950">{ligado ? "Ligada" : "Desligada"}</p>
      )}
      {situacao && <p className={cn("text-13", envio?.situacao === "erro" || envio?.erro ? "text-danger-700" : "text-volt-950")}>{situacao}</p>}
      {problema && <p className="text-13 text-danger-700">{problema}</p>}
    </div>
  );
}

function Nome({ p, c }: { p: PublicoDaTela; c: Contexto }) {
  return (
    <div className="min-w-0">
      <p className="text-15 font-semibold text-volt-950 [overflow-wrap:anywhere]">
        {p.nome}
        {!p.ativa && <span className="ml-2 rounded-md border border-line-200 px-1.5 py-0.5 text-12 font-medium text-slate-600">parada</span>}
      </p>
      <p className={cn(AJUDA, "font-normal [overflow-wrap:anywhere]")}>{textoDaRegra(p.regra)}</p>
      {p.pronta === null && c.dados.podeMudar && (
        <div className="flex flex-wrap gap-x-3">
          <button type="button" onClick={() => c.editar(p)} className={ACAO} aria-label={`Editar “${p.nome}”`}>Editar</button>
          <button type="button" onClick={() => c.parar(p, !p.ativa)} className={ACAO} aria-label={`${p.ativa ? "Parar" : "Voltar a atualizar"} “${p.nome}”`}>
            {p.ativa ? "Parar" : "Voltar a atualizar"}
          </button>
          <button type="button" onClick={() => c.apagar(p)} className={ACAO} aria-label={`Apagar “${p.nome}”`}>Apagar</button>
        </div>
      )}
    </div>
  );
}

function Pessoas({ p, aviso }: { p: PublicoDaTela; aviso: Props["aviso"] }) {
  const porque = ninguemPodeIr(p, aviso);
  return (
    <div className="text-13 text-volt-950">
      {contagemDaLista(p).map((l) => <p key={l} className="font-normal">{l}</p>)}
      {p.achadas === 0 && <p className="text-slate-600">{motivoDeVazia(p.regra)}</p>}
      {porque && <p className="text-slate-600">{porque}</p>}
    </div>
  );
}

export function PublicosProntos({ dados, aviso, google, aoMudar, aoMudarAjustes }: Props) {
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const [recado, setRecado] = useState<Recado>(null);
  const [ligando, setLigando] = useState<{ id: string; plataforma: Plataforma } | null>(null);
  const [montando, setMontando] = useState<{ publico: PublicoDaTela | null } | null>(null);
  const publicos = ordenar(dados.publicos);
  const aLigar = ligando && dados.publicos.find((p) => p.id === ligando.id);
  const sugestoes = recomendacoes(dados.publicos);
  const semGoogle = googlePronto(google);

  // A volta da conexão e o aviso do sino chegam com a âncora, e o cartão só existe depois da leitura: rola quando ele monta.
  useEffect(() => {
    const ancora = window.location.hash.slice(1);
    if (ancora === "publicos-meta" || ancora === "publicos-google") document.getElementById(ancora)?.scrollIntoView();
  }, []);

  function feito(novos: PublicosDaLoja, texto: string) {
    aoMudar(novos);
    setRecado({ erro: false, texto });
  }
  async function mudar(url: string, corpo: unknown, metodo: "PATCH" | "DELETE", texto: string) {
    setRecado(null);
    const r = await gravar(url, corpo, metodo);
    if (r.ok) feito(r.corpo as PublicosDaLoja, texto);
    else setRecado({ erro: true, texto: r.erro });
    return r;
  }

  const contexto: Contexto = {
    dados,
    google,
    async alternar(p, plataforma, ligar) {
      setRecado(null);
      if (ligar) return setLigando({ id: p.id, plataforma });
      const ok = await pedirConfirmacao({
        titulo: "Desligar a lista",
        texto: `“${p.nome}”: ninguém mais entra; quem deixa de cumprir a regra ou de permitir ainda sai; o que sobrar no ${PLATAFORMA[plataforma].nome} vence em 180 dias.`,
        rotulo: "Desligar",
      });
      if (ok) await mudar("/api/jornada/publicos", { id: p.id, plataforma, ligado: false }, "PATCH", "Lista desligada.");
    },
    editar: (p) => setMontando({ publico: p }),
    async parar(p, ativa) {
      await mudar(`/api/jornada/publicos/${p.id}`, { ativa }, "PATCH", ativa ? "A lista voltou a atualizar." : "Lista parada: ninguém mais entra.");
    },
    async apagar(p) {
      if (!(await pedirConfirmacao({ titulo: "Apagar público", texto: `Apagar “${p.nome}”?`, rotulo: "Apagar", destrutivo: true }))) return;
      const r = await mudar(`/api/jornada/publicos/${p.id}`, undefined, "DELETE", "Público apagado.");
      // Lista ligada se desliga na chave; parar é para a que já foi mandada.
      if (r.ok || r.status !== 409 || !p.ativa || p.google?.ligado || p.meta?.ligado) return;
      if (await pedirConfirmacao({ titulo: "Parar a lista", texto: r.erro, rotulo: "Parar a lista" })) await contexto.parar(p, false);
    },
  };

  return (
    <div className="space-y-4">
      <section id="publicos-meta" aria-label="Públicos prontos" className={cn(CARTAO, "min-w-0 scroll-mt-20")}>
        <span id="publicos-google" className="block scroll-mt-20" />
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
          <h2 className={TITULO}>Públicos prontos</h2>
          {dados.podeMudar && <button type="button" onClick={() => setMontando({ publico: null })} className={BOTAO}>Montar um público</button>}
        </div>
        {soExcluir(dados.publicos) && (
          <p className="pn-aviso mx-4 mb-3 rounded-lg px-3 py-2 text-13 sm:mx-5">Esta conta do Google só pode observar e excluir com listas.</p>
        )}
        <div className="px-4 sm:px-5"><Aviso recado={recado} /></div>
        {publicos.length === 0 ? (
          <p className="border-t border-line-200 px-4 py-6 text-13 text-slate-600 sm:px-5">As listas aparecem na próxima rodada.</p>
        ) : (
          <>
            <table className="hidden w-full table-fixed border-collapse md:table">
              <thead>
                <tr className="border-t border-line-200 text-13 text-slate-600">
                  <th scope="col" className="w-[30%] px-5 py-2 text-left font-medium">Público</th>
                  <th scope="col" className="w-[24%] px-2 py-2 text-left font-medium">Pessoas</th>
                  <th scope="col" className="w-[12%] px-2 py-2 text-left font-medium">Serve para</th>
                  <th scope="col" className="w-[17%] px-2 py-2 text-left font-medium">Meta</th>
                  <th scope="col" className="w-[17%] px-2 py-2 pr-5 text-left font-medium">Google</th>
                </tr>
              </thead>
              <tbody>
                {publicos.map((p) => (
                  <tr key={p.id} className="border-t border-line-200 align-top">
                    <th scope="row" className="px-5 py-3 text-left"><Nome p={p} c={contexto} /></th>
                    <td className="px-2 py-3"><Pessoas p={p} aviso={aviso} /></td>
                    <td className="px-2 py-3 text-13 text-volt-950">{NOME_DO_USO[p.uso]}</td>
                    {PLATAFORMAS.map((pl) => (
                      <td key={pl} className="px-2 py-3 last:pr-5 [overflow-wrap:anywhere]"><Celula p={p} plataforma={pl} c={contexto} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="md:hidden">
              {publicos.map((p) => (
                <li key={p.id} className="space-y-2 border-t border-line-200 px-4 py-3">
                  <Nome p={p} c={contexto} />
                  <Pessoas p={p} aviso={aviso} />
                  <p className={AJUDA}>Serve para {NOME_DO_USO[p.uso]}</p>
                  <dl className="space-y-1">
                    {PLATAFORMAS.map((pl) => (
                      <div key={pl} className="flex items-start justify-between gap-3">
                        <dt className="min-h-11 pt-2 text-13 font-semibold text-volt-950">{PLATAFORMA[pl].nome}</dt>
                        <dd className="min-w-0 max-w-[70%] text-right"><Celula p={p} plataforma={pl} c={contexto} /></dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="space-y-1 border-t border-line-200 px-4 py-3 text-13 text-slate-600 sm:px-5">
          <h3 className="font-semibold text-volt-950">Antes de usar</h3>
          <p>
            Criar a lista não tira ninguém do anúncio. No Google Ads, abra a campanha, em Públicos-alvo vá até Exclusões, Editar
            exclusões, e marque a lista que começa com “Girumo ·”. Faça primeiro numa campanha de teste.
          </p>
          <p>
            Trocar a conta do Google Ads deixa a lista antiga sem atualização, inclusive de quem pediu para ser esquecida: apague a
            lista antiga no Google Ads (Ferramentas, Gerenciador de públicos-alvo). As listas ligadas são criadas de novo e
            mandadas para a conta nova. Desligue antes, se não quiser.
          </p>
          <p>Quem saiu e voltou só entra depois de a saída ser confirmada.</p>
          <p>“Reconheceu” é quantas pessoas da lista a plataforma achou, em faixa.</p>
        </div>
      </section>

      {sugestoes.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {sugestoes.map((s) => (
            <section key={s.publico.id} aria-label={s.titulo} className={cn(CARTAO, "space-y-2 p-4 sm:p-5")}>
              <h2 className={TITULO}>{s.titulo}</h2>
              <p className="text-13 text-volt-950">{s.texto}</p>
              {dados.podeMudar &&
                (semGoogle ? (
                  <Link href={HREF_DO_GOOGLE_ADS} className={LINK}>Conectar o Google Ads</Link>
                ) : (
                  <button type="button" onClick={() => setLigando({ id: s.publico.id, plataforma: "google" })} className={PRINCIPAL}>
                    Tirar do anúncio
                  </button>
                ))}
            </section>
          ))}
        </div>
      )}

      {ligando && aLigar && (
        <FolhaDeLigar
          dados={dados}
          publico={aLigar}
          plataforma={ligando.plataforma}
          aoFechar={() => setLigando(null)}
          aoLigar={(novos) => {
            setLigando(null);
            const liberadas = novos.publicos.find((p) => p.id === ligando.id)?.liberadas;
            const pequena = liberadas != null && liberadas < MINIMO;
            feito(novos, pequena ? `Lista ligada. O Google só usa com ${MINIMO} pessoas ou mais: ela sai quando chegar lá.` : "Lista ligada. Ela vai na próxima rodada.");
          }}
          aoMudarAjustes={aoMudarAjustes}
        />
      )}
      {montando && (
        <FolhaDeMontar
          publico={montando.publico}
          aoFechar={() => setMontando(null)}
          aoSalvar={(novos) => {
            setMontando(null);
            feito(novos, "Público salvo.");
          }}
        />
      )}
      {folhaDeConfirmacao}
    </div>
  );
}
