/** O que a tela "Dados da loja" faz com o formulário depois de salvar. Puro. */
import type { FormDaLoja } from "@/lib/modelos/dados-da-loja";
import type { NomeDaCor } from "@/lib/modelos/tipos";

export const NOMES_DAS_CORES: Record<NomeDaCor, string> = {
  principal: "Cor principal",
  destaque: "Cor de destaque",
  fundo: "Cor do fundo",
  texto: "Cor do texto",
};

const NOMES: Record<string, string> = {
  nome: "Nome da loja",
  logo: "Logo",
  logoClaro: "Logo para fundo escuro",
  icone: "Ícone do site",
  cnpj: "CNPJ",
  endereco: "Endereço",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  politicas: "Políticas",
  pixel: "Pixel da Meta",
  ga4: "Google Analytics (GA4)",
  retirada: "Retirada na loja",
};

/** "cores.fundo" → "Cor do fundo"; "politicas.0.url" → "Políticas". Sem repetir. */
export function nomesDosCampos(campos: readonly string[]): string[] {
  const nomes = campos.map((c) => {
    const [raiz, resto] = c.split(".");
    return raiz === "cores" ? NOMES_DAS_CORES[resto as NomeDaCor] : (NOMES[raiz] ?? raiz);
  });
  return [...new Set(nomes)];
}

/** O que ficou gravado, menos nos campos recusados: neles fica o que a pessoa digitou, para corrigir. */
export function formDepoisDeSalvar(gravado: FormDaLoja, enviado: FormDaLoja, naoSalvos: readonly string[]): FormDaLoja {
  const form: FormDaLoja = { ...gravado, cores: { ...gravado.cores } };
  for (const campo of naoSalvos) {
    const [raiz, resto] = campo.split(".");
    if (raiz === "cores") form.cores[resto as NomeDaCor] = enviado.cores[resto as NomeDaCor];
    else Object.assign(form, { [raiz]: enviado[raiz as keyof FormDaLoja] });
  }
  return form;
}
