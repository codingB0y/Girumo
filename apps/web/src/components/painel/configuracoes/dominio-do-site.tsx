"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { INPUT, PRIMARIO, Registros, SECUNDARIO, erroDa } from "@/components/painel/configuracoes/dominio-partes";
import { EnderecosAntigos } from "@/components/painel/configuracoes/enderecos-antigos";
import { ForaDoPlano } from "@/components/painel/fora-do-plano";
import { useRole } from "@/components/painel/role-provider";
import { useToast } from "@/components/toast";
import type { DnsRecord } from "@/lib/custom-domains/hostname";
import { textoDoProblema, type DominioView } from "@/lib/custom-domains/view";
import { hasPermission } from "@/lib/permissions";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type Acao = "conectar" | "verificar" | "remover";

/** Vem antes de qualquer registro: mexer num destes derruba o e-mail da loja, e isso não volta sozinho. */
function NaoMexa() {
  return (
    <div className="pn-aviso mt-4 rounded-[var(--radius-control)] p-4 text-13 text-volt-950" data-testid="dominio-site-nao-mexa">
      <p className="font-semibold">Antes de tudo, o que não mexer</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>
          Os registros <span className="font-data">MX</span>: são o e-mail da loja.
        </li>
        <li>
          O <span className="font-data">TXT</span> que começa com <span className="font-data">v=spf1</span> (SPF) e os outros{" "}
          <span className="font-data">TXT</span> que já existem. O nosso é mais um, não entra no lugar de nenhum.
        </li>
        <li>Os servidores de nome (nameservers, ou DNS do domínio). Não troque, mesmo que algum site peça.</li>
      </ul>
    </div>
  );
}

/** Antes de qualquer registro que faça o endereço passar a abrir no Girumo. */
function OQueMuda() {
  return (
    <p role="alert" className="mt-1 text-13 text-danger-700">
      Assim que você trocar, o site de hoje deixa de abrir neste endereço e entram as páginas do Girumo. Antes, publique a
      página inicial, com o endereço <span className="font-data">/</span>.
    </p>
  );
}

/** `/comprar/*` é jeito do sistema: o lojista lê `/comprar/…`. */
const comoSeLe = (endereco: string): string => (endereco === "/*" ? "todos os endereços" : endereco.replace(/\*$/, "…"));

/** A loja tem site próprio e ele continua no domínio: é ele que busca aqui as páginas destes endereços, com o domínio ativo. */
function SiteNaFrente({ enderecos, ativo }: { enderecos: string[]; ativo: boolean }) {
  return (
    <div className="mt-3 text-13 text-slate-600" data-testid="dominio-site-na-frente">
      <p>
        O site da loja continua neste endereço, e o DNS dele não muda.{" "}
        {enderecos.length
          ? `${ativo ? "Ele mostra" : "Depois de verificar, ele mostra"} as páginas do Girumo que estiverem no ar em:`
          : "Ele ainda não mostra nenhuma página feita no Girumo."}
      </p>
      {enderecos.length > 0 && (
        <ul className="font-data mt-2 flex flex-wrap gap-x-4 gap-y-1 break-all text-volt-950">
          {enderecos.map((e) => (
            <li key={e}>{comoSeLe(e)}</li>
          ))}
        </ul>
      )}
      <p className="mt-2">Para pôr ou tirar um endereço, fale com o suporte.</p>
    </div>
  );
}

/**
 * Cartão "Domínio do site" da aba Conexão (Jornada, M14a): o endereço principal da loja. Some inteiro sem as páginas
 * prontas liberadas ou sem a Vercel configurada (`habilitado: false`).
 *
 * A posse vem primeiro, com um TXT que não muda nada no site de hoje; só depois aparecem o A e o CNAME, com o valor que
 * a Vercel deu na verificação. Com o site da loja na frente (`frente`), a posse é o único passo.
 */
export function DominioDoSite() {
  const toast = useToast();
  const { can, role } = useRole();
  const podeEditar = can("settings:connection");
  /** `undefined` = ainda não se sabe, ou não é para esta loja: o cartão não aparece. */
  const [dominio, setDominio] = useState<DominioView | null | undefined>(undefined);
  /** O plano não dá o site completo: não cadastra nem verifica; remover continua. */
  const [foraDoPlano, setForaDoPlano] = useState(false);
  const [host, setHost] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [faltam, setFaltam] = useState<DnsRecord[]>([]);
  const [acao, setAcao] = useState<Acao | null>(null);
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    authenticatedFetch("/api/dominio?uso=site")
      .then((res) => (res.ok ? (res.json() as Promise<{ habilitado: boolean; dominio: DominioView | null; foraDoPlano?: "m" }>) : null))
      .then((l) => {
        if (!l?.habilitado) return;
        setForaDoPlano(!!l.foraDoPlano);
        setDominio(l.dominio);
      })
      // Sem aviso: a maioria das lojas nem tem este cartão, e o de links ao lado já diz quando a rota falha.
      .catch(() => undefined);
  }, []);

  /** Uma ação por vez; falha vira frase, nunca silêncio. */
  async function agir(qual: Acao, metodo: string, caminho: string, corpo: unknown, aoFalhar: (m: string) => void) {
    setAcao(qual);
    try {
      const res = await authenticatedFetch(`/api/dominio${caminho}?uso=site`, {
        method: metodo,
        ...(corpo ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {}),
      });
      if (res.ok) return res;
      aoFalhar(await erroDa(res));
    } catch {
      aoFalhar("Erro de conexão.");
    } finally {
      setAcao(null);
    }
    return null;
  }

  async function conectar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    const res = await agir("conectar", "POST", "", { hostname: host }, setErro);
    if (!res) return;
    setDominio(((await res.json()) as { dominio: DominioView }).dominio);
    setHost("");
    toast("Domínio cadastrado. Agora crie o registro TXT no seu provedor.");
  }

  async function verificar() {
    const res = await agir("verificar", "POST", "/verificar", null, (m) => toast(m, "error"));
    if (!res) return;
    const corpo = (await res.json()) as { dominio: DominioView; desafios: DnsRecord[] };
    setDominio(corpo.dominio);
    setFaltam(corpo.desafios);
    if (corpo.dominio.status === "active") toast("Domínio do site ativo.");
    else if (corpo.dominio.problema === "dns") toast("Posse confirmada. Veja o registro que falta.");
    else toast(textoDoProblema(corpo.dominio.problema, "site") ?? "Ainda não ficou pronto. Tente de novo em alguns minutos.", "error");
  }

  async function remover() {
    const res = await agir("remover", "DELETE", "", null, (m) => toast(m, "error"));
    if (!res) return;
    setDominio(null);
    setFaltam([]);
    setConfirmando(false);
    toast("Domínio do site removido.");
  }

  if (dominio === undefined) return null;

  const ativo = dominio?.status === "active";
  const semPosse = dominio?.problema === null || dominio?.problema === "txt";
  const frente = dominio?.frente;
  const recado = (
    <div className="mt-4">
      <ForaDoPlano recurso="full_site" podePedir={role !== null && hasPermission(role, "billing:view")} semMoldura />
    </div>
  );
  // Com o site da loja na frente o DNS não entra: o que ficou de uma verificação de antes não vale.
  const faltaDns = !!frente && dominio?.problema === "dns";
  const problema = dominio && !ativo && faltam.length === 0 && !faltaDns ? textoDoProblema(dominio.problema, "site") : null;

  return (
    <section
      className="pn-card rounded-[var(--radius-control)] p-6 lg:p-8"
      data-testid="configuracoes-dominio-site"
      aria-labelledby="dominio-site-titulo"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="dominio-site-titulo" className="text-[18px] font-semibold text-volt-950">
          Domínio do site
        </h2>
        {dominio && (
          <span className={cn("pn-chip", ativo ? "text-success-700" : "text-slate-600")}>{ativo ? "Ativo" : frente ? "Falta verificar" : "Aguardando DNS"}</span>
        )}
      </div>

      {!dominio && foraDoPlano && recado}

      {!dominio && !foraDoPlano && (
        <>
          <p className="mt-2 text-13 text-slate-600">
            O endereço principal da loja, como <span className="font-data">sualoja.com.br</span>, para as páginas feitas no
            Girumo. O domínio dos links de campanha continua separado, no cartão de cima.
          </p>
          {podeEditar && (
            <form onSubmit={conectar} className="mt-5 flex flex-wrap items-start gap-3" noValidate>
              <div className="min-w-[240px] flex-1">
                <label htmlFor="dominio-site-host" className="mb-1.5 block text-13 font-semibold text-volt-950">
                  Endereço principal da loja
                </label>
                <input
                  id="dominio-site-host"
                  className={INPUT}
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="sualoja.com.br"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={erro ? true : undefined}
                  aria-describedby={erro ? "dominio-site-erro" : undefined}
                />
                {erro && (
                  <p id="dominio-site-erro" role="alert" className="mt-1 text-13 text-danger-700">
                    {erro}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={acao !== null || !host.trim()}
                className={cn(
                  PRIMARIO,
                  "mt-6",
                  acao !== null || !host.trim() ? "cursor-not-allowed bg-volt-950/30" : "bg-volt-950 hover:bg-volt-800",
                )}
              >
                {acao === "conectar" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Conectar
              </button>
            </form>
          )}
        </>
      )}

      {dominio && (
        <>
          <p className="font-data mt-3 break-all text-[20px] text-volt-950">{dominio.hostname}</p>
          {dominio.par && !frente && (
            <p className="mt-1 text-13 text-slate-600">
              Quem digitar <span className="font-data">{dominio.par}</span> cai neste endereço.
            </p>
          )}
          {frente && <SiteNaFrente enderecos={frente} ativo={ativo} />}

          {!ativo && (
            <>
              {(!frente || semPosse) && <NaoMexa />}
              {semPosse && (
                <>
                  <p className="mt-5 text-15 font-semibold text-volt-950">1. Prove que o domínio é seu</p>
                  <p className="mt-1 text-13 text-slate-600">
                    No painel do seu provedor de domínio, crie este registro novo. Ele não muda nada no site de hoje.
                    Alguns provedores pedem só a parte do nome antes do seu domínio: <span className="font-data">_girumo-verify</span>.
                  </p>
                  <Registros registros={dominio.registros} />
                </>
              )}
              {faltam.length > 0 && dominio.problema === "vercel-verificacao" && (
                <>
                  <p className="mt-5 text-15 font-semibold text-volt-950">Falta uma confirmação extra</p>
                  <OQueMuda />
                  <p className="mt-2 text-13 text-slate-600">Crie também este registro novo e verifique de novo.</p>
                  <Registros registros={faltam} />
                </>
              )}
              {faltam.length > 0 && dominio.problema === "dns" && (
                <>
                  <p className="mt-5 text-15 font-semibold text-volt-950">2. Aponte o endereço para o Girumo</p>
                  <OQueMuda />
                  <p className="mt-2 text-13 text-slate-600">
                    {faltam.length > 1 ? "Troque só estes dois registros" : "Falta só este registro"}. Se já existir um do mesmo
                    nome, dos tipos <span className="font-data">A</span>, <span className="font-data">AAAA</span> ou{" "}
                    <span className="font-data">CNAME</span>, o novo entra no lugar dele. No Cloudflare, deixe a nuvem cinza
                    (somente DNS). Se o provedor pedir só a parte do nome antes do domínio, use{" "}
                    <span className="font-data">@</span> (ou vazio) no A e <span className="font-data">www</span> no CNAME.
                  </p>
                  <Registros registros={faltam} />
                </>
              )}
              {problema && (
                <p role="status" className="pn-aviso mt-4 rounded-[var(--radius-control)] p-4 text-13 text-volt-950">
                  {problema}
                </p>
              )}
            </>
          )}

          {!ativo && foraDoPlano && recado}

          {/* O endereço velho que o site da loja atende não chega aqui. */}
          {podeEditar && (!frente || frente.includes("/*")) && <EnderecosAntigos />}

          {podeEditar && (
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-line-200 pt-5">
              {!ativo && !foraDoPlano && (
                <button
                  type="button"
                  onClick={verificar}
                  disabled={acao !== null}
                  className={cn(PRIMARIO, acao !== null ? "cursor-not-allowed bg-volt-950/30" : "bg-volt-950 hover:bg-volt-800")}
                >
                  {acao === "verificar" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  Verificar agora
                </button>
              )}
              {confirmando ? (
                <>
                  <p role="alert" className="w-full text-13 text-danger-700">
                    {!ativo
                      ? "O cadastro sai do Girumo. Os registros que você criou no provedor continuam lá."
                      : frente
                        ? "As páginas do Girumo deixam de abrir neste endereço, e o site da loja volta a mostrar as dele. Para voltar atrás, fale com o suporte."
                        : "O endereço principal da loja vai parar de abrir até você apontar o domínio para outro site."}
                  </p>
                  <button type="button" onClick={remover} disabled={acao !== null} className={cn(SECUNDARIO, "text-danger-700")}>
                    {acao === "remover" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Confirmar remoção
                  </button>
                  <button type="button" onClick={() => setConfirmando(false)} className={SECUNDARIO}>
                    Cancelar
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirmando(true)} disabled={acao !== null} className={SECUNDARIO}>
                  Remover
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
