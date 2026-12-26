/* eslint-disable @next/next/no-img-element -- QR em SVG */
import { cn } from "@/lib/utils";
import { TAMANHOS, reais } from "./conteudo";
import { Quando } from "./caminho-quando";
import s from "./pagina.module.css";
import { Imagem, ImagemDupla, Tela } from "./tela";

export function ParadaPortas() {
  return (
    <section className={cn(s.parada, s.portas)} data-secao="portas">
      <div className={s.miolo}>
        <Quando>quarta, 20h14</Quando>
        <h2>Um link só para o anúncio, a&nbsp;bio e&nbsp;a&nbsp;sacola</h2>
        <p className={s.txt}>Encheu um grupo, o link passa a levar para o próximo. Você não troca nada.</p>
        <div className={s.fita}>
          <code>links.sualoja.com.br/vip</code>
          <span className={s.qr}>
            <span>
              Cole no balcão
              <br />e na sacola
            </span>
            <img src="/principal/qr.svg" alt="QR code de exemplo" width={84} height={84} />
          </span>
        </div>
        <div className={s.entradas} tabIndex={0} role="group" aria-label="Três jeitos de entrar no grupo">
          <div className={s.entrada}>
            <div className={cn(s.corte, s.azul)}>
              <Imagem
                nome="portaPagina"
                alt="Página do grupo com a marca da loja: título, campo de WhatsApp e botão Entrar no grupo VIP"
              />
            </div>
            <h3>Clicou no anúncio</h3>
            <p>
              Cai na sua página, deixa o WhatsApp e entra no grupo.
              <span className={s.soPc}>
                {" "}
                Dá para ligar sem a página: um toque a menos, só que você não sabe de qual anúncio ela veio.
              </span>
            </p>
          </div>
          <div className={s.entrada}>
            <div className={cn(s.corte, s.direct)}>
              <Imagem
                nome="portaInstagram"
                alt="Conversa no direct do Instagram: a cliente comenta quero e recebe o botão Entrar no grupo VIP"
              />
            </div>
            <h3>Comentou “quero” no post</h3>
            <p>
              A Girumo responde no direct com o que você escreveu: o preço, a foto, o link do grupo. Vem no tamanho G, de{" "}
              {reais(TAMANHOS[2].preco)}. No P e no M é à parte.
            </p>
          </div>
          <div className={s.entrada}>
            <div className={cn(s.corte, s.bio)}>
              <Imagem
                nome="portaBio"
                alt="Link da bio da loja com quatro etiquetas: grupo VIP, vendedora, catálogo e como chegar"
              />
            </div>
            <h3>Tocou no link da bio</h3>
            <p>Grupo, vendedora, catálogo e endereço na mesma página.</p>
          </div>
        </div>
        <p className={cn(s.lado, s.soCel)}>Do lado: quem comentou “quero” no Instagram e quem tocou no link da bio.</p>
      </div>
    </section>
  );
}

export function ParadaLotou() {
  return (
    <section className={cn(s.parada, s.lotou)} data-secao="lotou">
      <div className={s.miolo}>
        <Quando>quarta, 20h16</Quando>
        <h2>
          <span className={s.linha}>O grupo 11 lotou.</span> <span className={s.linha}>Rosana caiu no 12.</span>
        </h2>
        <p className={s.txt}>
          Quando um grupo chega perto de encher, a Girumo abre o próximo e o mesmo link passa a levar para ele. O anúncio e a bio
          ficam como estão. Em comunidade do WhatsApp, o grupo novo é você quem abre.
        </p>
        <div className={s.par}>
          <Tela className={s.mapa}>
            <ImagemDupla
              pc="mapaPc"
              cel="mapaCel"
              alt="Mapa dos grupos no painel: 11 grupos VIP Atacado lotados e o 12 enchendo, com 68 entradas hoje. Exemplo."
            />
          </Tela>
          <ul className={s.fatos}>
            <li>
              <b>Os grupos que você já tem entram</b>
              Conecte o número e marque quais a Girumo organiza. Entram os grupos em que ele é administrador, com a lotação de cada
              um.
            </li>
            <li>
              <b>Quem vê a sua lista e a sua venda</b>
              Você e quem você convidar. A gente veio do atacado de roupa e não usa os seus contatos. O suporte só abre a sua conta
              para ajudar, e fica registrado.
            </li>
            <li>
              <b>Se o seu número cair, o grupo fica</b>
              Ela mostra quais grupos têm um administrador só, para você colocar mais alguém antes.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
