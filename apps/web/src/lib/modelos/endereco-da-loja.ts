// apps/web/src/lib/modelos/endereco-da-loja.ts
import "server-only";

import { humanizeName } from "@/lib/email/invite-copy";
import { randomSuffix, slugify } from "@/lib/pages/slug";
import { getOrganizationProfile } from "@/lib/stores/organization-profile";
import { ajustesDoSite, criarAjustesDoSite } from "@/lib/stores/site-ajustes";

import { invalidarSiteDaLoja } from "./cache";

/** 40 do `site_settings.slug` menos "-" e os 4 caracteres de `randomSuffix()`. */
const RAIZ_MAX = 35;
const TENTATIVAS = 5;

/** O `<loja>` de `/s/<loja>/…`: o que a loja já tem, ou um novo tirado do nome dela. */
export async function garantirEnderecoDaLoja(tenantId: string): Promise<string> {
  const atual = await ajustesDoSite(tenantId);
  if (atual) return atual.endereco;

  // Metade das `organizations.name` é o e-mail de quem criou a conta: o endereço é público.
  const nome = humanizeName((await getOrganizationProfile(tenantId)).storeName) || "loja";
  const base = slugify(nome);
  const raiz = base.slice(0, RAIZ_MAX).replace(/-+$/, "");
  for (let i = 0, candidato = base; i < TENTATIVAS; i++, candidato = `${raiz}-${randomSuffix()}`) {
    const criado = await criarAjustesDoSite(tenantId, candidato);
    if (criado === "criado") {
      try {
        invalidarSiteDaLoja(tenantId, [candidato]);
      } catch (e) {
        // O endereço já está gravado: o cache alcança em 5 min.
        console.error(`[site] invalidar endereço ${tenantId}: ${(e as Error).message}`);
      }
      return candidato;
    }
    if (criado === "ja_existe") {
      const daOutraAba = await ajustesDoSite(tenantId);
      if (daOutraAba) return daOutraAba.endereco;
    }
  }
  throw new Error("site_settings: nenhum endereço livre");
}
