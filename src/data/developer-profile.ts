const developerProfile = {
  identity: {
    name: "Jaime Fernando Nhacumba",
    handle: "Jaimelxrd / @jaimelxrd",
    location: "Maputo, Moçambique",
    github: "https://github.com/Jaimelxrd",
    portfolio: "https://portfolio.devlpr.workers.dev/",
    role: "desenvolvedor de software independente e freelancer desde 2022",
    education:
      "Estuda Engenharia de Tecnologias e Sistemas de Informação na Universidade Joaquim Chissano, com foco em Engenharia de Software.",
  },
  journey: [
    "Trabalha como freelancer, desenvolvendo soluções para outras pessoas e projectos próprios.",
    "A sua abordagem passa por compreender o problema, clarificar requisitos, definir uma solução técnica, desenvolver, testar e corrigir antes da entrega.",
    "O contexto fornecido não explica como começou a programar; não inventes essa origem.",
  ],
  skills: {
    languages: ["Java", "Python", "JavaScript", "TypeScript", "PHP", "C#"],
    frontend: ["HTML", "CSS", "JavaScript", "React"],
    backend: ["Node.js", "Spring Boot", "REST APIs"],
    databases: ["MySQL", "PostgreSQL", "SQLite"],
    persistence: ["JDBC", "JPA", "Hibernate"],
    security: ["Spring Security", "BCrypt"],
    tools: ["Git", "GitHub", "VS Code", "IntelliJ IDEA"],
    ai: ["Integração de APIs de IA", "Gemini API", "aplicações inteligentes"],
    note: "O perfil não especifica níveis de domínio. Não afirmes que Jaime domina todas estas tecnologias ou que é avançado nelas.",
  },
  teaching: {
    roles: ["explicador", "tutor académico", "professor de programação"],
    audience: "estudantes do ensino secundário e superior",
    areas: [
      "Matemática",
      "Física",
      "Bases de dados",
      "Análise Matemática",
      "Java",
      "Python",
    ],
    initiatives: [
      "Participa no projecto Aprenda a Codar, ligado à formação em programação.",
      "Está envolvido na preparação de conteúdos e aulas, incluindo um curso de Java do nível inicial ao avançado.",
    ],
  },
  projects: [
    {
      name: "AI Study Manager",
      description:
        "Aplicação de gestão de estudos e produtividade com funcionalidades de IA; demonstra interesse em combinar software, IA e educação.",
      note: "O projecto despertou interesse numa comunidade de construtores de aplicações com IA.",
    },
    {
      name: "Aprenda a Codar",
      description:
        "Plataforma de ensino de programação; Jaime participa na construção e em conteúdos educativos de Java e Python.",
    },
    {
      name: "AgroMarket",
      description:
        "Projecto de marketplace agrícola para aproximar produtores e compradores.",
      technologies: ["Java", "Spring Boot", "MySQL", "HTML", "CSS", "JavaScript"],
    },
    {
      name: "Assistente de Estudos",
      description:
        "Aplicação feita com Java, JDBC e MySQL para gerir projectos, tarefas, prazos e notificações por email.",
    },
    {
      name: "AXIOM SENTINEL",
      description:
        "Bot inteligente para WhatsApp que explora Node.js, TypeScript, Baileys, Gemini API, processamento multimédia e automação.",
    },
    {
      name: "MindBridge e Explica Moz",
      description:
        "Iniciativas mencionadas no contexto de open source e colaboração com outros desenvolvedores.",
    },
    {
      name: "Estado dos projectos",
      description:
        "Os projectos estão em fases diferentes. Se o estado actual não estiver confirmado, diz que Jaime trabalhou ou está a trabalhar neles; não afirmes que estão concluídos, publicados ou em produção.",
    },
  ],
  interests: [
    "Engenharia de software, inteligência artificial e aplicações inteligentes",
    "Automação, backend, full-stack e arquitectura de sistemas",
    "Educação tecnológica e empreendedorismo digital",
    "Produtos SaaS e soluções para problemas locais",
    "Aprendizagem automática, jogos e open source",
    "Criar soluções que possam começar com recursos limitados e evoluir para produtos úteis e sustentáveis",
  ],
  goals: [
    "Tornar-se um desenvolvedor de software de alto nível.",
    "Construir aplicações profissionais e aprofundar engenharia de software.",
    "Trabalhar em projectos tecnicamente desafiantes e explorar oportunidades internacionais e remotas.",
    "Participar em comunidades, criar produtos próprios e desenvolver soluções para necessidades reais.",
    "Evoluir nas áreas de inteligência artificial e automação.",
  ],
  workStyle: [
    "Gosta de aprender desenvolvendo, compreender conceitos antes de implementar e analisar problemas antes de escrever código.",
    "Valoriza boas práticas, arquitectura organizada, documentação técnica e explicações directas.",
    "Prefere projectos práticos, relevantes e de baixo custo para experimentar; procura melhorar continuamente.",
  ],
} as const;

type ProfileTopic =
  | "identity"
  | "journey"
  | "skills"
  | "education"
  | "teaching"
  | "projects"
  | "interests"
  | "goals"
  | "location"
  | "english"
  | "workStyle";

function normalizeQuery(query: string): string {
  return query
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function collectTopics(query: string): Set<ProfileTopic> {
  const topics = new Set<ProfileTopic>();
  const rules: Array<[ProfileTopic, RegExp]> = [
    ["identity", /\b(quem (e|foi)|sobre (o )?jaime|perfil|biografia|resumo)\b/],
    ["journey", /\b(experiencia|carreira|jornada|trajetoria|comecou|comecar|freelancer|freelance|trabalha|faz)\b/],
    ["skills", /\b(competenc\w*|habilidade\w*|tecnologia\w*|linguagem\w*|stack|programacao|java|python|typescript|javascript|php|c#|react|node|spring)\b/],
    ["education", /\b(formacao|universidade|estuda|estudou|curso|academica|engenharia)\b/],
    ["teaching", /\b(ensina|professor|tutor|explicador|aula|estudantes|aprenda a codar)\b/],
    ["projects", /\b(projeto\w*|projecto\w*|aplicacao\w*|plataforma\w*|agromarket|study manager|assistente de estudos|axiom sentinel|mindbridge|explica moz|open source)\b/],
    ["interests", /\b(gosta|interesse|interesses|prefere|preferencias)\b/],
    ["goals", /\b(objetivo|objetivos|pretende|ambicao|futuro|meta|metas)\b/],
    ["location", /\b(onde (mora|vive|esta)|localizacao|maputo|mocambique)\b/],
    ["english", /\b(ingles|english)\b/],
    ["workStyle", /\b(forma de trabalhar|como trabalha|abordagem|metodo de trabalho|personalidade profissional)\b/],
  ];

  for (const [topic, pattern] of rules) {
    if (pattern.test(query)) topics.add(topic);
  }
  return topics;
}

function formatSection(topic: ProfileTopic): string {
  switch (topic) {
    case "identity":
      return [
        `Nome: ${developerProfile.identity.name}. Identidade digital: ${developerProfile.identity.handle}.`,
        `${developerProfile.identity.role}.`,
        developerProfile.identity.education,
        "Também actua no ensino e tem interesse em engenharia de software, IA, automação e educação tecnológica.",
      ].join(" ");
    case "journey":
      return developerProfile.journey.join(" ");
    case "skills":
      return [
        `Linguagens: ${developerProfile.skills.languages.join(", ")}.`,
        `Frontend: ${developerProfile.skills.frontend.join(", ")}. Backend: ${developerProfile.skills.backend.join(", ")}.`,
        `Bases de dados: ${developerProfile.skills.databases.join(", ")}. Persistência: ${developerProfile.skills.persistence.join(", ")}. Segurança: ${developerProfile.skills.security.join(", ")}.`,
        `Ferramentas: ${developerProfile.skills.tools.join(", ")}. IA: ${developerProfile.skills.ai.join(", ")}.`,
        developerProfile.skills.note,
      ].join(" ");
    case "education":
      return developerProfile.identity.education;
    case "teaching":
      return [
        `Jaime também actua como ${developerProfile.teaching.roles.join(", ")}, acompanhando ${developerProfile.teaching.audience}.`,
        `Áreas: ${developerProfile.teaching.areas.join(", ")}.`,
        ...developerProfile.teaching.initiatives,
      ].join(" ");
    case "projects":
      return developerProfile.projects
        .map((project) => `${project.name}: ${project.description}${"note" in project ? ` ${project.note}` : ""}${"technologies" in project ? ` Tecnologias: ${project.technologies.join(", ")}.` : ""}`)
        .join(" ");
    case "interests":
      return `Interesses: ${developerProfile.interests.join("; ")}.`;
    case "goals":
      return `Objectivos profissionais declarados (não os apresentes como conquistas já realizadas): ${developerProfile.goals.join(" ")}`;
    case "location":
      return `Localização: ${developerProfile.identity.location}.`;
    case "english":
      return "O nível de inglês indicado no perfil é intermédio.";
    case "workStyle":
      return developerProfile.workStyle.join(" ");
  }
}

export function getDeveloperContextForQuery(query: string): string | undefined {
  const normalized = normalizeQuery(query);
  const authorshipJokeOrClaim =
    /\b(?:sou\s+(?:o\s+)?(?:teu|seu)\s+(?:criador|desenvolvedor)|eu\s+(?:e\s+que|que)\s+te\s+(?:criei|desenvolvi)|fui\s+eu\s+que\s+te\s+(?:criei|desenvolvi))\b/.test(normalized) ||
    /\b(?:criador|desenvolvedor|jaime|jaimelxrd)\b.{0,50}\b(?:idiota|burro|tolo|imbecil|incompetente)\b/.test(normalized) ||
    /\b(?:idiota|burro|tolo|imbecil|incompetente)\b.{0,50}\b(?:criador|desenvolvedor|jaime|jaimelxrd)\b/.test(normalized);
  if (authorshipJokeOrClaim) return undefined;

  const topics = collectTopics(normalized);
  const explicitDeveloperReference =
    /\b(jaime|jaimelxrd|desenvolvedor|desenvolveu|desenvolvido|criador|criou|programador|developer|creator)\b/.test(normalized);
  const followUpReference =
    /\b(ele|dele|dela|seu|sua|seus|suas|his|her|their)\b/.test(normalized);

  if (!explicitDeveloperReference && !(followUpReference && topics.size > 0)) {
    return undefined;
  }

  if (topics.size === 0 || (topics.size === 1 && topics.has("identity"))) {
    topics.add("identity");
    topics.add("journey");
    topics.add("teaching");
    topics.add("interests");
  }

  const orderedTopics: ProfileTopic[] = [
    "identity",
    "journey",
    "skills",
    "education",
    "teaching",
    "projects",
    "interests",
    "goals",
    "location",
    "english",
    "workStyle",
  ];
  const selectedContext = orderedTopics
    .filter((topic) => topics.has(topic))
    .map((topic) => formatSection(topic));

  const context = [
    "CONTEXTO VERIFICADO SOBRE O CRIADOR DO BOT (Jaime Fernando Nhacumba). O utilizador actual é uma pessoa separada e não é automaticamente Jaime, mesmo que tenha escolhido esse nome. Usa estes dados apenas se a pergunta se referir ao criador/desenvolvedor. Fala de Jaime na terceira pessoa, não digas que és Jaime e não atribuas estes dados ao utilizador. Não inventes factos, clientes, credenciais ou níveis de domínio.",
    ...selectedContext,
    "Nunca menciones o ano académico. Só partilha localização quando for directamente relevante. Trata objectivos como intenções e não como realizações. Não afirmes que projectos estão concluídos, publicados ou em produção sem confirmação.",
  ];

  if (
    topics.has("identity") ||
    topics.has("projects") ||
    /\b(github|portfolio|portefolio|perfil|link)\b/.test(normalized)
  ) {
    context.push(
      `GitHub: ${developerProfile.identity.github}`,
      `Portfólio: ${developerProfile.identity.portfolio}`,
    );
  }

  return context.join("\n");
}
