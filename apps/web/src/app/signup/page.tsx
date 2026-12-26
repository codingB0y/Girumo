import { SignupForm } from "./signup-form";

/**
 * Lê a letra do plano no servidor para a linha da escolha já sair no primeiro HTML: se ela nascesse no navegador, o
 * formulário pularia. Quem chega por convite entra na equipe de outra loja, então a letra não vale.
 */
export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ plano?: string | string[]; convite?: string | string[] }>;
}) {
  const { plano, convite } = await searchParams;
  return <SignupForm letra={!convite && typeof plano === "string" ? plano : null} />;
}
