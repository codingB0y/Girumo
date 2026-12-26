/**
 * A letra do plano vai da página até o teste (`/signup?plano=p|m`, contrato 5 do desenho dos planos P, M e G).
 *
 * Guarda no navegador, e não na conta: a letra chega antes de a conta existir, e o cadastro pelo Google sai do site e
 * volta. Compara sempre pelo código, nunca pelo nome do plano.
 */
import { planBySize, type CatalogPlan } from "./plan-catalog";

const CHAVE = "girumo:plano-escolhido";

/** Só os tamanhos que ela assina sozinha: o G, fechado com a gente, não vale. */
export function planoDaLetra(letra: string | null | undefined): CatalogPlan | null {
  const plano = planBySize(letra);
  return plano?.sale === "trial" ? plano : null;
}

export function guardarPlano(code: string): void {
  try {
    localStorage.setItem(CHAVE, code);
  } catch {
    // Armazenamento bloqueado: a oferta abre no plano do meio.
  }
}

export function lerPlanoGuardado(): string | null {
  try {
    return localStorage.getItem(CHAVE);
  } catch {
    return null;
  }
}

/** O plano que a oferta do teste traz marcado: o guardado, se ela o vende; senão, o do meio. */
export function planoInicial(lista: readonly { code: string }[], guardado: string | null): string | null {
  const marcado = lista.find((plano) => plano.code === guardado) ?? lista[Math.min(1, lista.length - 1)];
  return marcado?.code ?? null;
}
