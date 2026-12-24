import type { DomainPurpose } from "@/lib/stores/custom-domains";

/** `?uso=` das rotas de domínio. Sem nada é `links`, como sempre foi; valor desconhecido é recusado, nunca adivinhado. */
export function usoDoPedido(req: Request): DomainPurpose {
  const uso = new URL(req.url).searchParams.get("uso");
  if (uso === null || uso === "links") return "links";
  if (uso === "site") return "site";
  throw Response.json({ error: "Uso do domínio inválido." }, { status: 400 });
}
