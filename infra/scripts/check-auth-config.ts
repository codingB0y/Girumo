/**
 * As opções do painel do Supabase Auth de PRODUÇÃO de que o código depende.
 *
 *   npm run check:auth   # job `advisors`, em todo PR e em todo push na `main`
 *
 * Por que existe: elas não aparecem no código nem no banco. Alguém muda uma no painel, nenhum teste reprova, e a proteção que
 * contava com ela some calada. Só produção: dev é rascunho, e o Auth local do e2e tem a configuração dele no repositório.
 *
 * A resposta da API traz SEGREDOS (a chave do Google, a senha do e-mail) e o log do CI é público: daqui só sai o nome da opção e
 * se ela está ligada. Nem o corpo de um erro pode ser escrito.
 */

import { pathToFileURL } from "node:url";

import { lerProjetos } from "./check-advisors.ts";
import { lerComRepeticao } from "./ler-com-repeticao.ts";

export type Opcao = {
  /** O nome na API de administração do Supabase. */
  campo: string;
  /** O nome na tela, em Authentication > Sign In / Providers, e como o código espera achar lá. */
  painel: string;
  ligada: boolean;
  /** Na API o valor é o contrário do que a tela mostra. */
  invertida?: true;
  /** O que deixa de valer se ela mudar. */
  porque: string;
};

export const OPCOES: readonly Opcao[] = [
  {
    campo: "security_manual_linking_enabled",
    painel: "Allow manual linking",
    ligada: false,
    porque: "apps/web/src/lib/auth/email-provado.ts conta com isto: o Google só se junta a uma conta com o mesmo e-mail.",
  },
  {
    campo: "external_phone_enabled",
    painel: "Phone",
    ligada: false,
    porque: "o app só tem entrada por senha e por Google, e o corte de acesso só cuida dessas duas.",
  },
  {
    campo: "external_anonymous_users_enabled",
    painel: "Allow anonymous sign-ins",
    ligada: false,
    porque: "o app só tem entrada por senha e por Google.",
  },
  {
    campo: "security_update_password_require_current_password",
    painel: "Require current password when updating",
    ligada: true,
    porque: "trocar a senha pede a senha atual também fora das rotas do app.",
  },
  {
    campo: "security_update_password_require_reauthentication",
    painel: "Secure password change",
    ligada: true,
    porque: "trocar a senha pede uma entrada recente também fora das rotas do app.",
  },
  {
    campo: "mailer_autoconfirm",
    painel: "Confirm email",
    ligada: true,
    invertida: true,
    porque: "a troca de e-mail precisa do clique no e-mail também fora das rotas do app.",
  },
  {
    campo: "mailer_secure_email_change_enabled",
    painel: "Secure email change",
    ligada: true,
    porque: "a troca de e-mail precisa do clique nos dois endereços também fora das rotas do app.",
  },
];

export async function lerConfigDoAuth(ref: string, token: string, esperas?: readonly number[]): Promise<Record<string, unknown>> {
  const resposta = await lerComRepeticao(
    `https://api.supabase.com/v1/projects/${ref}/config/auth`,
    { headers: { Authorization: `Bearer ${token}` } },
    esperas,
  );
  if (!resposta.ok) {
    await resposta.body?.cancel();
    const dica = resposta.status === 401 || resposta.status === 403 ? " O SUPABASE_ACCESS_TOKEN pode ler a configuração do Auth?" : "";
    throw new Error(`config/auth respondeu ${resposta.status}.${dica}`);
  }
  // O erro do próprio `json()` repete um pedaço do texto que recebeu.
  const config: unknown = await resposta.json().catch(() => null);
  if (typeof config !== "object" || config === null) throw new Error("config/auth respondeu algo que não é a configuração.");
  return config as Record<string, unknown>;
}

/** Como a opção está na tela. `null`: a API não disse. */
function noPainel({ campo, invertida }: Opcao, config: Record<string, unknown>): boolean | null {
  const valor = config[campo];
  return typeof valor === "boolean" ? valor !== Boolean(invertida) : null;
}

/** A que não veio na resposta também entra: se a API trocar o nome dela, a conferência não pode passar calada. */
export function foraDoEsperado(config: Record<string, unknown>): Opcao[] {
  return OPCOES.filter((opcao) => noPainel(opcao, config) !== opcao.ligada);
}

export function formatarRelatorio(config: Record<string, unknown>): string {
  const erradas = foraDoEsperado(config);
  if (erradas.length === 0) return `Auth de produção: as ${OPCOES.length} opções estão como o código espera.`;

  const estado = (ligada: boolean) => (ligada ? "ligada" : "desligada");
  return [
    `AUTH DE PRODUÇÃO: ${erradas.length} opção(ões) fora do que o código espera`,
    ...erradas.flatMap((opcao) => {
      const esta = noPainel(opcao, config);
      return [
        `  x ${opcao.painel} [${opcao.campo}]: devia estar ${estado(opcao.ligada)}, e ${esta === null ? "a API não disse" : `está ${estado(esta)}`}`,
        `      ${opcao.porque}`,
      ];
    }),
    "\nAcerte no painel do Supabase, em Authentication > Sign In / Providers. Se a mudança foi de propósito, confira antes o que " +
      "depende dela e ajuste OPCOES em infra/scripts/check-auth-config.ts.",
  ].join("\n");
}

export async function conferir(env: NodeJS.ProcessEnv, esperas?: readonly number[]): Promise<number> {
  const token = env.SUPABASE_ACCESS_TOKEN;
  const projetos = lerProjetos(env.ADVISOR_PROJECT_REFS);
  // Como no `drift` e no `advisors`: sem credencial (PR de fork) vira aviso, e não vermelho.
  if (!token || projetos.length === 0) {
    console.warn("Conferência do Auth pulada: defina SUPABASE_ACCESS_TOKEN e ADVISOR_PROJECT_REFS.");
    return 0;
  }
  const ref = projetos.find((p) => p.rotulo === "prod")?.ref;
  if (!ref) throw new Error("ADVISOR_PROJECT_REFS não tem o rótulo prod.");

  const config = await lerConfigDoAuth(ref, token, esperas);
  const errado = foraDoEsperado(config).length > 0;
  (errado ? console.error : console.log)(formatarRelatorio(config));
  return errado ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  conferir(process.env)
    .then((codigo) => {
      process.exitCode = codigo;
    })
    .catch((erro) => {
      console.error(erro instanceof Error ? erro.message : erro);
      process.exitCode = 2;
    });
}
