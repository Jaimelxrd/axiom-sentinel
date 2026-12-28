# Supabase

As migrações desta pasta mantêm o esquema do AXIOM SENTINEL. A migration `20261227120000_expand_owner_control_panel.sql` acrescenta atividade agregada diária, contagem de utilizações concluídas/falhadas, estado de bloqueio de utilizadores, interruptores de funcionalidades, eventos administrativos e configuração de alertas. Não guarda conteúdo das mensagens.

Antes de aplicar uma migration ligada ao projeto:

```powershell
npx.cmd supabase db push --linked --dry-run
```

Depois de rever a lista e o SQL, aplicar com:

```powershell
npx.cmd supabase db push --linked
```

O painel `!admin` exige que `OWNER_JID` contenha o JID WhatsApp canónico do proprietário. Sem essa configuração, todos os comandos administrativos permanecem bloqueados.

## Comandos administrativos

- `!admin` — resumo
- `!admin status` / `!admin services` — saúde e métricas observadas
- `!admin users` — registos, atividade e mensagens
- `!admin features` — disponibilidade, usos e falhas
- `!admin user <JID>` — perfil e utilização de um utilizador
- `!admin blocked` — utilizadores bloqueados
- `!admin block <JID> [motivo]` e `!admin unblock <JID>` — pedem confirmação via `!admin confirm`
- `!admin feature <chave> on|off` e `!admin alerts on|off` — pedem confirmação
- `!admin errors`, `!admin logs`, `!admin alerts`, `!admin help`

As métricas de mensagens começam quando esta migration e a versão instrumentada estiverem ativas. Latências e contagens de chamadas de serviços são métricas observadas desde o arranque atual do processo; não representam histórico anterior.

## Editar tarefas e lembretes

- `!editar-tarefa <ID> | nova descrição` altera uma tarefa pendente do próprio utilizador.
- `!editar-lembrete <ID> | amanhã às 10h de nova descrição` altera a mensagem e o próximo horário de um lembrete pendente do próprio utilizador.

As operações incluem sempre o JID remetente e o estado `pending` no filtro da actualização. Não é necessária uma nova migration para estas edições.
