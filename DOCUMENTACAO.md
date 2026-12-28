# Documentação Técnica e Plano de Desenvolvimento
## Bot Inteligente para WhatsApp

**Tecnologias:** Node.js, TypeScript, Baileys, Gemini API, Supabase, FFmpeg e yt-dlp.

**Objectivo:** Desenvolver um assistente automatizado para WhatsApp, com funcionalidades de comunicação, inteligência artificial e processamento de conteúdos multimédia.

---

# 1. Visão geral do projecto

O projecto consiste no desenvolvimento de um bot para WhatsApp capaz de receber mensagens, interpretar solicitações e responder automaticamente.

O desenvolvimento será realizado com Node.js e TypeScript, utilizando a biblioteca Baileys para estabelecer a comunicação com o WhatsApp.

O sistema terá uma arquitectura modular, permitindo adicionar novas funcionalidades sem comprometer as funcionalidades existentes.

O desenvolvimento será feito progressivamente, começando pela comunicação básica com o WhatsApp e evoluindo para funcionalidades mais avançadas.

# 2. Objectivos de aprendizagem

Durante o desenvolvimento, pretende-se aprender:

- Configuração e utilização do Node.js.
- Desenvolvimento backend com TypeScript.
- Programação assíncrona com Promises e async/await.
- Utilização de bibliotecas externas e APIs.
- Gestão de eventos e processamento de mensagens.
- Organização de projectos com arquitectura modular.
- Gestão de variáveis de ambiente e credenciais.
- Integração de serviços de inteligência artificial.
- Persistência de dados.
- Processamento de ficheiros multimédia.
- Testes e depuração de aplicações.
- Versionamento com Git e GitHub.
- Publicação de aplicações na nuvem.

# 3. Arquitectura tecnológica

| Componente | Tecnologia | Responsabilidade |
|---|---|---|
| Runtime | Node.js | Executar a aplicação. |
| Linguagem | TypeScript | Implementar a lógica do sistema. |
| WhatsApp | Baileys | Receber e enviar mensagens. |
| Inteligência artificial | Gemini API | Classificar pedidos de navegação e responder durante o modo de conversa. |
| Base de dados | Supabase | Armazenar dados persistentes. |
| Processamento multimédia | FFmpeg | Processar áudio e vídeo. |
| Downloads | yt-dlp | Fazer downloads de conteúdos suportados e autorizados. |
| Backend hosting | Render | Hospedar a aplicação. |
| Infraestrutura complementar | Cloudflare | Serviços complementares, como DNS e armazenamento, quando necessários. |
| Versionamento | Git e GitHub | Controlar alterações e versões. |

**Nota sobre a infraestrutura:** Baileys utiliza uma ligação persistente ao WhatsApp. O backend deverá ser executado num ambiente compatível com processos Node.js de longa duração. O Cloudflare Workers não deverá ser utilizado como substituto directo desse processo. No Render, será necessário verificar as condições do plano gratuito e garantir a persistência segura da sessão.

# 4. Arquitectura lógica

O funcionamento geral será:

1. O utilizador envia uma mensagem pelo WhatsApp.
2. Baileys recebe o evento da mensagem.
3. O backend processa e valida a mensagem.
4. O sistema identifica o tipo de solicitação.
5. A solicitação é encaminhada para o módulo correspondente.
6. O módulo executa a operação necessária.
7. O resultado é devolvido ao módulo de comunicação.
8. Baileys envia a resposta ao utilizador.

A arquitectura deverá separar a comunicação, o processamento de mensagens, os serviços externos e a persistência de dados.

# 5. Requisitos funcionais

## RF01 — Conexão com WhatsApp
O sistema deve permitir estabelecer uma conexão com uma conta WhatsApp através de autenticação por QR Code.

## RF02 — Recepção de mensagens
O sistema deve receber mensagens enviadas pelos utilizadores e identificar o remetente e o conteúdo.

## RF03 — Resposta automática
O sistema deve conseguir responder automaticamente às mensagens recebidas.

## RF04 — Identificação de comandos
O sistema deverá reconhecer comandos e encaminhar cada solicitação para a funcionalidade correspondente.

## RF05 — Integração com inteligência artificial
O sistema deverá utilizar a Gemini API para interpretar mensagens e gerar respostas.

## RF06 — Processamento de multimédia
O sistema deverá permitir adicionar funcionalidades de processamento de áudio e vídeo utilizando FFmpeg.

## RF07 — Downloads
O sistema poderá disponibilizar downloads de conteúdos suportados através do yt-dlp, respeitando direitos de autor, permissões e termos das plataformas.

## RF08 — Persistência de dados
O sistema deverá permitir armazenar informações necessárias, como configurações, histórico e preferências, utilizando Supabase quando essa necessidade estiver definida.

## RF09 — Tratamento de erros
O sistema deverá identificar erros de conexão, processamento, APIs e operações externas, evitando que uma falha interrompa toda a aplicação.

## Experiência conversacional

O bot mantém três modos por utilizador/conversa: **navegação**, **conversa com IA** e **funcionalidade activa**. O estado e a operação pendente são persistidos e associados ao JID do remetente; em grupos, cada participante mantém contexto independente.

As respostas de texto são apresentadas dentro da moldura visual do AXIOM SENTINEL e terminam com instruções para voltar ao menu (`!menu`) ou sair da conversa com IA (`!sair`). O menu principal mantém a mesma orientação de navegação.

- No modo de navegação, números, botões e comandos conhecidos são tratados localmente, sem chamada à Gemini.
- Texto livre no modo de navegação pode ser classificado pela Gemini para identificar uma funcionalidade ou dar feedback cordial quando a intenção não for clara.
- Conversa livre activa o modo IA. As mensagens seguintes recebem respostas da Gemini e mantêm o contexto, até `!sair`.
- `!ajuda` apresenta instruções e a autoria discreta; jogos ainda não são anunciados como disponíveis.
- Quando perguntarem quem desenvolveu o bot, a IA identifica Jaimelxrd como criador e partilha o perfil `https://github.com/Jaimelxrd`, sem acrescentar factos biográficos não fornecidos.
- O contexto profissional do criador fica centralizado em `src/data/developer-profile.ts`; o Gemini recebe apenas as secções relevantes quando a mensagem se refere ao criador, reduzindo contexto desnecessário.
- A identidade do criador é separada da identidade do utilizador. O nome de apresentação não autentica o proprietário, e perguntas sobre a identidade do próprio utilizador usam apenas dados do seu perfil individual.
- Perguntas directas sobre a identidade do bot e do criador recebem respostas locais determinísticas. O nome de apresentação não é incluído no prompt Gemini; a política de separação de identidades é incluída em cada chamada de texto.
- O projecto ainda não tem autenticação de proprietário por JID nem funcionalidades administrativas; um nome ou alegação no chat não concede privilégios.
- `!menu` e `!ajuda` apresentam navegação ou instruções sem terminar o modo IA.
- A opção de transcrição guarda a operação pendente `transcribe_audio`. O bot aguarda uma nota de voz; `!cancelar` limpa essa espera.
- O menu oculta downloads enquanto yt-dlp e FFmpeg não estiverem instalados. Figurinhas usam `sharp`; notas de voz usam Gemini.

# 6. Requisitos não funcionais

- **Manutenibilidade:** código organizado em módulos independentes.
- **Segurança:** credenciais guardadas em variáveis de ambiente.
- **Desempenho:** processamento eficiente de mensagens.
- **Disponibilidade:** capacidade de recuperar a conexão após interrupções.
- **Escalabilidade:** possibilidade de adicionar funcionalidades.
- **Testabilidade:** funcionalidades com lógica independente devem possuir testes.
- **Confiabilidade:** evitar respostas duplicadas e processamento repetido de mensagens.
- **Privacidade:** proteger sessões, mensagens e informações dos utilizadores.

# 7. Estrutura inicial do projecto

A estrutura deverá evoluir de acordo com as necessidades reais:

```text
whatsapp-bot/
│
├── src/
│   ├── config/
│   │   └── environment.ts
│   │
│   ├── connection/
│   │   └── whatsapp.connection.ts
│   │
│   ├── handlers/
│   │   └── message.handler.ts
│   │
│   ├── services/
│   │   ├── ai.service.ts
│   │   ├── media.service.ts
│   │   └── download.service.ts
│   │
│   ├── commands/
│   │   └── command.handler.ts
│   │
│   ├── database/
│   │   └── database.service.ts
│   │
│   ├── utils/
│   │
│   └── index.ts
│
├── tests/
│
├── .env.example
├── .gitignore
├── package.json
├── tsconfig.json
└── README.md
```

A estrutura é uma proposta inicial. Os módulos só deverão ser criados quando forem necessários.

# 8. Plano de implementação

## Fase 1 — Preparação do ambiente

**Objectivo:** compreender e configurar o ambiente de desenvolvimento.

Actividades:

1. Verificar a instalação do Node.js e npm.
2. Criar a pasta do projecto.
3. Inicializar o projecto com npm.
4. Instalar e configurar TypeScript.
5. Configurar o ambiente de execução e compilação.
6. Compreender os ficheiros package.json e tsconfig.json.
7. Criar o repositório no GitHub.
8. Configurar o .gitignore e o .env.example.

**Critério de conclusão:** executar uma aplicação TypeScript simples através do Node.js.

**Conhecimentos a dominar:** Node.js, npm, TypeScript, módulos, configuração e Git.

## Fase 2 — Integração com WhatsApp

**Objectivo:** estabelecer uma ligação funcional entre o bot e o WhatsApp.

Actividades:

1. Estudar o funcionamento da biblioteca Baileys.
2. Instalar e configurar a biblioteca.
3. Implementar o processo de autenticação.
4. Gerar e apresentar o QR Code.
5. Estabelecer a conexão.
6. Implementar eventos de conexão.
7. Tratar desconexões e tentativas de reconexão.
8. Gerir a sessão de forma segura.

**Critério de conclusão:** conseguir conectar a conta WhatsApp ao bot sem precisar de repetir a autenticação sempre que a aplicação reiniciar, desde que a sessão continue válida.

**Conhecimentos a dominar:** eventos, WebSockets, autenticação, gestão de sessões e programação assíncrona.

## Fase 3 — Recepção e envio de mensagens

**Objectivo:** desenvolver o mecanismo básico de comunicação.

Actividades:

1. Identificar os eventos de mensagens recebidas.
2. Extrair o conteúdo das mensagens.
3. Identificar o remetente.
4. Diferenciar mensagens de texto de outros tipos.
5. Criar um módulo responsável pelo processamento.
6. Implementar respostas automáticas.
7. Implementar tratamento de mensagens duplicadas.
8. Testar comunicação entre diferentes contas.

**Critério de conclusão:** enviar uma mensagem ao bot e receber uma resposta automática.

**Conhecimentos a dominar:** estruturas de dados, eventos, funções, condicionais, tratamento de erros e processamento de mensagens.

## Fase 4 — Sistema de comandos

**Objectivo:** organizar as funcionalidades do bot através de comandos.

Actividades:

1. Definir o padrão de identificação dos comandos.
2. Criar um mecanismo de reconhecimento.
3. Separar cada funcionalidade num módulo.
4. Criar respostas para comandos inválidos.
5. Implementar mensagens de ajuda.
6. Evitar que erros num comando afectem os restantes.

**Critério de conclusão:** o bot consegue identificar diferentes comandos e executar a operação correspondente.

## Fase 5 — Integração com Gemini

**Objectivo:** adicionar capacidade de interpretação e geração de respostas inteligentes.

Actividades:

1. Estudar a API Gemini.
2. Criar uma chave de API.
3. Guardar a chave nas variáveis de ambiente.
4. Criar um serviço independente para comunicação com a API.
5. Enviar mensagens para o modelo.
6. Processar e devolver as respostas.
7. Tratar limites de utilização e erros.
8. Definir limites de tamanho e frequência das solicitações.

**Critério de conclusão:** o utilizador consegue conversar com o bot utilizando inteligência artificial.

## Fase 6 — Base de dados

**Objectivo:** permitir que o bot mantenha informações persistentes.

Actividades:

1. Estudar a integração com Supabase.
2. Definir quais informações precisam de ser armazenadas.
3. Criar as tabelas necessárias.
4. Implementar a conexão.
5. Criar operações de leitura e escrita.
6. Implementar tratamento de falhas.
7. Testar a persistência dos dados.

**Critério de conclusão:** o sistema consegue armazenar e recuperar informações mesmo depois de reiniciar.

## Fase 7 — Processamento multimédia

**Objectivo:** permitir trabalhar com ficheiros de áudio e vídeo.

Actividades:

1. Estudar os formatos suportados.
2. Instalar e configurar FFmpeg.
3. Implementar processamento de ficheiros.
4. Tratar erros de formatos incompatíveis.
5. Implementar controlo de tamanho dos ficheiros.
6. Testar as operações com conteúdos autorizados.

**Critério de conclusão:** o bot consegue executar operações multimédia definidas e devolver os resultados.

## Fase 8 — Funcionalidades de download

**Objectivo:** permitir downloads de conteúdos suportados.

Actividades:

1. Estudar o funcionamento do yt-dlp.
2. Integrar o utilitário com o backend.
3. Validar os endereços recebidos.
4. Implementar downloads.
5. Controlar tamanho e duração dos ficheiros.
6. Implementar tratamento de erros.
7. Integrar FFmpeg quando necessário.
8. Respeitar direitos de autor e restrições das plataformas.

**Critério de conclusão:** o bot consegue processar uma solicitação de download válida.

## Fase 9 — Testes e qualidade

Actividades:

1. Criar testes unitários para os serviços.
2. Testar o processamento de mensagens.
3. Testar a integração com Gemini.
4. Testar falhas de conexão.
5. Testar mensagens inválidas.
6. Testar reconexões.
7. Verificar segurança das credenciais.
8. Corrigir erros identificados.

**Critério de conclusão:** as principais funcionalidades passam pelos testes definidos.

## Fase 10 — Deploy

**Objectivo:** disponibilizar o bot num ambiente de produção.

Actividades:

1. Preparar a configuração de produção.
2. Escolher um serviço de hospedagem compatível.
3. Configurar variáveis de ambiente.
4. Configurar armazenamento persistente para a sessão.
5. Publicar a aplicação.
6. Verificar os logs.
7. Testar a conexão em produção.
8. Testar recuperação após reinicialização.

**Critério de conclusão:** o bot permanece operacional no ambiente de produção dentro dos limites do plano de hospedagem.

# 9. Metodologia de desenvolvimento com Codex

O Codex será utilizado como assistente de programação, não como substituto do processo de aprendizagem.

O desenvolvimento deverá seguir este ciclo:

1. **Estudar:** pedir ao Codex para explicar o conceito necessário.
2. **Planear:** solicitar uma proposta de implementação.
3. **Analisar:** compreender a solução e as decisões técnicas.
4. **Autorizar:** aprovar a implementação antes de alterações nos ficheiros.
5. **Implementar:** desenvolver uma funcionalidade de cada vez.
6. **Testar:** executar e analisar os resultados.
7. **Rever:** pedir uma explicação do código implementado.
8. **Registar:** fazer commits com mensagens claras.

## Regras obrigatórias para o Codex

- Não implementar várias fases simultaneamente.
- Não criar funcionalidades que ainda não foram solicitadas.
- Não criar, alterar ou eliminar ficheiros sem autorização prévia.
- Antes de implementar, explicar o que será feito.
- Explicar o propósito de cada ficheiro criado.
- Não utilizar bibliotecas sem justificar a sua necessidade.
- Não esconder erros com soluções improvisadas.
- Não utilizar código complexo sem explicar o seu funcionamento.
- Priorizar soluções simples, legíveis e manuteníveis.
- Executar testes depois de cada implementação relevante.
- Não avançar para a fase seguinte sem validar a actual.
- Explicar os conceitos técnicos envolvidos.

# 10. Gestão de versões

O projecto deverá utilizar Git e GitHub.

Cada funcionalidade deverá ser desenvolvida numa branch apropriada, com commits pequenos e descritivos.

Exemplos:

- `feat/whatsapp-connection`
- `feat/message-handler`
- `feat/automatic-replies`
- `feat/gemini-integration`
- `feat/media-processing`

As alterações deverão ser revistas e integradas na branch principal através de Pull Requests, quando aplicável.

# 11. Segurança e limitações

- Nunca publicar chaves de API ou credenciais no GitHub.
- Proteger os dados de autenticação do WhatsApp.
- Não armazenar sessões em locais temporários sem persistência garantida.
- Implementar limites para evitar abuso de funcionalidades.
- Tratar mensagens e ficheiros recebidos como dados não confiáveis.
- Não processar ficheiros sem validar tamanho e formato.
- Verificar os termos de utilização do WhatsApp e os riscos de utilização de bibliotecas não oficiais.

**Atenção:** Baileys é uma integração não oficial com WhatsApp. A sua utilização pode envolver alterações de compatibilidade e risco de restrições à conta. Não existe garantia de funcionamento permanente.

# 12. Primeira versão funcional (MVP)

A primeira versão deverá conter apenas:

- Conexão com WhatsApp.
- Autenticação por QR Code.
- Recepção de mensagens.
- Identificação do remetente.
- Respostas automáticas.
- Tratamento básico de erros.
- Reconexão e gestão de sessão.

Gemini, Supabase, FFmpeg e yt-dlp serão adicionados depois de o MVP estar funcional.

# 13. Critérios gerais de sucesso

O projecto será considerado concluído quando:

- O bot conseguir conectar-se ao WhatsApp.
- Conseguir receber e responder mensagens.
- Conseguir identificar e executar comandos.
- Conseguir utilizar Gemini para responder a solicitações.
- Conseguir armazenar dados necessários.
- Conseguir executar as funcionalidades multimédia implementadas.
- Possuir testes para os principais módulos.
- Estiver publicado num ambiente compatível.
- Possuir documentação técnica e instruções de instalação.

---

**Princípio de desenvolvimento:** cada funcionalidade deve ser compreendida, implementada, testada e validada antes de avançar. O objectivo não é apenas construir um bot, mas aprender a desenvolver uma aplicação backend real utilizando TypeScript e ferramentas modernas.

# Expansao multifuncional (2026-12-26)

## Menu e comandos

O menu principal tem quatro áreas: Inteligência, Multimédia, Ferramentas e Conta. Abre-as com !menu ai, !menu media, !menu tools e !menu account. A Conta contém !perfil, !status e !ping. O menu principal não inclui detalhes técnicos nem assinatura de autoria; a autoria discreta aparece apenas em !ajuda.

Comandos globais: !menu, !ajuda, !cancelar, !sair, !status, !ping e !perfil. !menu regressa a NAVIGATION e limpa a seleccao actual; !sair termina AI_CHAT ou FEATURE_ACTIVE e regressa a NAVIGATION. Os numeros so sao interpretados no submenu guardado em current_menu. Dentro de FEATURE_ACTIVE, qualquer numero e entrada da funcionalidade.

A conversa livre requer !conversar ou a opcao 1 do submenu !menu ai.

## Maquina de estados e isolamento

Cada conversa directa e cada participante de grupo possui estado proprio. NAVIGATION conserva o submenu actual, mas nao encaminha texto livre para o Gemini. A seleccao numerica ou interactiva de uma funcao grava FEATURE_ACTIVE e o identificador exacto em pending_action. O dispatcher chama handlers independentes em src/handlers/feature.handler.ts para calculadora, tarefas, lembretes, traducao, resumo, pesquisa, programacao, audio, stickers e video. Entradas invalidas recebem instrucao especifica e preservam o estado.

AI_CHAT e o unico estado encaminhado para chatWithAI. Funcoes especializadas podem usar servicos de IA estritamente para traduzir, resumir, pesquisar ou apoiar programacao; nao podem responder livremente nem trocar de funcao. A fila serializa mensagens por JID remetente.

## Funcionalidades e estado real

- Gemini: conversa persistente por utilizador/conversa; transcricao de audio; resumo de texto, traducao e ajuda de programacao; pesquisa Google Search com citacoes via Gemini. A pesquisa externa nao foi testada nesta validacao local. O bot nao guarda o historico de mensagens WhatsApp, portanto nao promete resumir uma conversa que nao tenha recebido como texto.
- Calculadora: parser aritmetico proprio, sem eval, com percentagens, descontos, raizes, parenteses e limites numericos.
- Figurinhas: conversao de imagem para WebP 512x512 por sharp, limite de entrada 20 MB e saida 1 MB.
- Downloads: so aparecem quando yt-dlp e FFmpeg podem executar. Aceita HTTPS em YouTube, Vimeo e TikTok; sem cookies, playlists, sessao privada ou paywall; limite de 10 minutos e 50 MiB. Estes binarios nao existem no ambiente local auditado, por isso a opcao esta oculta.
- Tarefas e lembretes: os fluxos interactivos persistem a etapa por utilizador. Tarefas têm título, prioridade, descrição e prazo opcional; incluem listas seleccionáveis, detalhe, pesquisa, edição confirmada, conclusão e eliminação lógica. Lembretes podem ser livres ou associados a tarefas, são filtráveis e suportam detalhe, edição e eliminação confirmadas. Concluir/eliminar uma tarefa cancela notificações futuras associadas; mudar o prazo recalcula apenas lembretes automáticos.
- Owner Control: exige correspondencia exacta com OWNER_JID; mostra contagens agregadas e diagnostico sem dados individuais. Reinicio remoto nao e suportado.
- Perfil: mostra nome/data e contagens pessoais quando o esquema esta activo. Preferencias e historico detalhado nao estao implementados.

## Variaveis de ambiente novas

OWNER_JID define o JID canonico exacto do proprietario; YTDLP_PATH e FFMPEG_PATH definem caminhos opcionais; DEFAULT_TIMEZONE define o fuso IANA (por omissao Africa/Maputo). As variaveis Gemini e Supabase existentes mantem-se. Nunca copiar credenciais para .env.example.

## Migracao e deploy


As migrações versionadas em `supabase/migrations/` até `20261227120000_expand_owner_control_panel.sql` foram aplicadas ao projecto Supabase de produção. A reorganização de produtividade acrescenta uma migração aditiva local (`20261228140000_reorganize_productivity_flows.sql`) para campos de tarefa/lembrete, fluxo persistido, histórico de entrega e funções transaccionais do agendador. Esta última ainda precisa de dry-run, revisão e aplicação no projecto antes de activar a nova versão do bot.

O scheduler consulta o Supabase a cada 30 segundos e reclama os avisos de forma atómica, com histórico, tentativas controladas e recuperação de reclamações expiradas. A operação evita envios concorrentes; uma falha de processo exactamente entre o envio WhatsApp e a confirmação Supabase ainda pode causar repetição. Se o processo estiver desligado, os avisos atrasam até reiniciar. Baileys grava a sessão em auth_info_baileys, logo o deploy precisa de armazenamento persistente ou estratégia segura de credenciais. Não foi encontrada configuração de deploy concreta neste repositório.

## Validar localmente

```powershell
npm.cmd test
npm.cmd start
```

Os testes usam Node test runner e nao fazem chamadas pagas a Gemini ou Supabase. Antes de usar tarefas/lembretes, aplicar a migracao num ambiente revisto; antes de usar downloads, instalar yt-dlp e FFmpeg.
