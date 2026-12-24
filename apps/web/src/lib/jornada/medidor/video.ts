/** Vídeo da própria página: 3 segundos, metade e fim, uma vez cada. */
import type { Ouvir, Registrar } from "./index";

export function ouvirVideos(ouvir: Ouvir, registrar: Registrar): void {
  const vistos = new WeakMap<object, string[]>();
  const marcar = (v: HTMLVideoElement, marco: string): void => {
    const feitos = vistos.get(v) || [];
    if (feitos.indexOf(marco) >= 0) return;
    vistos.set(v, feitos.concat(marco));
    registrar("video", { rotulo: marco });
  };
  const ouvirVideo = (tipo: string, fn: (v: HTMLVideoElement) => void): void =>
    ouvir(tipo, (e) => {
      const v = e.target as HTMLVideoElement;
      // Vídeo de fundo toca sozinho e sem som para todo mundo: contar seria chamar toda visita de interessada.
      if (v && v.tagName === "VIDEO" && !(v.autoplay && v.muted)) fn(v);
    });
  ouvirVideo("timeupdate", (v) => {
    if (v.currentTime >= 3) marcar(v, "3s");
    // Sem duração conhecida (NaN, ao vivo): a conta dá falso.
    if (v.currentTime >= v.duration / 2) marcar(v, "50%");
  });
  ouvirVideo("ended", (v) => marcar(v, "fim"));
}
