import type { IdDoModelo } from "./tipos";

/** O único modelo que toda loja tem, em qualquer tamanho: a página do grupo (puro: a tela e a rota leem daqui). */
export const MODELO_LIVRE: IdDoModelo = "grupo-vip";

export const modeloLivre = (id: string): boolean => id === MODELO_LIVRE;
