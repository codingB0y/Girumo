"use client";

import { useEffect, useRef, type FormEvent } from "react";
import { sendAcquisitionEvent } from "@/lib/analytics/send-event";
import { cn } from "@/lib/utils";
import { IconeZap } from "./botoes";
import { zap } from "./conteudo";
import s from "./pagina.module.css";

const GUARDADO = "girumo-link-do-anuncio";

/** O link digitado só vai para o WhatsApp da pessoa: a medição conta o pedido, nunca o endereço. */
export function PedirTeste() {
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      if (campo.current && !campo.current.value) campo.current.value = sessionStorage.getItem(GUARDADO) ?? "";
    } catch {
      // Navegador sem armazenamento: o campo começa vazio.
    }
  }, []);

  function guardar() {
    try {
      sessionStorage.setItem(GUARDADO, campo.current?.value ?? "");
    } catch {
      // Idem.
    }
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    sendAcquisitionEvent("ad_test_sent", { placement: "teste-do-anuncio" });
    const link = campo.current?.value.trim();
    window.open(zap(`Oi! Podem testar o meu link como se fossem cliente?${link ? ` É este: ${link}` : ""}`), "_blank", "noopener");
  }

  return (
    <form className={s.prova} onSubmit={enviar}>
      <div>
        <h3>E quem clica no seu anúncio hoje, cai em grupo com vaga?</h3>
        <p>A gente clica como se fosse cliente e conta o que viu. Não precisa mandar o link do grupo.</p>
      </div>
      <div>
        <label htmlFor="link">Link do seu anúncio ou da sua bio</label>
        <input
          ref={campo}
          id="link"
          name="link"
          type="text"
          inputMode="url"
          autoComplete="off"
          placeholder="instagram.com/sualoja"
          onChange={guardar}
        />
        <button className={cn(s.botao, s.escuro)} type="submit">
          <IconeZap />
          Pedir o teste do meu link
        </button>
        <small>De graça. Abre o seu WhatsApp com a mensagem pronta.</small>
      </div>
    </form>
  );
}
