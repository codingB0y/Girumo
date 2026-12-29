# Jornada F31: o nome da transportadora

## Contrato

Sem rota, campo nem migração. Muda o valor de três textos que a cliente lê:

- **`opcoes[].nome`** de `POST /api/p/site/frete` e o **serviço de envio** da página e do e-mail de rastreio: o nome da
  transportadora no lugar do código da Yampi. `tracking_orders.shipment_service` continua com o código.
- **Ordem de `opcoes`:** da mais barata para a mais cara, e a retirada no fim. Com mais de oito, ficam as mais baratas.
- **Retirada que a Yampi também oferece** ("retir" no nome e preço 0): sai uma só. Vale o texto dos Dados da loja; sem ele,
  o da Yampi. Nos dois casos com `retirada: true`, que tira a frase "Chega em até" e não deixa ela vir marcada.

## Passagem

Com o Melhor Envio ligado, a Yampi grava o serviço como `ME_<nome>_<número>` ("ME_STANDARD_35"). `nomeDoServico`
(`lib/yampi/nome-do-servico.ts`) traduz:

| Código | A cliente lê |
|---|---|
| `ME_PAC_1`, `ME_SEDEX_2` | Correios PAC, Correios SEDEX |
| `ME_PACKAGE_3`, `ME_COM_4` | Jadlog .Package, Jadlog .Com |
| `ME_ÉFÁCIL_12` | LATAM Cargo éFácil |
| `ME_EXPRESSO_15`, `ME_E-COMMERCE_16` | Azul Cargo Expresso, Azul Cargo e-commerce |
| `ME_EXPRESS_31` | Loggi Express |
| `ME_STANDARD_33`, `ME_STANDARD_35` | J&T Express Standard, Total Express Standard |

- De onde saiu cada par: pedidos pagos comparados com a cotação do próprio Melhor Envio, as letras do código de rastreio, e a
  tabela de agências de um app público que gera etiqueta por lá (`@cloudcommerce/app-melhor-envio`: 3 e 4 Jadlog, 12 LATAM,
  15 e 16 Azul Cargo, 31 Loggi).
- Código que não está na lista perde o prefixo e o número ("ME_MINI ENVIOS_17" vira "Mini Envios"). Achou um: ponha na lista.
- Nome que não é código (a loja escreveu na Yampi) sai como veio, até em maiúsculas.
- A tradução é na leitura: pedido já gravado aparece certo sem mexer no banco.
- Aviso novo do rastreio (o do WhatsApp, por exemplo) lê o pedido por `lerPedido` e já recebe o nome.
