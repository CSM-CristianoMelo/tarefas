# Tarefas

Controle de tarefas da casa, da Golden Planejados e do Airbnb. App web instalável (PWA) no mesmo formato do Caixa da Família, da Marcenaria e do Airbnb: funciona sem internet e sincroniza pelo Supabase.

O que faz:
- **Tarefas**: descrição, categoria, responsável, data prevista, status e observações. Toque no círculo para concluir (ou reabrir).
- **Filtros**: Abertas, Atrasadas, Próximos 7 dias, Sem data, Concluídas e Todas, mais categoria, responsável, status e busca por texto.
- **Ordenação**: por data prevista, nome, categoria, responsável ou status (no celular, agrupado por seção; no PC, tabela com clique no cabeçalho).
- **Calendário**: mês com as tarefas por data prevista, na cor da categoria; toque no dia para ver e criar tarefas naquele dia.
- **Gráficos**: abertas, atrasadas, próximos 7 dias, concluídas no mês; criadas × concluídas nos últimos 12 meses; tarefas por status, categoria, responsável e prazo. Toque em uma barra para abrir a lista filtrada.
- **Ajustes**: categorias, responsáveis e status (inclui qual status conclui a tarefa e a ordem), quem tem acesso, senha.
- No PC, tecla **N** abre uma nova tarefa.

Arquivos:
- `index.html`, `app.js`: o app
- `sw.js`, `version.json`: guarda o app no aparelho e atualiza sozinho. A cada publicação aumente juntos `APP_VERSION` (app.js), `v` (version.json) e `VERSAO` (sw.js)
- `config.js`: endereço e chave pública do Supabase (mesmo projeto do Caixa da Família)
- `supabase.sql`: tabelas `tar_tarefas`, `tar_config`, `tar_equipe` e regras do banco. Só e-mails da tabela `tar_equipe` veem os dados; o login é o mesmo do Caixa.
