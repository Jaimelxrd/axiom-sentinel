# Supabase

As migrações desta pasta mantêm o esquema do AXIOM SENTINEL. A migration `20261227120000_expand_owner_control_panel.sql` acrescenta atividade agregada diária, contagem de utilizações concluídas/falhadas, estado de bloqueio de utilizadores, interruptores de funcionalidades, eventos administrativos e configuração de alertas. Não guarda conteúdo das mensagens.

A migration `20261228140000_reorganize_productivity_flows.sql` é aditiva e ainda precisa de revisão/dry-run antes de produção. Preenche títulos antigos a partir das descrições/mensagens existentes, acrescenta prioridades, prazos, associação e estado de entrega, e cria funções RPC para conclusão de tarefas e reclamação/entrega de lembretes. Não elimina os registos actuais.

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

As notificações são reclamadas com `FOR UPDATE SKIP LOCKED`, leases e histórico de tentativas. Isto impede duas instâncias de reclamarem o mesmo aviso ao mesmo tempo. Como o WhatsApp e o Supabase não partilham uma transacção, um reinício depois do WhatsApp aceitar o envio mas antes de gravar a confirmação pode resultar numa nova tentativa.

## Fluxos de produtividade

Selecciona **Ferramentas → Gestão de tarefas** ou **Ferramentas → Lembretes**. Os fluxos numerados e as etapas em curso são persistidos por JID. Criações, edições, conclusão e eliminação pedem confirmação. A eliminação de tarefas/lembretes é lógica para preservar histórico; os lembretes de tarefas mantêm uma chave composta com o JID do dono da tarefa.
