import { articlePath as articleRoute, articlesPath } from "./lib/routes";

/**
 * A piece of an article's body, in reading order. Text may use **bold** and
 * [links](https://…); nothing else is parsed.
 */
export type ArticleBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; text: string }
  | { type: "list"; items: string[] }
  /** A line pulled from the text and shown large beside it. */
  | { type: "quote"; text: string; cite?: string }
  | {
      type: "figure";
      src: string;
      alt: string;
      caption?: string;
      /** "wide" breaks out of the text column, like the lead image;
          "narrow" keeps portrait photos from filling the screen. */
      size?: "narrow" | "text" | "wide";
      /** A light grey outline, for screenshots whose white edge would
          otherwise run into the page. */
      bordered?: boolean;
    };

export type Article = {
  slug: string;
  /** A small label above the title, e.g. the section or the kind of text. */
  kicker?: string;
  title: string;
  deck?: string;
  author: string;
  /** ISO date, e.g. "2026-02-22". */
  date: string;
  /** Where the text first appeared, when it was published elsewhere. */
  source?: { name: string; url: string };
  lead?: { src: string; alt: string; caption?: string };
  body: ArticleBlock[];
};

// The photos, copied from the Wanda post.
const IMAGES = "/assets/articles/cadernin-wanda";

export const articles: Article[] = [
  {
    slug: "novo-pirata-trompete",
    kicker: "Notícias",
    title: "Vem aí um novo pirata para o trompete!",
    deck: "A partir de 2027, o pirata de trompete, tuba e bombardino do caderninho do Carnaval de BH muda de digitação para posição.",
    author: "Equipe cadern.in",
    date: "2026-12-10",
    body: [
      {
        type: "figure",
        src: "/assets/articles/novo-pirata-trompete/trompete-no-cortejo.jpg",
        alt: "Trompetista com máscara preta e lenço laranja tocando no cortejo, com o caderninho preso ao trompete, aberto na música 31.",
        size: "text",
      },
      {
        type: "paragraph",
        text: "A partir de 2027 o caderninho do Carnaval de BH, irá mudar o pirata de trompete, tuba e bombardino de digitação para posição. O trombone, que já usa posição, e os demais instrumentos não mudam.",
      },
      { type: "heading", text: "O que é o pirata mesmo?" },
      {
        type: "paragraph",
        text: "Se você toca em alguma fanfarra e já se apoiou nesses numerozinhos salvadores no meio de cortejo, sabe bem o que estamos falando e da importância que ele tem! É ele que deixa mais gente participar do rolê!",
      },
      {
        type: "paragraph",
        text: "Para quem não sabe, o pirata são aqueles números que a gente coloca em cima das notas pra ajudar quem está começando, ou quem não quer/precisa ler partitura tradicional. Esses números indicam quais pistos apertar ou qual posição da vara usar no trombone para o som sair.",
      },
      { type: "heading", text: "Por que estamos fazendo essa mudança?" },
      {
        type: "figure",
        src: "/assets/articles/novo-pirata-trompete/diff-piratas.png",
        alt: "Comparação da mesma partitura no pirata antigo (acima) e pirata novo (abaixo).",
        caption: "Comparação da mesma partitura no pirata antigo (acima) e pirata novo (abaixo). Repare como fica mais fáci de ler!",
        size: "text",
      },
      { type: "paragraph", text: "Há várias vantagens da nova notação:" },
      {
        type: "list",
        items: [
          "**Menos colisão na formatação.** O pirata por digitação costuma gerar muita colisão visual entre os elementos na partitura/folha, deixando a leitura apertada e confusa justamente quando você precisa bater o olho rápido.",
          "**Legibilidade.** Depois que todo mundo pegar a nova posição, ela funciona tão bem quanto a anterior, ou até melhor, já que permite números maiores e mais claros na página.",
          "**Notação unificada**: Hoje em dia temos dois jeitos de escrever os piratas: por dedos nos pistos (trompete, tuba e bombardino) e por posição (trombone). Com a nova notação unificada, trompetistas podem ler o pirata de trombone e vice-versa.",
          "**Ponte para a notação tradicional.** Pensar por posição aproxima todo mundo um pouco mais das referências musicais tradicionais, o que torna a leitura de cada pessoa mais versátil com o tempo.",
        ],
      },
      {
        type: "paragraph",
        text: "Essa notação já é utilizada por outros coletivos, como a [Fanfarra Clandestina](https://we.riseup.net/ffclandestina/partituras) de SP. Também ficamos sabendo que tem gente no RJ usando (obrigado pelas dicas, Arre!)",
      },
      { type: "heading", text: "Qual é a mudança na prática?" },
      {
        type: "paragraph",
        text: "Na prática, isso significa que quem usa o pirata de trompete, tuba ou bombardino passará por um período de readaptação. Quem já tinha decorado a lógica antiga vai ter que reaprender a ler os novos números. Sabemos que mexer nisso gera atrito porque mudança de hábito sempre é uma fricção para quem quer tocar sem muito esforço, mas, depois que todo mundo acostumar vai ser tão bom quanto, ou até melhor, pois os números ficarão maiores e mais claros na página!",
      },
      {
        type: "paragraph",
        text: "Aqui vai uma colinha para ajudar vocês a guardarem (anotem ela!):",
      },
      {
        type: "list",
        items: [
          "**Posição 1:** 0 dedos",
          "**Posição 2:** dedo 2",
          "**Posição 3:** dedo 1",
          "**Posição 4:** dedos 12",
          "**Posição 5:** dedos 23",
          "**Posição 6:** dedos 13",
          "**Posição 7:** dedos 123",
        ],
      },
      {
        type: "figure",
        src: "/assets/articles/novo-pirata-trompete/tabela-trompete-bb.png",
        alt: "Tabela de referência para Trompete Bb relacionando posições, cifras, digitação e notas na pauta: 1ª posição, C, digitação 0, Dó; 2ª, B, 2, Si; 3ª, Bb, 1, Si bemol; 4ª, A, 12, Lá; 5ª, Ab, 23, Lá bemol; 6ª, G, 13, Sol; 7ª, F#/Gb, 123, Fá sustenido/Sol bemol.",
        caption: "Tabela de referência para Trompete Bb relacionando posições, cifras, digitação e notas na pauta.",
        size: "text",
      },
    ],
  },
  {
    slug: "novo-site",
    kicker: "Notícias",
    title: "O novo site do Cadern.in está no ar! Monte seu caderninho e bora pra rua!",
    deck: "A plataforma gratuita e colaborativa ganhou interface responsiva, formatação de partituras direto no site e um leitor de caderninhos para acessar de qualquer dispositivo",
    author: "Equipe cadern.in",
    date: "2026-12-01",
    body: [
      {
        type: "figure",
        src: "/assets/articles/novo-site/sopro-no-cortejo.jpg",
        alt: "Músicos de sopro tocando num cortejo, com o caderninho aberto na página 48, “Máscara Negra”, preso aos instrumentos.",
        caption:
          "Mamá na Vaca 2023. Foto: Ricardo Lobato (@riclobato)",
        size: "text",
      },
      {
        type: "paragraph",
        text: "É com muita emoção e calor no coração que anunciamos a publicação do novo site do [cadern.in](https://cadern.in)! Esse é um trabalho que se concretiza através de muitas e muitas mãos, ao longo de muitos e muitos anos. Tudo foi pensado para tornar a vida de quem toca e organiza fanfarras e blocos de rua muito mais fácil.",
      },
      { type: "heading", text: "Afinal, o que é o “caderninho” e o que é o Cadern.in?" },
      {
        type: "paragraph",
        text: "Para quem ainda não conhece esse universo: nas fanfarras e blocos carnavalescos, o caderninho é o pequeno livro de partituras em espiral que os músicos prendem diretamente no instrumento (por meio de um suporte ou gancho) para conseguir tocar no cortejo, sem deixar as folhas voando pela rua.",
      },
      {
        type: "paragraph",
        text: "O Cadern.in é uma plataforma online gratuita e colaborativa voltada justamente para a criação desses caderninhos para fanfarras: lá você encontra partituras, organiza o repertório da sua fanfarra (ou bloco), formata tudo de seu jeito e gera o material pronto para ir para a rua.",
      },
      { type: "heading", text: "Uma história que nasceu na rua (e no improviso!)" },
      {
        type: "paragraph",
        text: "A história do caderninho está diretamente ligada à ocupação política das ruas que transformou o Carnaval de Belo Horizonte. Entre o fim de 2010 e o início de 2011, em meio aos protestos pelo direito à cidade, como a Praia da Estação e os atos do Fora Lacerda, os blocos e fanfarras surgiram como forma de resistência. Nesse cenário, os músicos precisaram inventar um jeito prático de levar dezenas de músicas para tocar sem ensaio, improvisando ganchos de cabide encaixados na espiral de bloquinhos de papel.",
      },
      {
        type: "paragraph",
        text: "Durante anos, o caderninho foi construído a várias mãos, em grupos de internet e vaquinhas entre amigos para imprimir poucas cópias na véspera dos cortejos. E foi dessa necessidade coletiva de formar novos músicos que nasceram marcas registradas, como o famoso “Pirata”, anotações de posição e digitação junto às notas que, desde que surgiram rabiscadas à mão num caderninho de trombone em 2017, permitiram que tanta gente começasse a tocar rápido e ocupasse a rua.",
      },
      {
        type: "paragraph",
        text: "O novo Cadern.in carrega exatamente esse espírito: transformar o esforço de anos de fanfarras, blocos e arranjadores em uma ferramenta aberta para fanfarras de qualquer lugar.",
      },
      { type: "heading", text: "O que há de novo no site?" },
      {
        type: "list",
        items: [
          "**Interface totalmente renovada:** uma nova UI pensada do zero com a experiência do usuário desenhada para deixar a navegação mais fluida e intuitiva.",
          "**Leitor de caderninhos:** você pode abrir qualquer caderninho da biblioteca no celular, no tablet ou no computador. É só escolher o instrumento, clicar ou buscar uma música e tocar — e, se quiser levar no papel, baixar o PDF ali mesmo.",
          "**Formatação completa direto no site:** agora dá para cuidar de toda a preparação das partituras sem sair da plataforma — desde ajustes e correções de layout até incluir os “piratas” para ajudar quem está começando.",
          "**Pedido de revisão de partituras:** ficou na dúvida sobre um arranjo ou escrita? Agora você pode pedir diretamente pelo site para outra pessoa revisar uma partitura.",
          "**Colaboração muito mais fácil:** contribuir com novas músicas, melhorias e edições ficou bem mais simples.",
          "**Novo exportador multiplataforma:** gere seus caderninhos com muito mais praticidade usando o novo exportador, agora disponível para Windows, Mac e Linux.",
          "**Artigos dentro do site:** um espaço novo para compartilhar histórias da cena, novidades do projeto, tutoriais e bastidores das fanfarras.",
        ],
      },
      {
        type: "figure",
        src: "/assets/articles/novo-site/leitor-de-caderninhos.jpg",
        alt: "O leitor de caderninhos num tablet na horizontal: o caderninho Carnaval 2026 aberto para trompete, com a busca no topo e as músicas numeradas em seções amarelas, como Marchinha, Beagá e Axé.",
        caption: "Com o novo leitor você pode acessar e ler partituras direto do site.",
        size: "text",
        bordered: true,
      },
      // Hidden for now; the image stays in public/assets for when it returns.
      // {
      //   type: "figure",
      //   src: "/assets/articles/novo-site/revisao-de-partitura.jpg",
      //   alt: "A partitura de máscara negra para sax alto em revisão: um ponto amarelo numerado marca o compasso 15, e ao lado o painel de comentários mostra o comentário de Bruno sobre aquele trecho, a resposta de Ana Silva e um novo comentário sendo escrito.",
      //   caption: "Na revisão, você comenta direto na partitura e marca o ponto exato do que precisa mudar.",
      //   size: "text",
      //   bordered: true,
      // },
      { type: "heading", text: "Quem está por trás dessa nova fase?" },
      {
        type: "paragraph",
        text: "Esse lançamento só aconteceu graças ao trabalho voluntário e apaixonado de uma equipe que colocou a mão na massa:",
      },
      {
        type: "list",
        items: [
          "**Olívia:** fez todo o design thinking e o desenho da experiência de uso (UX).",
          "**Deep e Gabriel:** fizeram todo o trabalho pesado de implementação, que vai desde a nova UI, a formatação no site (piratas e correção de layout), criação do exportador para Windows, Mac e Linux.",
          "**Emanuel, Xuxa e Alice:** seguraram a bronca nos testes para garantir que tudo chegasse redondo.",
        ],
      },
      {
        type: "paragraph",
        text: "Acesse agora em [cadern.in](https://cadern.in), monte o caderninho da sua fanfarra (ou bloco) e conte pra gente o que achou!",
      },
    ],
  },
  {
    slug: "do-xerox-ao-codigo-aberto",
    kicker: "Na imprensa",
    title: "Do xerox ao código aberto: o cadernin do sopro no Carnaval de BH",
    deck: "Produzido coletivamente desde 2013, o cadernin conecta diferentes gerações dos blocos da cidade",
    author: "Bruna Batista",
    date: "2026-02-22",
    source: {
      name: "Revista Wanda #32",
      url: "https://revistawanda.substack.com/p/wanda-32-cadernin-e-siriara",
    },
    body: [
      {
        type: "figure",
        src: `${IMAGES}/partitura-se-ta-solteira.jpg`,
        alt: "Caderninho aberto na partitura de “Se tá Solteira”.",
        caption:
          "Partitura da canção “Se tá Solteira”, sucesso do rapper belorizontino FBC. Foto: Carlos Hauck (@carloshauck).",
        size: "narrow",
      },
      {
        type: "paragraph",
        text: "No Carnaval, existem dois conceitos de bloco: os abertos e os fechados. Nos blocos fechados, a banda é restrita para quem participou dos ensaios antes do cortejo oficial. Isso significa que você não pode só chegar com seu instrumento. Quem permite essa participação são os blocos abertos, em que qualquer pessoa pode chegar com seu instrumento ou perna de pau e participar do cortejo como parte da banda. Em alguns, pode ser que só a bateria seja aberta, ou somente a ala de sopro, ou a ala das pernas de pau.",
      },
      {
        type: "paragraph",
        text: "Se você frequentou algum bloco aberto em BH, com certeza ouviu alguém gritando um número para o resto da banda e viu que praticamente toda a ala do sopro pegou um caderninho e mudou a página para a partitura daquele número.",
      },
      {
        type: "paragraph",
        text: "Esse é o cadernin, uma produção coletiva que circula há anos na cidade. Ele nasce da insistência de um grupo de músicos, a maioria amadores, que, ano após ano, se recusavam a aceitar que a alegria das ruas dependesse apenas de improviso e memorização. A história remonta a 2013, quando Henrique Stanio (@henrique.stanio) e Ygor Rajão (@ygorrajao) adaptaram um suporte de partitura usando arame de cabide para tocar em um casamento. O “gancho” na espiral do caderno virou padrão.",
      },
      {
        type: "paragraph",
        text: "“O caderninho do carnaval de rua surgiu em 2013”, conta Emanuel Vianna (@emanuelvianna), um dos responsáveis pela produção desde 2020. Antes, tudo era feito de forma artesanal. As partituras eram garimpadas, adaptadas e copiadas como dava. “No começo era isso mesmo: o pessoal conseguia as partituras e ia tirando xerox.”",
      },
      {
        type: "figure",
        src: `${IMAGES}/ensaio-2013.jpg`,
        alt: "Músicos de sopro tocando com o caderninho em um dos primeiros ensaios, em 2013.",
        caption:
          "Um dos primeiros ensaios com o cadernin! Lá em 2013. Foto cedida pela equipe do Cadernin, mas com autoria desconhecida.",
        size: "narrow",
      },
      {
        type: "paragraph",
        text: "O Guto Borges (@gutoborges), Vitor Silva (@jonasaxvitor), Bruna Martins (@brunamartins), João Paulo Prazeres (@prazeresemusica) e Bruno Leão (@brunoschuchleao) ajudavam nesse garimpo e tiravam dinheiro do próprio bolso para imprimir as poucas cópias que chegavam em caixas direto para o bloco do Mamá na Vaca.",
      },
      {
        type: "paragraph",
        text: "Com o tempo, o processo foi se sofisticando, mas nunca deixou de ser trabalhoso. “Todo ano, por mais de dez anos, era uma correria pra fazer esse caderninho. E todo ano a gente pensava: tem um jeito melhor de fazer isso.”",
      },
      { type: "heading", text: "Como o Carnaval, da coletividade" },
      {
        type: "paragraph",
        text: "O projeto sempre teve uma base coletiva. Um grupo que muda, se renova, mas continua segurando a estrutura. “Entra gente, sai gente, e o projeto segue”, resume. As músicas passaram a ser escritas no computador, revisadas com cuidado e adaptadas para diferentes instrumentos.",
      },
      {
        type: "quote",
        text: "Entra gente, sai gente, e o projeto segue.",
        cite: "Emanuel Vianna",
      },
      {
        type: "paragraph",
        text: "Depois veio o chamado “pirata”, uma notação pensada especialmente para os instrumentos de sopro. “É parecido com uma tablatura de violão, só que para trompete e trombone”, explica. Essa inovação ganhou força em 2018, inspirada pela necessidade de músicos como Daniel Mota, que anotavam as posições do instrumento “na munheca” para conseguir tocar o repertório mais rápido. Ainda, foi o Pedro Fonseca (@pedro.h.fs) que descobriu uma ferramenta que auxiliou no processo, um plugin do Musescore, software livre de edição de partituras, que automatizou a escrita do pirata.",
      },
      {
        type: "paragraph",
        text: "A virada acontece a partir de 2020, quando essa inquietação antiga começa a se transformar em ferramenta. “Foi um encontro de malucos que tinham o mesmo sonho”, brinca, ao falar da criação do cadern.in. A ideia do site começou com o Emanuel Vianna, o Gustavo Brunoro, o Gabriel Fonseca e o Daniel Bastos. Depois, foram chegando mais pessoas e hoje são cerca de 10, cada um ajudando onde pode.",
      },
      {
        type: "paragraph",
        text: "A ideia era clara: automatizar o que sempre consumiu tempo e energia demais de menos gente. O site nasce como desdobramento direto do caderninho físico, mas com a ambição de aumentar o alcance e o compartilhamento. Como explicou Guto Borges (@gutoborges), o objetivo era formar uma geração de músicos de rua em vez de apenas contratar quem já sabia tocar.",
      },
      {
        type: "paragraph",
        text: "“O cadern.in ajudou demais na nossa vida”, conta Emanuel. A plataforma passou a cuidar da automação dos piratas, da formatação das partituras, da diagramação dos PDFs, da capa e da distribuição. Hoje, com mais de mil músicas processadas, qualquer pessoa pode montar seu próprio caderno, escolhendo repertório e ordem. Tudo isso de forma aberta: o sistema é software livre e pode ser acessado e aprimorado por quem quiser, [no GitHub](https://github.com/soprodecarnaval/musicoteca).",
      },
      {
        type: "paragraph",
        text: "Mesmo com a tecnologia facilitando os bastidores, o caderninho físico continua sendo central. Distribuído gratuitamente para os músicos, em 2026, a campanha do Sopro de Carnaval (@soprodecarnaval), liderada por Alexandre Planta (@alexandreplanta), mobilizou novamente trabalho voluntário e apoio coletivo para garantir que ele chegasse aos cortejos.",
      },
      {
        type: "paragraph",
        text: "A capa de 2025 foi feita pela Bel Pozes (@bel.studio), em 2026 foi feita pela Maria Thereza (@mariatmorais). A impressão contou com o suporte da Prefeitura de Belo Horizonte, enquanto a encadernação e a logística foram viabilizadas por doações individuais. “O Carnaval de BH é feito de resistência, e a produção do nosso caderninho não é diferente.”",
      },
      {
        type: "figure",
        src: `${IMAGES}/tiragem-2026.jpg`,
        alt: "Pilha de caderninhos impressos com a capa ilustrada de 2026.",
        caption:
          "Parte da tiragem desse ano do cadernin, com capa ilustrada e tudo. Foto: Carlos Hauck (@carloshauck).",
        size: "text",
      },
      {
        type: "paragraph",
        text: "**O cadernin, assim como todo o carnaval de BH, é marcado pela insistência de quem acredita na festa de rua acima de qualquer dificuldade ou impedimento.** “Hoje qualquer pessoa pode ir lá e montar o seu caderninho”, diz Emanuel.",
      },
      {
        type: "paragraph",
        text: "Se precisar, pede pix, faz vaquinha, encontra parcerias. Tudo isso pensando também em manter a ideia viva e facilitar a participação de quem chega agora, mantendo vivo um repertório coletivo e fazendo com que a música circule tão livremente quanto o Carnaval em que está inserida.",
      },
      {
        type: "heading",
        text: "E o que acontece com a versão impressa do cadernin quando chove?",
      },
      {
        type: "figure",
        src: `${IMAGES}/cadernin-na-chuva.jpg`,
        alt: "Caderninho molhado de chuva.",
        caption:
          "Vocês entenderam, né? Foto feita pela musa do trombone, Ale Godinho (@alegodim).",
        size: "narrow",
      },
      {
        type: "paragraph",
        text: "No pré-carnaval de 2026, mesmo enfrentando temporais, o grupo conseguiu rodar uma segunda tiragem e ultrapassar a marca de 600 exemplares distribuídos.",
      },
    ],
  },
];

/** How an article shows in a list: on the home page and under an article. */
export type ArticleCard = {
  title: string;
  summary: string;
  href: string;
  imageUrl?: string;
  /** Width descriptors for `imageUrl`, when variants exist. */
  imageSrcSet?: string;
  /** Shown above the title, with the date, when there is one. */
  kicker?: string;
  date?: string;
};

/** The list of every article. */
export const ARTICLES_PATH = articlesPath();

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "2026-02-22" → "22 de fevereiro de 2026". */
export function formatArticleDate(isoDate: string): string {
  return dateFormat.format(new Date(isoDate));
}

export function articlePath(article: Article): string {
  return articleRoute(article.slug);
}

/** Every article, as cards. */
export const articleCards: ArticleCard[] = articles.map(
  (article) => ({
    title: article.title,
    summary: article.deck ?? "",
    href: articlePath(article),
    imageUrl: article.lead?.src ?? firstImage(article),
    kicker: article.kicker,
    date: article.date,
  }),
);

function firstImage(article: Article): string | undefined {
  for (const block of article.body) {
    if (block.type === "figure") {
      return block.src;
    }
  }
  return undefined;
}

export function findArticle(slug: string | undefined): Article | undefined {
  return articles.find((article) => article.slug === slug);
}
