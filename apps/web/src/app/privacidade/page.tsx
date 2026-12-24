import { LegalPage, LegalSection } from "@/components/legal/legal-page";
import { controllerLine, LEGAL_CONTACT_EMAIL, SUBPROCESSORS } from "@/lib/legal";

export const metadata = {
  title: "Política de Privacidade — Girumo",
  description: "Como a Girumo trata dados pessoais, conforme a LGPD.",
};

export default function PrivacidadePage() {
  return (
    <LegalPage
      title="Política de Privacidade"
      summary="O que fazemos com dados pessoais, por quê, com quem compartilhamos e como você exerce seus direitos."
    >
      <LegalSection n={1} title="Quem é o controlador">
        <p>
          Para os dados da sua conta, o controlador é {controllerLine()}. Contato para assuntos de
          privacidade e para exercer direitos:{" "}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-medium text-cobalt-700 underline">
            {LEGAL_CONTACT_EMAIL}
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection n={2} title="Dois papéis diferentes — e essa distinção importa">
        <p>
          <strong>Dados seus, como cliente:</strong> nome, e-mail, telefone, dados de cobrança e
          registros de uso. Aqui a Girumo é <strong>controladora</strong> — nós decidimos o que
          fazer com esses dados.
        </p>
        <p>
          <strong>Dados dos seus contatos:</strong> os números e nomes das pessoas dos seus grupos,
          os contatos captados pelas suas páginas e o conteúdo que você envia. Aqui a Girumo é{" "}
          <strong>operadora</strong> — tratamos esses dados seguindo as suas instruções, para
          entregar o serviço que você contratou.
        </p>
        <p>
          Em relação aos seus contatos, <strong>o controlador é você</strong>. É sua a
          responsabilidade de ter base legal para falar com eles, de responder aos pedidos deles e
          de informá-los sobre o tratamento.
        </p>
      </LegalSection>

      <LegalSection n={3} title="O que coletamos">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Cadastro:</strong> nome, e-mail e senha (armazenada com hash, nunca em texto).
          </li>
          <li>
            <strong>Login social:</strong> se você entra com Google, recebemos nome e e-mail da
            conta.
          </li>
          <li>
            <strong>Pagamento:</strong> a Stripe processa e guarda os dados do cartão. Nós não
            recebemos nem armazenamos número de cartão — guardamos apenas o identificador do
            cliente e o status da assinatura.
          </li>
          <li>
            <strong>Conexão do WhatsApp:</strong> identificador da sessão, número conectado, lista
            de grupos e status da conexão.
          </li>
          <li>
            <strong>Contatos da sua loja:</strong> o número e o nome das pessoas dos seus grupos, e o que
            cada uma responde no chat do site ou preenche nas suas páginas.
          </li>
          <li>
            <strong>Conexão do Instagram (add-on):</strong> identificador e nome de usuário da conta
            conectada. A Zernio recebe os comentários e mensagens dessa conta para nos entregar;
            guardamos só os que disparam um fluxo seu (o @ e o identificador de quem escreveu, a
            palavra-chave e o que foi respondido), por até 90 dias.
          </li>
          <li>
            <strong>Pessoas do Instagram (add-on):</strong> o @ e o identificador do Instagram de
            quem conversou com a loja, os campos e as etiquetas que a loja configurou e a data da
            última conversa. Ficam por 12 meses sem conversa e somem 30 dias depois de a loja
            cancelar o add-on (nesse intervalo ela pode exportar a lista). A loja é a controladora
            desses dados e a Girumo, operadora: o botão &quot;Apagar da lista&quot; atende o pedido de
            exclusão de quem escreveu e pede à Zernio para apagar a cópia da conversa, que continua
            no Instagram da loja. O texto que a pessoa digita só vira campo quando a loja
            configurou &quot;Guardar em&quot;.
          </li>
          <li>
            <strong>Conversas do Instagram (add-on):</strong> não guardamos o histórico. Guardamos
            só o índice da lista, com a última mensagem (até 200 caracteres), e um registro, sem
            texto, do que o robô e a loja fizeram em cada conversa. As mensagens e os anexos ficam
            na Zernio e no Instagram. O índice some 12 meses depois da última mensagem e 30 dias
            depois de a loja cancelar o add-on. Quando a loja apaga uma pessoa da lista, guardamos
            por 12 meses só um código gerado a partir do id (não o @ nem o id) para não trazê-la de volta numa
            nova importação.
          </li>
          <li>
            <strong>Pedidos e carrinhos (se você conectar o Bling ou a Yampi):</strong> o número, a
            data, o valor, os itens e a situação de cada pedido, e o nome e o telefone de quem comprou.
            Do cadastro no Bling, o e-mail, o nascimento, o sexo, a cidade, o estado e o CEP ficam só em
            código (hash SHA-256). Da Yampi, o aviso de cada pedido, carrinho abandonado e pagamento
            recusado fica inteiro por 30 dias, para conferência: ele traz também CPF, nascimento,
            endereço, IP e, quando é cartão, o nome e só uma parte do número.
          </li>
          <li>
            <strong>Rastreio e Recuperar (opcionais):</strong> para avisar da entrega, o primeiro nome, o
            telefone, o e-mail (criptografado), um código gerado a partir do CPF e as etapas do envio, por
            90 dias depois da entrega ou do cancelamento. Para lembrar do carrinho ou do Pix não pago, o
            nome, o telefone, os itens, o valor e o link de pagamento. Esses lembretes, e as conversas do
            número que os envia, com o texto das mensagens, somem depois de 180 dias parados.
          </li>
          <li>
            <strong>Conexão do Google Ads (opcional):</strong> o e-mail do login do Google usado
            para conectar, o número e o nome da conta de anúncios escolhida, a autorização de
            acesso, guardada criptografada, e, com a Jornada ligada, os números das campanhas dessa
            conta. Os detalhes estão na seção 4.
          </li>
          <li>
            <strong>Uso da plataforma:</strong> registros de ações, envios, erros, data e hora, e
            endereço IP.
          </li>
          <li>
            <strong>Visitas das suas páginas e do seu site:</strong> cliques em links rastreados e
            origem da visita, para dizer de qual anúncio veio cada contato. Com a Jornada ligada,
            também as páginas abertas e os botões tocados. Os detalhes estão na seção 5.
          </li>
        </ul>
        <p>
          Não pedimos nem queremos dados sensíveis (saúde, religião, biometria, opinião política).
          Não use a plataforma para tratá-los.
        </p>
      </LegalSection>

      <LegalSection n={4} title="Conexão com o Google Ads">
        <p>
          A conexão com o Google Ads é opcional. Quem liga é você, no painel, entrando com o seu
          login do Google e autorizando a Girumo. Ela serve para três coisas:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            avisar o seu Google Ads dos contatos aprovados no chat que vieram de um anúncio e, se você
            ligar o envio da Jornada, dos contatos com sinal de compra e das vendas pagas da loja;
          </li>
          <li>
            mostrar no seu painel quanto cada campanha e cada palavra custou e quanto trouxe de
            venda (nas lojas com a Jornada ligada);
          </li>
          <li>
            manter em dia, na sua conta, as listas de clientes que você ligar, para escolher quem vê
            ou deixa de ver os seus anúncios.
          </li>
        </ul>
        <p>
          <strong>O que a Girumo lê na sua conta do Google</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            O e-mail do login do Google que você usou para conectar. Serve para mostrar no painel
            com qual login a loja está conectada.
          </li>
          <li>
            A lista das contas do Google Ads que esse login alcança: número, nome, situação e se é
            conta gerente. Serve para você escolher qual é a conta da loja.
          </li>
          <li>
            As ações de conversão da conta escolhida: número, nome, tipo e situação. Serve para não
            criar a mesma conversão duas vezes e para você escolher por qual delas avisar.
          </li>
          <li>
            Com a Jornada ligada, algumas vezes por dia: a moeda e o fuso da conta; as campanhas, os
            grupos de anúncios e os anúncios (número, nome e situação); as palavras-chave (o texto e o
            tipo de correspondência); o gasto, as exibições, os cliques e a parte das buscas perdida
            por orçamento, dia a dia; os termos que as pessoas pesquisaram; e a palavra-chave de cada
            clique num anúncio seu. Serve para mostrar a você o que cada campanha e cada palavra custou
            e vendeu.
          </li>
          <li>
            Se você ligar um público: o gasto total da conta, para saber se o Google já aceita listas de
            clientes nela, e as listas que a própria Girumo criou.
          </li>
          <li>
            O resultado de cada envio da Jornada ou de um público: se o Google aceitou e, quando recusou, o
            motivo.
          </li>
        </ul>
        <p>
          <strong>O que a Girumo faz na sua conta do Google Ads</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Cria uma ação de conversão chamada &quot;Girumo: conversa do chat&quot;, quando você
            clica em &quot;Ligar neste chat&quot;.
          </li>
          <li>
            Envia as conversões dessa ação. Cada envio leva o identificador do clique no anúncio
            (gclid) que chegou com a visita ao seu site, a data e a hora, e um código da conversa.
            Nesse envio não vai nome, telefone nem e-mail de quem conversou.
          </li>
          <li>
            Só se você ligar o envio de contatos e vendas da Jornada: avisa, nas ações que você
            escolher, cada venda paga e cada contato com sinal de compra (como pôr na sacola, calcular o
            frete, voltar em outro dia ou ser aprovado no chat), tenha vindo de anúncio ou não. Cada
            envio leva o código do clique, quando existe, a data e a hora, um código do contato ou do
            pedido, o valor da venda e o telefone e o e-mail da pessoa em código (hash SHA-256), para o
            Google reconhecer quem clicou. O nome não vai.
          </li>
          <li>
            Só se você ligar um público: cria a lista de clientes na sua conta e a mantém em dia. Vão
            o telefone e o e-mail, em código (hash SHA-256), de quem cumpre a regra da lista, inclusive
            de quem só está nos seus grupos, se a regra for essa. Sai da lista quem deixa de cumprir a
            regra, se descadastra ou pede para ser esquecido.
          </li>
        </ul>
        <p>
          A permissão que o Google oferece para isso cobre a conta de anúncios inteira. A Girumo usa
          só o que está descrito aqui: não altera campanhas, anúncios, palavras-chave, lances nem
          orçamentos, não mexe em públicos que não criou e não lê nem altera dados de cobrança.
        </p>
        <p>
          O identificador do clique, o telefone e o e-mail são dados de contatos seus. Nesses envios
          a Girumo age como operadora, seguindo a sua instrução (seção 2).
        </p>
        <p>
          <strong>O que fica guardado</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            A autorização que o Google entrega quando você conecta, guardada criptografada
            (AES-256-GCM). Ela não aparece no painel.
          </li>
          <li>
            O e-mail do login, o número e o nome da conta escolhida e, quando o acesso passa por uma
            conta gerente, o número dela.
          </li>
          <li>O número da ação de conversão, nas configurações do chat e da Jornada.</li>
          <li>
            Com a Jornada ligada, os números lidos da conta, por dia: campanhas, anúncios, palavras,
            termos pesquisados e gasto. Antes de guardar um termo pesquisado, tiramos dele telefone,
            CPF, e-mail e @.
          </li>
          <li>Dos públicos que você ligar, quem está em cada lista, em código, e quando foi enviado.</li>
          <li>O código do último erro de conexão, quando houver.</li>
        </ul>
        <p>
          <strong>Como usamos e com quem compartilhamos</strong>
        </p>
        <p>
          Os dados lidos do Google servem só para fazer a conexão funcionar, mostrar a você o estado
          dela e mostrar, no seu painel, o resultado dos seus anúncios. A Girumo não vende esses
          dados, não usa para publicidade própria, não monta perfil de anúncios com eles e não usa
          para treinar modelos de inteligência artificial.
        </p>
        <p>
          Eles não são repassados a terceiros, a não ser aos fornecedores que hospedam a plataforma
          (seção 7), quando a lei exigir ou em caso de reorganização societária, nas condições desta
          política.
        </p>
        <p>
          Pessoas da Girumo só acessam esses dados para atender um pedido de suporte seu, investigar
          um problema de segurança ou cumprir obrigação legal.
        </p>
        <p>
          O uso que a Girumo faz das informações recebidas das APIs do Google segue a{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            rel="noopener noreferrer"
            className="font-medium text-cobalt-700 underline"
          >
            Política de Dados do Usuário dos Serviços de API do Google
          </a>
          , incluindo os requisitos de Uso Limitado.
        </p>
        <p>
          <strong>Por quanto tempo e como apagar</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>A autorização e os dados da conexão ficam enquanto ela existir.</li>
          <li>
            Os termos pesquisados e a palavra de cada clique ficam por até 400 dias. O gasto de cada
            campanha, anúncio e palavra fica enquanto a sua conta na Girumo existir, para os
            relatórios dos meses passados.
          </li>
          <li>
            O botão &quot;Desconectar&quot;, no bloco Google Ads da aba Instalar do chat, apaga a
            autorização do nosso banco na hora, e a leitura da conta para. A Girumo também pede ao
            Google para revogar o acesso, a não ser que outra loja esteja conectada com o mesmo login
            do Google.
          </li>
          <li>
            Você também pode remover o acesso pelo próprio Google, em{" "}
            <a
              href="https://myaccount.google.com/connections"
              rel="noopener noreferrer"
              className="font-medium text-cobalt-700 underline"
            >
              myaccount.google.com/connections
            </a>
            . O acesso para de funcionar na hora. Para apagar o registro da conexão que ficou na
            Girumo, clique em &quot;Desconectar&quot;. Para apagar também os números já lidos,
            escreva para{" "}
            <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-medium text-cobalt-700 underline">
              {LEGAL_CONTACT_EMAIL}
            </a>
            .
          </li>
          <li>
            O número da conta e o da conversão ficam nas configurações do chat até você clicar em
            &quot;Desligar neste chat&quot;.
          </li>
          <li>No encerramento da sua conta na Girumo, vale o prazo da seção 9.</li>
          <li>
            A ação de conversão criada, as conversões já enviadas e as listas de clientes ficam na sua
            conta do Google Ads, que é sua. Para remover, use o próprio Google Ads. Se a Girumo parar
            de atualizar uma lista, as pessoas saem dela sozinhas em até 180 dias.
          </li>
        </ul>
      </LegalSection>

      <LegalSection n={5} title="Jornada: visitas, vendas e anúncios">
        <p>
          A Jornada mostra de onde veio cada contato e cada venda da sua loja. Ela é liberada loja a
          loja, e cada ligação marcada como opcional só existe se você a fizer. Os dados são dos seus
          visitantes e clientes: o controlador é você, e a Girumo é operadora (seção 2). Conte na
          política de privacidade da sua loja que as visitas são medidas assim.
        </p>
        <p>
          <strong>O que fica guardado</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Visitas:</strong> nas suas páginas e no seu site, a Girumo grava no aparelho de
            quem visita um código aleatório, em cookies que começam com <code>_gj</code> (o da pessoa
            dura até 400 dias, e o da visita, 30 minutos). Guarda as páginas abertas, os botões
            tocados, os produtos e vídeos vistos, a sacola e o cálculo de frete, de onde a pessoa veio,
            o código do clique no anúncio, o tipo de aparelho e a cidade e o estado aproximados. O
            endereço IP não é guardado com a visita.
          </li>
          <li>
            <strong>Contatos:</strong> quando a pessoa deixa o telefone ou o e-mail num formulário, no
            chat ou numa compra, ou abre um link que a sua loja mandou no Direct, as visitas daquele
            aparelho passam a ficar ligadas a ela. Nos
            formulários do seu site em que você ligar a leitura, a Girumo lê só o nome, o telefone e o
            e-mail, na hora do envio.
          </li>
          <li>
            <strong>Vendas:</strong> se você conectar o Bling ou a Yampi, o pedido, a data, o valor, os
            itens e o contato de quem comprou (seção 3), para ligar a venda à visita que a trouxe.
          </li>
          <li>
            <strong>Busca do Google (opcional):</strong> se você der à Girumo acesso de leitura ao
            Search Console do seu site, as buscas em que ele apareceu, com a página, as exibições, os
            cliques e a posição de cada dia. São números somados: o Google não diz quem buscou.
          </li>
          <li>
            <strong>Anúncios da Meta (opcional):</strong> se você conectar a sua conta de anúncios, a
            Zernio lê para nós as campanhas, os conjuntos e os anúncios, com o gasto, as exibições, os
            cliques e as conversas que a Meta contou em cada dia.
          </li>
          <li>
            <strong>WhatsApp do atendimento pela API oficial (opcional):</strong> a Zernio recebe as
            mensagens do número que você ligar e nos avisa. A Girumo lê o texto só na hora, para achar
            o código da visita ou do anúncio, e não o guarda. Fica o registro da conversa: um
            identificador, o número da loja, as horas e, quando dá para saber, a pessoa e o anúncio.
          </li>
        </ul>
        <p>
          <strong>O que vai para a Meta e para o Google</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Avisos à Meta:</strong> se você puser o seu Pixel e o código de acesso numa
            campanha, a Girumo avisa o seu Pixel quando alguém clica para entrar no grupo, deixa o
            contato, faz um pedido ou compra e, se você ligar o envio da Jornada, quando dá sinal de
            compra. Vão a página, a hora, o endereço IP e o navegador de quem visitou, os códigos do
            Pixel e do clique, o nome da campanha, o grupo ou a etiqueta do chat e, nos pedidos, o
            número, o valor e a origem. O telefone, o e-mail e o que houver no cadastro do Bling (nome,
            nascimento, sexo, cidade, estado, CEP e país) vão só em código (hash SHA-256).
          </li>
          <li>
            <strong>Avisos ao Google Ads:</strong> os da seção 4.
          </li>
          <li>
            <strong>Públicos (opcional):</strong> cada lista que você ligar na Meta ou no Google recebe
            o telefone e o e-mail, em código (hash SHA-256), de quem cumpre a regra dela, inclusive de
            quem só está nos seus grupos, se a regra for essa. Na Meta, a lista passa pela Zernio e fica
            na sua conta até você apagar. Se você desconectar a Meta, ninguém mais entra nem sai dela.
          </li>
        </ul>
        <p>
          Na Jornada, quem se descadastra ou pede para ser esquecido sai das listas ligadas e não entra
          mais em aviso de contato ou de venda. Você também pode pôr um aviso de cookies no seu site e
          nas suas páginas. Com ele ligado, só vai para a Meta e para o Google quem respondeu
          &quot;Pode&quot; e, se você marcar essa opção, quem nunca abriu o seu site, como quem comprou
          por fora ou só está nos seus grupos.
        </p>
        <p>
          <strong>Por quanto tempo e como apagar</strong>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Cada página aberta e cada botão tocado: 90 dias.</li>
          <li>
            O resumo da visita (origem, páginas e produtos vistos) e o registro da conversa no
            WhatsApp: até 400 dias.
          </li>
          <li>As buscas do Search Console: 16 meses.</li>
          <li>
            O gasto dos anúncios, a origem das vendas, a ligação entre cada pessoa e os contatos dela,
            e a resposta de quem disse &quot;Só medir a visita&quot;, para ela continuar valendo:
            enquanto a sua conta na Girumo existir.
          </li>
          <li>
            Na ficha de cada pessoa, em Clientes, você baixa os dados dela ou manda esquecê-la: a
            ligação entre ela e as visitas é apagada, e as vendas continuam nos números da Jornada, sem
            dizer de quem foram. O pedido em Vendas, o cadastro, a conversa no chat e o contato em
            Contatos, nos grupos, no Bling e na Yampi continuam como estão. Para apagar também o que
            está na Girumo, escreva para{" "}
            <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-medium text-cobalt-700 underline">
              {LEGAL_CONTACT_EMAIL}
            </a>
            .
          </li>
        </ul>
      </LegalSection>

      <LegalSection n={6} title="Por que tratamos, e com que base legal">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Executar o contrato</strong> (art. 7º, V): criar e manter sua conta, conectar
            seu WhatsApp, publicar suas campanhas, cobrar a assinatura.
          </li>
          <li>
            <strong>Cumprir obrigação legal</strong> (art. 7º, II): guardar registros fiscais e de
            acesso pelo prazo exigido em lei.
          </li>
          <li>
            <strong>Legítimo interesse</strong> (art. 7º, IX): segurança da plataforma, prevenção a
            fraude e abuso, e melhoria do produto a partir de dados de uso.
          </li>
          <li>
            <strong>Consentimento</strong> (art. 7º, I): comunicações de marketing, quando houver.
            Você pode retirar a qualquer momento sem perder o serviço.
          </li>
        </ul>
      </LegalSection>

      <LegalSection n={7} title="Com quem compartilhamos">
        <p>
          Não vendemos dados pessoais. Compartilhamos apenas com fornecedores que processam dados a
          nosso mando, sob contrato:
        </p>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full min-w-[28rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-volt-950/15 text-left">
                <th className="py-2 pr-4 font-semibold">Fornecedor</th>
                <th className="py-2 pr-4 font-semibold">Para quê</th>
                <th className="py-2 font-semibold">Onde processa</th>
              </tr>
            </thead>
            <tbody>
              {SUBPROCESSORS.map((s) => (
                <tr key={s.name} className="border-b border-volt-950/[0.07]">
                  <td className="py-2 pr-4 font-medium">{s.name}</td>
                  <td className="py-2 pr-4 text-volt-950/75">{s.role}</td>
                  <td className="py-2 text-volt-950/75">{s.where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          O Google e a Meta recebem dados dos seus contatos só quando você liga: as seções 4 e 5 dizem
          o que vai para cada um. O Bling, a Yampi e o Melhor Envio são serviços seus, que você conecta
          se quiser: a Girumo lê neles os pedidos e as entregas e, para calcular o frete na sua página,
          manda à Yampi o CEP e os itens.
        </p>
        <p>
          Também podemos compartilhar quando houver ordem judicial ou obrigação legal, e em caso de
          reorganização societária — situação em que o adquirente fica sujeito a esta política.
        </p>
      </LegalSection>

      <LegalSection n={8} title="Transferência internacional">
        <p>
          Como a tabela acima mostra, parte do tratamento acontece fora do Brasil, nos Estados Unidos
          e na União Europeia. Isso é permitido pelo art. 33 da LGPD mediante garantias contratuais,
          e é o que temos com esses fornecedores.
        </p>
      </LegalSection>

      <LegalSection n={9} title="Por quanto tempo guardamos">
        <p>
          Enquanto sua conta existir, salvo os prazos menores das seções 3, 4 e 5. Depois do
          encerramento, apagamos ou anonimizamos em até 90 dias, com duas exceções: registros de acesso, guardados por 6 meses (Marco Civil da
          Internet, art. 15), e documentos fiscais, pelo prazo da legislação tributária.
        </p>
      </LegalSection>

      <LegalSection n={10} title="Seus direitos">
        <p>
          A LGPD (art. 18) garante a você: confirmação de que tratamos seus dados, acesso, correção,
          anonimização ou eliminação, portabilidade, informação sobre com quem compartilhamos,
          revogação de consentimento e revisão de decisões automatizadas.
        </p>
        <p>
          Para exercer, escreva para{" "}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="font-medium text-cobalt-700 underline">
            {LEGAL_CONTACT_EMAIL}
          </a>
          . Respondemos em até 15 dias. Se o pedido for sobre dados de um contato de um cliente
          nosso, encaminhamos ao cliente, que é o controlador daquele dado.
        </p>
      </LegalSection>

      <LegalSection n={11} title="Segurança">
        <p>
          Usamos criptografia em trânsito, senhas com hash, isolamento por cliente no banco de
          dados, controle de acesso por perfil e registro de auditoria das ações sensíveis.
        </p>
        <p>
          Nenhum sistema é imune. Se ocorrer incidente de segurança com risco relevante aos
          titulares, comunicaremos os afetados e a ANPD, como manda o art. 48 da LGPD.
        </p>
      </LegalSection>

      <LegalSection n={12} title="Cookies">
        <p>
          No nosso site e no painel, usamos o necessário para o serviço funcionar: manter você logado e
          lembrar preferências da sua conta. Um cookie nosso, o <code>gm_ft</code>, guarda por 30 dias
          de onde você chegou (o site ou a campanha, e a primeira página). Se você criar uma conta, isso
          fica no cadastro, para sabermos o que traz clientes para a Girumo. Neles não usamos cookies de
          publicidade de terceiros.
        </p>
        <p>
          Nas suas páginas e no seu site é diferente: os links rastreados e a Jornada gravam cookies
          próprios, para saber a origem de cada visita (seção 5). O Pixel da Meta, o Google Analytics
          e a tag do Google Ads só entram nas suas páginas se você os configurar, e gravam os cookies
          deles.
        </p>
      </LegalSection>

      <LegalSection n={13} title="Mudanças nesta política">
        <p>
          Podemos atualizar este documento. Mudanças relevantes serão avisadas por e-mail ou dentro
          do painel. A versão vigente é sempre a publicada nesta página, com a data no topo.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
