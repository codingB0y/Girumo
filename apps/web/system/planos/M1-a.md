# M1 (A): medição das páginas públicas

## Contrato

- Ligar na página: `<OutboundTracker />` de `@/components/analytics/outbound-tracker`.
- Link ou botão: `data-outbound="<evento>"`, `data-onde="<nome>"`, `data-plano="p|m|g"`.
- Seção: `data-secao="<nome>"` (`section_view`). Precisa vir no HTML do servidor.
- Dúvida: `<details data-duvida="<nome>">` (`faq_open`).
- Envio direto (formulário "mande o seu link"): `sendAcquisitionEvent("ad_test_sent", { placement })`
  de `@/lib/analytics/send-event`. Não recebe texto digitado.
- Nomes: `^[a-z0-9-]{1,40}$`. Eventos: `page_view`, `section_view`, `whatsapp_click`, `signup_click`,
  `price_click`, `ad_test_sent`, `share_click`, `faq_open`.

## Passagem

- O relatório do admin conta "chegou ao preço" pela seção `data-secao="planos"`. A página nova usa o
  mesmo nome no bloco de preço.
- `source_path` agora é só o caminho, sem a busca (linhas antigas ainda podem ter).
