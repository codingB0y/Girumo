"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { useToast } from "@/components/toast";
import { FalarComAGirumo } from "@/components/painel/plano-com-a-gente";
import { useRole } from "@/components/painel/role-provider";
import { LEGAL_CONTACT_EMAIL } from "@/lib/legal";
import {
  exigeSenhaAtual,
  limpaDepoisDeSalvar,
  mensagemDeSucesso,
  motivoDoBloqueio,
  podeSalvarCampo,
  type CampoDaConta,
} from "@/lib/painel/conta";
import { MENSAGEM_DE_SAIDA_QUE_FALHOU, useSair } from "@/lib/painel/use-sair";

/**
 * A porta "Conta" na paleta da Vitrine.
 *
 * O bloco atravessou a migração inteiro porque a tela nova o recebe como prop
 * `conta` — aparecia dentro dela com a tipografia e as cores da casca antiga.
 *
 * Mesma copy e mesmos gates, com uma correção: o botão "Salvar" deixou de
 * ficar aceso com o campo vazio (ver `podeSalvarCampo`). E-mail e senha só
 * salvam com a senha atual (ver `exigeSenhaAtual`).
 */
export function ContaVitrine() {
  const router = useRouter();
  const toast = useToast();
  const { can } = useRole();
  const saida = useSair();
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [emailSalvo, setEmailSalvo] = useState("");
  const [emailPedido, setEmailPedido] = useState(false);
  const [senha, setSenha] = useState("");
  const [senhaAtual, setSenhaAtual] = useState("");
  const [soGoogle, setSoGoogle] = useState(false);
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState<CampoDaConta | null>(null);

  useEffect(() => {
    fetch("/api/auth/account")
      .then((r) => (r.ok ? r.json() : null))
      .then((dados) => {
        if (dados) {
          setNome(dados.name ?? "");
          setEmail(dados.email ?? "");
          setEmailSalvo(dados.email ?? "");
          setSoGoogle(dados.soGoogle === true);
        }
      })
      .catch(() => {})
      .finally(() => setCarregando(false));
  }, []);

  async function salvar(campo: CampoDaConta) {
    const valor = campo === "name" ? nome : campo === "email" ? email : senha;
    if (!podeSalvarCampo(campo, valor)) return;
    const comSenhaAtual = exigeSenhaAtual(campo);
    if (comSenhaAtual && !senhaAtual) return;

    setSalvando(campo);
    if (campo === "email") setEmailPedido(false);
    try {
      const res = await fetch("/api/auth/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(comSenhaAtual ? { [campo]: valor, currentPassword: senhaAtual } : { [campo]: valor }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(d.error || "Erro ao salvar.", "error");
        return;
      }
      if (limpaDepoisDeSalvar(campo)) setSenha("");
      if (comSenhaAtual) setSenhaAtual("");
      if (campo === "email") {
        // O e-mail de entrada ainda é o atual. O aviso fica na tela: diz o que fazer, e o toast some.
        setEmail(emailSalvo);
        setEmailPedido(true);
      } else {
        toast(mensagemDeSucesso(campo));
      }
    } catch {
      toast("Erro de conexão.", "error");
    } finally {
      setSalvando(null);
    }
  }

  async function apagarConta() {
    const res = await fetch("/api/auth/account", { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast(d.error || "Erro ao deletar.", "error");
      return;
    }
    router.replace("/login");
  }

  if (carregando) {
    return (
      <div className="space-y-3" role="status" aria-label="Carregando os dados da conta">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="pn-skeleton h-14 rounded-[var(--radius-control)]" data-testid="painel-skeleton" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Linha campo="name" rotulo="Nome" valor={nome} aoMudar={setNome} salvando={salvando === "name"} aoSalvar={salvar} />

      <div>
        <label className="mb-1.5 block text-13 font-semibold text-volt-950" htmlFor="conta-senha-atual">
          Senha atual
        </label>
        <input
          id="conta-senha-atual"
          type="password"
          value={senhaAtual}
          onChange={(e) => setSenhaAtual(e.target.value)}
          autoComplete="current-password"
          aria-describedby="conta-senha-atual-dica"
          className="min-h-11 w-full rounded-[var(--radius-control)] border border-line-200 bg-paper-0 px-4 text-15 text-volt-950 outline-none transition-colors focus:border-cobalt-500"
        />
        <p id="conta-senha-atual-dica" className="mt-1 text-13 text-slate-600">
          {soGoogle ? (
            <>
              Sua conta entra pelo Google. Para trocar o e-mail ou a senha, você precisa de uma senha: se nunca
              criou, crie em{" "}
              <Link href="/forgot-password" className="text-cobalt-500 underline">
                Esqueci a senha
              </Link>
              .
            </>
          ) : (
            "Necessária para trocar o e-mail ou a senha."
          )}
        </p>
      </div>

      <div>
        <Linha
          campo="email"
          rotulo="E-mail"
          tipo="email"
          autoComplete="email"
          valor={email}
          aoMudar={setEmail}
          faltaSenhaAtual={!senhaAtual}
          salvando={salvando === "email"}
          aoSalvar={salvar}
        />
        <p role="status" className={emailPedido ? "mt-2 text-15 text-volt-950" : "sr-only"}>
          {emailPedido && mensagemDeSucesso("email")}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-13 text-slate-600">Não abre mais o e-mail atual?</p>
          <FalarComAGirumo sobre="a troca de e-mail" mensagem="Olá! Não abro mais o e-mail da minha conta e preciso trocar." />
        </div>
      </div>
      <Linha
        campo="password"
        rotulo="Nova senha"
        tipo="password"
        autoComplete="new-password"
        valor={senha}
        aoMudar={setSenha}
        faltaSenhaAtual={!senhaAtual}
        salvando={salvando === "password"}
        aoSalvar={salvar}
        dica="Mínimo 6 caracteres"
      />

      <div className="border-t border-line-200 pt-5">
        <button
          type="button"
          onClick={() => void saida.sair()}
          aria-disabled={saida.saindo}
          className="inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line-200 px-4 text-15 font-semibold text-volt-950 transition-colors hover:bg-canvas-100"
        >
          {saida.saindo ? "Saindo…" : "Sair da conta"}
        </button>
        {saida.falhou && (
          <p role="alert" className="mt-2 text-13 text-danger-700">
            {MENSAGEM_DE_SAIDA_QUE_FALHOU}
          </p>
        )}
      </div>

      {/* Gate de papel: quem não pode apagar não vê o botão. */}
      {can("account:delete") && (
        <div className="border-t border-line-200 pt-5">
          {!confirmandoExclusao ? (
            <button
              type="button"
              onClick={() => setConfirmandoExclusao(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-line-200 px-4 text-15 font-semibold text-danger-700 transition-colors hover:bg-canvas-100"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Deletar conta
            </button>
          ) : (
            <div className="pn-aviso rounded-[var(--radius-control)] p-4" role="alert">
              {/* O texto diz o que a rota faz (ver DELETE /api/auth/account): prometer
                  "todos os dados serão apagados" era falso. */}
              <p className="text-15 font-semibold text-danger-700">
                Tem certeza? Seu login é apagado e não dá para desfazer.
              </p>
              <p className="mt-1 text-13 text-volt-950">
                Cada loja em que só você é dono encerra junto: a assinatura é cancelada na hora, sem cobrança
                nova, os posts agendados param, e os dados saem em até 90 dias, menos o que a lei manda guardar. A
                que tem outro dono continua com ele. Para pedir a exclusão antes, escreva para {LEGAL_CONTACT_EMAIL}.
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void apagarConta()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] bg-danger-700 px-4 text-15 font-semibold text-paper-0"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Sim, deletar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmandoExclusao(false)}
                  className="inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line-200 px-4 text-15 font-semibold text-volt-950 transition-colors hover:bg-canvas-100"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Linha({
  campo,
  rotulo,
  tipo = "text",
  autoComplete,
  valor,
  aoMudar,
  faltaSenhaAtual = false,
  salvando,
  aoSalvar,
  dica,
}: {
  campo: CampoDaConta;
  rotulo: string;
  tipo?: string;
  autoComplete?: string;
  valor: string;
  aoMudar: (v: string) => void;
  /** E-mail e senha: sem a senha atual o servidor recusa, então o botão já nasce desligado. */
  faltaSenhaAtual?: boolean;
  salvando: boolean;
  aoSalvar: (campo: CampoDaConta) => void;
  dica?: string;
}) {
  const pode = podeSalvarCampo(campo, valor) && !faltaSenhaAtual;
  const motivo = motivoDoBloqueio(campo, valor);
  const idDoErro = `conta-erro-${campo}`;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <div className="flex-1">
        <label className="mb-1.5 block text-13 font-semibold text-volt-950" htmlFor={`conta-${campo}`}>
          {rotulo}
        </label>
        <input
          id={`conta-${campo}`}
          type={tipo}
          autoComplete={autoComplete}
          value={valor}
          onChange={(e) => aoMudar(e.target.value)}
          placeholder={dica}
          aria-invalid={motivo !== null}
          aria-describedby={motivo ? idDoErro : undefined}
          onKeyDown={(e) => {
            if (e.key === "Enter" && pode) aoSalvar(campo);
          }}
          className="min-h-11 w-full rounded-[var(--radius-control)] border border-line-200 bg-paper-0 px-4 text-15 text-volt-950 outline-none transition-colors placeholder:text-slate-600 focus:border-cobalt-500"
        />
        {motivo && (
          <p id={idDoErro} className="mt-1 text-13 text-danger-700">
            {motivo}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => aoSalvar(campo)}
        disabled={salvando || !pode}
        className={cn(
          "inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] px-4 text-15 font-semibold text-paper-0 transition-colors",
          salvando || !pode ? "cursor-not-allowed bg-volt-950/30" : "bg-volt-950 hover:bg-volt-800",
        )}
      >
        {salvando ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Check className="h-4 w-4" aria-hidden="true" />
        )}
        Salvar <span className="sr-only">{rotulo}</span>
      </button>
    </div>
  );
}
