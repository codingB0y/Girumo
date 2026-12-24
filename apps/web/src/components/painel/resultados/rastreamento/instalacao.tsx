import React from "react";

import { PARAMETROS_DE_URL } from "@/components/painel/configuracoes/site-proprio-painel";
import type { AjustesDaJornada } from "@/lib/jornada/ajustes";
import { TEXTO_DO_COOKIE } from "@/lib/jornada/tela-rastreamento";

import { AJUDA, Cartao, CODIGO, Copiar } from "./comum";

export function Instalacao({ instalacao }: { instalacao: AjustesDaJornada["instalacao"] }) {
  return (
    <Cartao titulo="Etiqueta do site" ajuda="É a mesma do chat. Quem já usa o chat não instala nada de novo.">
      {instalacao.temChat ? (
        <p className="text-15 font-medium text-success-700">O chat já está no site: não falta instalar nada.</p>
      ) : (
        <>
          <p className={AJUDA}>Cole esta linha em todas as páginas do site, antes de fechar o body.</p>
          <code className={CODIGO}>{instalacao.linha}</code>
          <Copiar valor={instalacao.linha} rotulo="Copiar a linha da etiqueta" />
        </>
      )}
      <details className="border-t border-line-200 pt-3">
        <summary className="min-h-11 cursor-pointer text-15 font-semibold text-volt-950">
          O site abre o WhatsApp pelo próprio servidor?
        </summary>
        <p className={AJUDA}>Mande este texto a quem cuida do site.</p>
        <pre className={`${CODIGO} my-2 break-words`}>{TEXTO_DO_COOKIE}</pre>
        <Copiar valor={TEXTO_DO_COOKIE} rotulo="Copiar o texto para quem cuida do site" />
      </details>
    </Cartao>
  );
}

export function LinkDoAnuncio() {
  return (
    <Cartao titulo="Link do anúncio" ajuda="No Gerenciador de Anúncios: anúncio, Rastreamento, Parâmetros de URL. Cole este texto.">
      <code className={CODIGO}>{PARAMETROS_DE_URL}</code>
      <Copiar valor={PARAMETROS_DE_URL} rotulo="Copiar o texto do link do anúncio" />
      <p className={AJUDA}>Anúncio que já está no ar só passa a mandar o número dele depois de editado.</p>
    </Cartao>
  );
}
