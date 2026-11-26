# Plataforma BI

Ferramenta web para publicar painéis de indicadores (estilo Power BI), com dados do SQL Server atualizados por tarefas agendadas, acesso por grupos de usuários e menu **Grupo › Subgrupo › Painel**.

Este pacote entrega as **Fases 0 a 5** do plano do projeto:

| Fase | Entrega |
| --- | --- |
| 0 | Estrutura do projeto e Docker |
| 1 | Login, aparência e tema claro/escuro |
| 2 | Usuários, grupos de acesso, menu e permissões |
| 3 | Perfis, e-mail obrigatório, subgrupos aninhados, conexões SQL Server, catálogo de ações e tarefas agendadas |
| 4 | Painéis com gráficos (Chart.js), montador em grade, filtros e Console SQL (com os ajustes de destaques, filtros por visual, aparência e tela cheia) |
| 5 | Login com Google e análises pessoais montadas com IA a partir de cubos |

| Camada | Tecnologia |
| --- | --- |
| Frontend | React 19 + Vite + TypeScript, CoreUI PRO 5, React Router, Chart.js 4, react-grid-layout, CodeMirror (editor de SQL) |
| Backend | Node.js 22 + TypeScript, Fastify 5, `pg`, `mssql`, Zod, `jose` (login Google) |
| IA | Claude (API da Anthropic), opcional |
| Bancos | PostgreSQL 16: `bi` (cadastros da ferramenta) e `bi_dados` (dados carregados pelas tarefas) |
| Origem dos dados | SQL Server (somente leitura) |
| Empacotamento | Docker + docker-compose (API, PostgreSQL e front em Nginx) |

![Painel](docs/telas/painel.png)

---

## Perfis de acesso

| Perfil | Painéis | Análises com IA | Administração (usuários, grupos, menu, aparência) | Montar painéis | Tarefas | SQL: ações, conexões, consultas, filtros, cubos, Console |
| --- | --- | --- | --- | --- | --- | --- |
| **Usuário** | Os liberados para os seus grupos | Nos cubos liberados para os seus grupos | Não | Não | Não | Não |
| **Gestor** | Todos | Todos os cubos; vê o uso da IA | Sim | Sim, com as consultas prontas | Acompanha, executa, para, ativa/desativa | Não |
| **Desenvolvedor** | Todos | Todos os cubos | Sim | Sim | Tudo, incluindo agenda e parâmetros | Sim |

- O perfil é conferido no servidor a cada requisição, então uma mudança de perfil vale na hora.
- Somente um Desenvolvedor cria, altera, redefine a senha ou exclui contas de Desenvolvedor. Assim, um Gestor não consegue chegar ao SQL por um atalho.
- Sempre sobra pelo menos um Desenvolvedor ativo.

---

## O que já funciona

**Login e conta**
- Usuário e senha. Bloqueio de 15 min após 5 tentativas erradas e limite de 10 tentativas por minuto por IP.
- Sessão de 15 min renovada por cookie `httpOnly`. Recarregar a página mantém a sessão. Quanto tempo ela dura é definido por usuário (veja **Expiração da sessão**).
- No primeiro acesso, a troca de senha é obrigatória.
- **E-mail obrigatório.** Cadastros antigos sem e-mail informam o e-mail no próximo login, antes de usar o sistema.

**Aparência e tema:** nome, logo, imagem de fundo, cores, disposição do login, tema padrão e pré-visualização ao vivo. Cada pessoa escolhe tema claro ou escuro.

**Usuários, grupos e menu**
- Usuários com perfil, grupos de acesso, situação e último acesso. Redefinir senha gera uma senha temporária.
- **Expiração da sessão** (no cadastro do usuário, seção Sessão):
  - **Encerrar a sessão à meia-noite:** a sessão termina às 0h (fuso de `FUSO_AGENDA`, padrão Brasília), mesmo em uso.
  - **Encerrar após X horas sem uso** (1 a 720): a sessão termina depois desse tempo sem a pessoa clicar, digitar ou rolar a tela. Atualizações automáticas (painel em tela cheia, listas de tarefas e execuções, Console) não contam como uso.
  - As duas marcadas: vale a que acontecer primeiro.
  - **Nenhuma marcada: a sessão não expira**, indicado para as telas de torre de controle. A lista de usuários marca esses casos com "Sessão sem expirar".
  - Ao expirar, a pessoa volta para o login com o motivo ("encerrada à meia-noite" ou "por inatividade"). Quem garante é o servidor: o token de acesso nunca passa do fim da sessão.
  - Usuários que já existiam ficam com 168 horas (7 dias) sem uso, o mesmo comportamento de antes. Usuário novo começa com 8 horas sem uso.
- Grupos de acesso reúnem pessoas e os painéis liberados para elas.
- O menu tem Grupo › Subgrupo › Painel, com **até 3 níveis de subgrupo**. Mover um subgrupo leva junto tudo o que está dentro dele.
- O menu lateral e o Início mostram só o que cada pessoa pode ver. Abrir pela URL um painel não liberado é bloqueado no servidor.

**Atualização de dados**
- **Conexões:** SQL Server com senha criptografada (AES-256-GCM) e botão "Testar conexão". As mensagens de erro dizem se o problema é rede, login ou certificado.
- **Ações:** catálogo reaproveitável entre tarefas. Cada ação tem:
  - o SELECT executado na origem e o comando de limpeza executado no `bi_dados`;
  - a tabela de destino e o tempo máximo de execução.
- **Recursos do editor de ações:**
  - Destaque de sintaxe.
  - Conversão automática de `$[PARAM]` e `'$[PARAM]'` para `@PARAM`.
  - Botão **Validar colunas**: compara as colunas do SELECT com a tabela, sem executar a consulta.
  - Criação automática da tabela de destino na primeira carga, com os tipos convertidos do SQL Server.
- **Tarefas**
  - Grupos de tarefas e ações em ordem (10, 20, 30…).
  - Regra para quando uma ação dá erro (continuar ou parar a tarefa) e número de tentativas.
- **Agenda:** várias linhas por tarefa. Em cada linha, dias da semana *ou* dias do mês, meses, horas e minutos de 5 em 5, com atalhos como "Dias úteis", "Comercial (07h a 18h)" e "A cada 15 min".
- **Parâmetros:** valor padrão e valor diferente por linha de agenda. Podem ser fixos ou uma expressão calculada no SQL Server a cada execução (o antigo `EXEC=`). O botão "Calcular agora" mostra os valores sem carregar dados.
- **Execução**
  - Uma tarefa por vez, numa fila. Botões "Executar agora" e "Parar".
  - Na aba **Ações** da tarefa, cada ação tem dois botões (Gestor e Desenvolvedor):
    - **Executar** (▷) roda só aquela ação, com os parâmetros da tarefa e sem as outras ações. Na lista de execuções ela aparece como "Só a ação X".
    - **Log** mostra as últimas 30 vezes que a ação rodou na tarefa (inteira ou sozinha), com a situação, as linhas excluídas e inseridas, a duração e as linhas do log daquela ação.
  - Histórico com o log completo de cada execução: parâmetros usados, linhas excluídas e inseridas por ação, duração e erros.
- **Regras de segurança da carga**
  - **Transação:** limpeza e carga acontecem juntas. Se algo falhar, nada muda na tabela, e os painéis nunca ficam com dados pela metade.
  - **Sem comando de limpeza,** a carga substitui todo o conteúdo da tabela, sem duplicar.
  - **Servidor sem resposta:** a ferramenta tenta de novo até o limite da tarefa (padrão: 5 vezes ou 15 minutos). Depois disso, registra no log qual servidor não respondeu.
  - **Tempo máximo estourado:** a ação é interrompida e o log registra "Tempo de execução excedido".
  - **Ferramenta fora do ar no horário agendado:** se ela voltar dentro do prazo, a tarefa roda com atraso. Fora do prazo, o log registra "Não executada".
  - **Disparo repetido:** se a tarefa ainda estiver na fila ou rodando no próximo horário, o novo disparo é ignorado e registrado.

**Painéis (Fase 4)**
- **Consultas de painel** (Desenvolvedor): SELECTs no `bi_dados` que alimentam os gráficos. O botão **Testar** roda a consulta com os valores iniciais dos filtros. Ao salvar, a ferramenta confere as colunas e os `@parâmetros`, e não deixa alterar uma consulta de forma que quebre um gráfico que já a usa.
- **Filtros e listas** (Desenvolvedor):
  - **Data (de/até):** gera `@NOME_INI` e `@NOME_FIM`.
  - **Ano** e **Mês:** listas prontas.
  - **Lista:** códigos cadastrados na própria ferramenta. Dá para colar duas colunas do Excel.
  - **Select:** código e descrição lidos de uma tabela do `bi_dados`.
  - Lista e Select permitem marcar vários. Cada filtro tem um valor inicial, como "Ano atual" ou "Mês anterior".
- **Montador** (Gestor e Desenvolvedor):
  - grade de 24 colunas: arrastar para mover, puxar o canto para redimensionar. A altura das linhas e o espaço entre os visuais acompanham a largura da tela (24 px e 16 px numa tela de 1920 px com o menu aberto), então o painel mantém o formato no notebook, no monitor largo e na TV. O montador usa a mesma geometria da visualização;
  - nas imagens, o botão "Ajustar a altura à imagem" deixa o quadro com a proporção da imagem, mantendo a largura (usa o tamanho original guardado na biblioteca);
  - visuais: Indicador (com meta), Barras, Linhas, Pizza e Tabela, cada um com prévia ao vivo;
  - escolha dos filtros que aparecem no topo do painel.
- **Visualização**
  - Os filtros atualizam o painel sozinhos. Filtro em branco vale "todos".
  - Cada gráfico tem o botão **Ver dados em tabela**.
  - Cores validadas para daltonismo, nos temas claro e escuro.
  - No celular, os visuais ficam um embaixo do outro.
  - Cada consulta roda uma única vez por atualização, mesmo que vários gráficos a usem. O resultado fica em cache por 10 minutos e o cache é limpo quando uma tarefa carrega dados novos.
  - As consultas rodam somente leitura, com limite de 60 s e 20.000 linhas.

**Console SQL (Fase 4, só Desenvolvedor)**
- **No `bi_dados`:**
  - aceita consultas, INSERT, UPDATE, DELETE e DDL;
  - vários comandos separados por `;` rodam em sequência;
  - Ctrl+Enter executa;
  - a grade mostra até 1.000 linhas.
- **Transação:** clique em **Iniciar transação**, execute os comandos e depois **Confirmar** ou **Desfazer**. A transação é desfeita sozinha quando:
  - fica 10 minutos sem uso;
  - a pessoa sai da tela, fecha o navegador ou sai do sistema;
  - um comando dentro dela dá erro.
- **Conexões de origem (SQL Server):**
  - só um SELECT por vez;
  - executa numa transação que sempre é desfeita;
  - INSERT, UPDATE, DELETE, EXEC, SELECT INTO e afins são recusados.
- **Avisos e bloqueios**
  - Antes de DROP, TRUNCATE, DELETE, ALTER ou UPDATE numa tabela usada por uma ação ou por uma consulta de painel, a ferramenta mostra o aviso e pede confirmação.
  - Comandos de usuários, papéis, bancos, extensões, `SET ROLE` e `COPY ... PROGRAM` são bloqueados.
- **Usuário restrito:** o console usa o usuário `bi_dados_app`, que só alcança o `bi_dados`. Ele não consegue ler nem alterar o banco da ferramenta, onde ficam usuários, senhas e o log.
- **Histórico:**
  - registra usuário, data e hora, destino, comando, tipo, linhas, duração e erro;
  - mostra se a alteração foi gravada, confirmada ou desfeita;
  - tem filtros por usuário, tipo, destino, período e texto, e o botão **Abrir no editor**.
  - O log não pode ser alterado nem apagado, nem pelo dono do banco, porque há uma trigger que bloqueia isso.
- Na tela da ação, **Testar no console** abre o SELECT da ação na conexão de origem.

**Login com Google (Fase 5)**
- O botão "Fazer login com o Google" aparece na tela de login quando `GOOGLE_CLIENT_ID` está no `.env`. O login com usuário e senha continua.
- **Só entra quem já está cadastrado:** o e-mail da conta Google precisa ser o e-mail de um usuário ativo. Perfil e grupos continuam sendo definidos em Usuários.
- A API confere a assinatura do token com as chaves públicas do Google, o emissor, o ID do cliente, a validade e se o e-mail é verificado. Com `GOOGLE_DOMINIO`, aceita só contas do Google Workspace da empresa.
- Tentativas recusadas ficam na auditoria (`login_google_falhou`, com o motivo).

**Cubos e análises com IA (Fase 5)**
- **Cubo** (Construção de painéis › Cubos, só Desenvolvedor):
  - é a tabela que uma **ação** carrega no `bi_dados`, liberada para os usuários montarem as próprias análises. Não é preciso criar consulta nem painel;
  - os totais (soma, contagem, média, mínimo, máximo) e os filtros de cada visual são calculados dentro do banco, então ficam corretos mesmo em tabelas com centenas de milhares de linhas. A tabela de detalhe mostra até 1.000 linhas;
  - cubos criados antes, a partir de uma consulta de painel, continuam funcionando, e dá para trocar a origem para uma ação;
  - tem nome, descrição, uma explicação por coluna (ajuda a IA a escolher a coluna certa) e os grupos de acesso;
  - sem grupo, só Gestor e Desenvolvedor veem o cubo;
  - desativar esconde o cubo sem apagar as análises.
- **Minhas análises** (menu Análises, todos os perfis):
  1. Escolha o cubo. As colunas aparecem ao lado, com tipo e descrição; clicar numa coluna insere o nome dela no pedido.
  2. Descreva o que quer ver, por exemplo "faturamento por mês e comparar Itajaí com Curitiba". A IA monta indicadores, gráficos e tabelas, inclusive com filtros por visual.
  - **Começar a partir de um painel:** copia para a análise os visuais de um painel pronto que o usuário pode ver e que usa os mesmos dados do cubo (a mesma consulta ou, nos cubos de ação, as mesmas colunas). O painel original não muda. A IA também conhece a montagem desses painéis (sem os dados), então dá para pedir "igual ao painel X, mas por cliente".
  3. Peça ajustes na mesma conversa ("troque a pizza por barras", "adicione uma tabela por filial"). A IA mantém o que já existe, e os visuais que continuam ficam onde estavam.
  4. Arraste e redimensione os visuais, ajuste cada um pelo lápis (mesmo editor do montador) e use os filtros do topo.
  5. Salve. As análises são **pessoais**: cada usuário vê só as suas.
  - **Filtros no topo:** o botão **Filtros** cria filtros que valem para todos os visuais da análise: período, ano ou mês numa coluna de data, ou escolher valores numa coluna de texto ou número. As opções vêm dos próprios dados. A IA também cria esses filtros quando o pedido fala em filtro ("com filtro de mês e ano"). Os filtros de cada visual (funil no visual) continuam valendo para restrições fixas.
  - **Vários cubos na mesma análise:** o botão **+ Cubo** junta outro cubo liberado. Cada visual usa os dados de um cubo.
    - Cubos com uma coluna de mesmo nome e tipo (ex.: `cd_veiculo` em Manutenção e em Veículos) ficam **ligados automaticamente**. Colunas com cara de código (`cd_`, `id_`, `codigo`) têm preferência, e datas nunca ligam sozinhas.
    - Cada par de cubos tem no máximo uma ligação. Em **Ligações** dá para trocar a coluna, desligar ou ligar à mão colunas de nomes diferentes.
    - O filtro **atravessa a ligação**, como no Power BI: escolher o modelo "FH 540" (coluna de Veículos) filtra a Manutenção pelos `cd_veiculo` desses veículos, e um período de Manutenção filtra os Veículos que tiveram serviço no período. Funciona também em cadeia (A ligado a B ligado a C).
    - Visual de um cubo sem caminho até o cubo do filtro não é filtrado e mostra um aviso.
  - **Visualizar:** mostra só os gráficos, com os filtros no topo, tela cheia e atualização a cada 5 minutos em tela cheia. Na lista de Minhas análises, clicar na análise abre a visualização; **Editar** abre a montagem.
  - **Publicar como painel** (todos os perfis, na própria análise): coloca a análise no menu.
    - O local pode ser qualquer grupo ou subgrupo do menu a que a pessoa tem acesso, inclusive os vazios. Gestor e Desenvolvedor veem todos.
    - **Privado:** só quem publicou vê (e os Desenvolvedores, que não o veem no menu lateral, só pelo link ou pela lista de análises).
    - **Público:** todos com acesso àquele grupo/subgrupo do menu.
    - Quem vê o painel não precisa ter acesso aos cubos. O painel acompanha a análise: salvou a análise, o painel mudou. Para excluir a análise (ou um cubo que ela usa), tire o painel do menu antes.
  - **Desenvolvedor vê as análises de todos:** em Minhas análises aparece "Análises de outros usuários", que abrem em modo de leitura (só o dono altera).
- **O que vai para a IA ao montar análises:** só o pedido, o nome e a descrição dos cubos, as colunas (nome, tipo e descrição), as ligações entre os cubos e os nomes dos filtros do topo. **Nenhum dado do banco vai para a IA na montagem.** (O resumo da página inicial, se a pessoa escolher o modo IA, envia só números agregados; veja abaixo.) A IA devolve a configuração dos visuais e quem calcula os números é a própria ferramenta, com as mesmas regras e permissões dos painéis.
- **Proteções:**
  - tudo o que a IA devolve é validado: coluna inexistente, valor numérico em coluna de texto ou `exec=` são descartados, com aviso;
  - `exec=` não é aceito nas análises;
  - limite de pedidos por pessoa por dia (`IA_LIMITE_DIARIO`, padrão 50) e de 10 por minuto;
  - cada pedido fica registrado (usuário, cubo, texto, tokens e duração). A tela Cubos mostra o uso dos últimos 30 dias, para acompanhar o custo.
- Sem `ANTHROPIC_API_KEY`, as análises funcionam só no modo manual (Adicionar visual).

**Acesso por grupo e subgrupo do menu:** em Administração › Menu, cada grupo e subgrupo tem "Grupos com acesso". Vale para baixo (liberar o grupo do menu libera todos os subgrupos dele). Esse acesso define onde cada pessoa pode publicar análises e quem vê as análises publicadas como públicas. Os painéis montados continuam com o acesso por painel, como antes. Na atualização, cada subgrupo já começa liberado para os grupos que viam algum painel dentro dele.

**Falhas da IA:** quando a IA falha (chave recusada, modelo indisponível, sem créditos, sem conexão), o usuário vê a mensagem; Gestor e Desenvolvedor veem também a resposta técnica do serviço (ex.: `HTTP 401 · authentication_error: invalid x-api-key (request-id …)`), na conversa da análise e no resumo do Início. Em Cubos e uso da IA aparece a última falha de cada usuário. A chave nunca aparece nesses textos.

**Imagens e visual Imagem/logo:** em Atualização de dados › **Imagens** (Gestor e Desenvolvedor) fica a biblioteca de logos e figuras: incluir (vários arquivos de uma vez; o nome do arquivo vira o nome), renomear, trocar o arquivo e excluir. Aceita PNG, JPG, WEBP e GIF; SVG fica de fora por segurança. A biblioteca mostra onde cada imagem é usada e não deixa excluir uma imagem em uso.
- No montador de painéis e nas análises há o tipo de visual **Imagem/logo**: escolha a imagem e, se quiser, outra para o tema escuro (ex.: logo com letras brancas), o ajuste (caber inteira, preencher ou tamanho original), o alinhamento e se o título aparece.
- A imagem não consulta dados. Trocar o arquivo na biblioteca atualiza todos os visuais que usam a imagem.
- O arquivo é servido por um endereço com chave aleatória, sem login, para aparecer em telas de torre de controle. Não coloque na biblioteca imagens com informação sigilosa.

**Visual Texto:** em Novo visual, o tipo **Texto** serve para títulos de seção, legendas ou qualquer informação escrita no painel ou na análise. Não consulta dados.
- Configurações: estilo (Título, Subtítulo, Parágrafo, Legenda), alinhamento, posição na altura, tamanho da letra (opcional), cor para o tema claro e para o escuro, e fundo (sem fundo, cartão ou destaque com faixa na cor do sistema).
- As quebras de linha valem, e um trecho entre `**` fica em negrito.
- O nome usado na lista e na busca do "Incluir existente" é a primeira linha do texto. A busca também procura no conteúdo do texto.
- A IA não recebe nem cria textos, e os textos de uma análise continuam nela quando a IA refaz os visuais.

**Observação do visual:** cada visual (indicador, gráfico, tabela e imagem) tem o campo **Observação**, até 2.000 caracteres, para explicar como o valor é obtido, o que o dado significa, a fonte etc. Quando preenchido, aparece um botão **i** ao lado do título (na imagem sem título, no canto inferior direito). O texto abre ao passar o mouse ou focar com o teclado, e fica aberto com um clique ou toque até clicar fora ou apertar Esc. As quebras de linha são mantidas. A observação vai junto ao incluir um visual existente. A IA não recebe nem altera as observações.

**Incluir visual existente:** ao montar um painel ou uma análise, o botão **Incluir existente** (ao lado de Adicionar visual) busca visuais que já existem pelo título, pelo nome do painel ou análise de origem, ou pela consulta/cubo, sem diferenciar acentos, com filtro por tipo. Ao escolher um item, a prévia aparece ao lado; dá para trocar o título antes de incluir.
- Entra uma **cópia**: ajustar a cópia não muda o original. Imagens continuam ligadas à biblioteca, então trocar o arquivo da logo atualiza todos os painéis que a usam.
- Nos painéis, a busca mostra os visuais de todos os painéis montados (Gestor e Desenvolvedor). Se a consulta do visual usa filtros que o painel ainda não tem, há a opção de incluí-los junto.
- Nas análises, a busca mostra os visuais das análises da própria pessoa, só de cubos que ela ainda pode usar. Se o cubo não estiver na análise, ele entra junto.
- Um visual com `exec=` pode ser copiado por um Gestor, desde que a expressão venha sem mudança (ela já foi escrita por um Desenvolvedor). Criar ou alterar `exec=` continua só para Desenvolvedor.

**Menu do botão direito:** dentro da ferramenta, o botão direito abre um menu próprio no lugar do menu do navegador. Nos campos de texto e editores de SQL, o menu do navegador continua, para copiar, colar e usar o corretor.
- **Painel e análise abertos:** Recarregar dados, Tela cheia (ou Sair da tela cheia) e Editar, quando a pessoa pode editar. Em tela cheia o menu também aparece.
- **Montador de painel:** sobre um visual, Editar, Filtros do visual, Ajustar a altura à imagem, Duplicar e Remover. Em qualquer ponto da tela, Adicionar visual, Incluir existente, Salvar painel e Ver painel.
- **Análise em edição:** os mesmos atalhos do visual, mais Adicionar visual, Incluir existente, Trazer visuais de um painel, Pedir à IA (leva ao campo da IA), Salvar e Visualizar.
- **Em todas as telas:** Voltar (quando há página anterior) e Recarregar a página.
- O menu funciona pelo teclado: setas, Enter e Esc. Os botões que já existem nos visuais continuam.

**Total na tabela:** no visual Tabela, cada coluna marcada tem o campo **Total**: Soma, Média, Mínimo ou Máximo (colunas numéricas) e Contagem (qualquer coluna).
- O resultado aparece numa linha "Total" no fim da tabela, que fica presa embaixo enquanto a tabela rola, com o formato da coluna.
- O total vale para todas as linhas filtradas, não só para as 1.000 que a tabela mostra. Nos cubos de ação ele é calculado no banco.
- Desmarcar uma coluna tira o total dela.

**Cores do gráfico:** nos visuais de barras, linhas e pizza, o campo **Cores do gráfico** aceita códigos HEX separados por "|", como `#24248a|#248a38|#838a24`.

**Drills:** um indicador, gráfico ou tabela pode abrir outros visuais filtrados pelo item clicado (barra, ponto, fatia ou linha da tabela; no indicador, o número). No montador do painel ou na análise, clique com o botão direito no visual › **Drills…** (ou no ícone de camadas da barra do visual) › **Adicionar drill (visual existente)**: a mesma busca do "Incluir existente" lista os visuais já montados, e o escolhido entra como uma cópia dentro da drill. Para quem lê, a drill abre numa janela sobre o painel (também em tela cheia), com o caminho no topo e o que está filtrado. Se o visual da drill também tiver drills, o clique dentro da janela abre o próximo nível (até 4).
- **Ligação:** pelas colunas de mesmo nome e tipo entre a consulta (ou cubo) do visual de origem e a da drill. No gráfico vale a coluna da categoria; na tabela, as colunas da linha de texto e data e as numéricas com cara de chave (`cd_`, `id_`, `nr_`…) — valores como `vl_faturado` não filtram sozinhos. Datas filtram o dia inteiro. A fatia "Outros" da pizza não abre drill.
- **Opções de cada drill:** *Filtrar pelo item clicado* (desligado, abre sem o filtro do item) e *Manter os filtros do painel* (desligado, a drill ignora os filtros do painel/topo da análise e os das drills anteriores; os @parâmetros ficam em branco = todos).
- **Ligação manual:** só o Desenvolvedor escolhe os pares de colunas (ex.: `cd_cliente → cd_cliente_pagador`); com pares escolhidos, a ligação automática deixa de valer para aquela drill. O Gestor pode manter ou copiar ligações já salvas, mas não criar nem mudar.
- Nas análises, o cubo do visual escolhido entra na análise (se ainda não estiver). Visuais trazidos de um painel para a análise chegam sem as drills (elas leem consultas, não cubos). A IA não vê nem altera as drills.
