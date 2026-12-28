"use client";

import React, { useState } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import type { LinhaDaFonte } from "@/lib/jornada/fontes";
import { ehRespostaDoRelatorio } from "@/lib/jornada/tela-funil";
import { consultaDosUltimos30Dias, origemConhecida } from "@/lib/jornada/tela-rastreamento";

import { SecoesDoResultados } from "../secoes-do-resultados";
import { AvisoDeCookies } from "./aviso";
import { BuscaDeGraca } from "./busca";
import { Cartao, useLeitura } from "./comum";
import { Enderecos } from "./enderecos";
import { OQueFazer, OrigemDasVendas, TabelaDeFontes } from "./fontes";
import { FunisProprios } from "./funis";
import { Instalacao, LinkDoAnuncio } from "./instalacao";
import { LinkParaPostar } from "./link-para-postar";
import { NumerosDaLoja } from "./numeros";
import { Paginas } from "./paginas";
import { WhatsappDoAtendimento } from "./whatsapp";

const ehFontes = (v: unknown): v is { fontes: LinhaDaFonte[] } => Array.isArray((v as { fontes?: unknown } | null)?.fontes);
const ehAjustes = (v: unknown): v is AjustesDaJornada => {
  const a = v as Partial<AjustesDaJornada> | null;
  return Array.isArray(a?.dominios) && Array.isArray(a.medidos) && Array.isArray(a.telefones?.salvos) && !!a.instalacao && !!a.aviso;
};

function Esperando({ o, altura = "h-48" }: { o: string; altura?: string }) {
  return <div role="status" aria-label={`Carregando ${o}`} className={`pn-skeleton rounded-xl ${altura}`} />;
}

/**
 * Resultados › Rastreamento: o que está ligado, o que parou e o que falta. Cada bloco lê a sua rota. `whatsapp`: a loja tem
 * a liberação do WhatsApp pela API oficial.
 */
export function RastreamentoDaLoja({ whatsapp = false }: { whatsapp?: boolean }) {
  const [consulta] = useState(() => `/api/jornada/relatorio?${consultaDosUltimos30Dias(new Date())}`);
  const relatorio = useLeitura(consulta, ehRespostaDoRelatorio);
  const fontes = useLeitura("/api/jornada/fontes", ehFontes);
  const leitura = useLeitura("/api/jornada/ajustes", ehAjustes);
  const ajustes = leitura.dados;
  // Decidido na primeira leitura: depois de salvar, o bloco fica onde está, com o "Salvo" à vista.
  const [primeiroPasso, setPrimeiroPasso] = useState<boolean | null>(null);
  if (ajustes && primeiroPasso === null) setPrimeiroPasso(ajustes.telefones.salvos.length === 0);

  return (
    <div className="mx-auto max-w-[1100px] space-y-5 px-4 py-6 sm:px-8 lg:py-8">
      <div>
        <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Resultados</h1>
        <p className="mt-1 text-15 text-slate-600">O que está ligado, o que caiu e o que falta para enxergar mais vendas.</p>
      </div>
      <div className="border-b border-line-200">
        <SecoesDoResultados atual="rastreamento" jornada />
      </div>

      {ajustes && !ajustes.podeMudar && (
        <p role="status" className="pn-aviso rounded-[var(--radius-control)] px-4 py-3">
          Você pode ver tudo aqui. Só o dono ou a administração da loja pode mudar.
        </p>
      )}
      {ajustes && primeiroPasso && <NumerosDaLoja ajustes={ajustes} primeiroPasso aoSalvar={leitura.trocar} />}

      <div className="grid items-stretch gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {relatorio.falhou ? (
          <ErroDeCarga titulo="Não deu para carregar as vendas com origem." aoTentarDeNovo={relatorio.carregar} />
        ) : relatorio.dados ? (
          <OrigemDasVendas origem={origemConhecida(relatorio.dados.relatorio)} />
        ) : (
          <Esperando o="as vendas com origem" />
        )}
        {fontes.dados ? <OQueFazer fontes={fontes.dados.fontes} /> : !fontes.falhou && <Esperando o="o que fazer" />}
      </div>

      {fontes.falhou ? (
        <ErroDeCarga titulo="Não deu para carregar as fontes." aoTentarDeNovo={fontes.carregar} />
      ) : fontes.dados ? (
        <Cartao titulo="De onde vêm os dados">
          <TabelaDeFontes fontes={fontes.dados.fontes} />
        </Cartao>
      ) : (
        <Esperando o="as fontes" altura="h-96" />
      )}

      {whatsapp && <WhatsappDoAtendimento numeros={ajustes?.telefones.salvos.map((t) => t.chave).join(" ")} />}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Paginas />
          {ajustes && <FunisProprios ajustes={ajustes} aoSalvar={leitura.trocar} />}
        </div>
        <div className="min-w-0 space-y-4">
          {ajustes && <Instalacao instalacao={ajustes.instalacao} />}
          {ajustes && <LinkParaPostar medidos={ajustes.medidos} />}
          <LinkDoAnuncio />
          <BuscaDeGraca dominios={ajustes?.dominios.join(" ")} />
          {ajustes && <AvisoDeCookies ajustes={ajustes} aoSalvar={leitura.trocar} />}
        </div>
      </div>

      {leitura.falhou && <ErroDeCarga titulo="Não deu para carregar os ajustes da loja." aoTentarDeNovo={leitura.carregar} />}
      {!ajustes && !leitura.falhou && <Esperando o="os ajustes" />}
      {ajustes && <Enderecos ajustes={ajustes} aoSalvar={leitura.trocar} />}
      {ajustes && primeiroPasso === false && <NumerosDaLoja ajustes={ajustes} primeiroPasso={false} aoSalvar={leitura.trocar} />}
    </div>
  );
}
