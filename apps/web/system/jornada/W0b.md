# Jornada W0b: as conversas que a Meta informa

O anúncio que abre o WhatsApp ou o Direct não passa por página. A Meta diz quantas conversas ele abriu, e esse número
fica ao lado do gasto.

## Contrato

- `ad_spend_daily.conversations`: nulo = não se sabe (Google, ou lido antes da coluna). A linha da campanha é o total dela
  menos os anúncios, e pode ser negativa.
- `journey_spend_save`: cada linha aceita a chave `conversas`, opcional.
- `journey_spend_conversations(p_tenant, p_de, p_ate)`, só `service_role`: `platform, campaign_id, campaign, ad_id,
  conversations`; `ad_id` nulo é a linha da campanha; soma zero ou desconhecida não vem.
- Relatório: o campo `conversas` só existe quando o período tem alguma.
- Da Meta só entra a ação `onsite_conversion.messaging_conversation_started_7d`.
- O estado da conta em `meta_ads` ganha `versao: 2` (relê o histórico uma vez) só quando o banco já tem a coluna.
- A conta guardada como `versao: 2` relê o histórico uma vez.
- Tela: coluna de conversas. O custo por conversa só aparece com mais conversas que cadastros; o retorno vira "—" quando,
  além disso, não há venda ligada. O retorno da linha de total não muda.

## Passagem

- Os avisos de gasto sem venda e sem contato já descontam as conversas (`X2.md`).
- Migração: `20261225220000_conversas_da_meta.sql`; conferência: `infra/tests/jornada-conversas-check.sql`.
