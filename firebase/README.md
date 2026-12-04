# Backend no Firebase (Google Cloud)

Substitui o Supabase, que pausa projetos gratuitos após ~1 semana sem uso.
O Firebase **não pausa por inatividade** e, no volume deste app, custa **US$ 0**.

## Configuração (tudo pelo navegador, ~5 min)

1. **Criar o projeto** — [console.firebase.google.com](https://console.firebase.google.com)
   → "Criar projeto". Pode desativar o Google Analytics.

2. **Ativar o login por e-mail** — Build → Authentication → "Vamos começar"
   → Sign-in method → **E-mail/senha** → ativar → Salvar.

3. **Criar sua conta** — Authentication → aba Users → "Adicionar usuário"
   → seu e-mail + senha.

4. **Fechar o cadastro** (só você deve ter conta) — Authentication → Settings
   → User actions → desmarcar **"Enable create (sign-up)"** → Salvar.

5. **Criar o banco** — Build → Firestore Database → "Criar banco de dados"
   → região `southamerica-east1` (São Paulo) → começar em **modo produção**.

6. **Publicar as regras** — Firestore Database → aba **Regras** → colar o conteúdo
   de [`firestore.rules`](firestore.rules) abaixo → **Publicar**:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {

       match /app_state/{uid} {
         allow read, write: if request.auth != null && request.auth.uid == uid;

         // Documentos particionados por lista (1 MiB individual por lista).
         match /lists/{listName} {
           allow read, write: if request.auth != null && request.auth.uid == uid;
         }
       }

       // Qualquer outro caminho fica bloqueado.
       match /{document=**} {
         allow read, write: if false;
       }
     }
   }
   ```

7. **Pegar as credenciais** — ⚙ Configurações do projeto → aba Geral
   → role até "Seus apps" → se não houver nenhum, clique no ícone `</>` (Web)
   e registre um app (sem hospedagem). Copie `apiKey` e `projectId`.

8. **Ligar no app** — em `index.html`, preencha:

   ```js
   const FIREBASE = {
     apiKey: "AIza...",
     projectId: "phd-tracker-xxxxx",
   };
   ```

   O Firebase tem prioridade sobre o Supabase: assim que esses dois campos
   estiverem preenchidos, o app passa a usar o Google Cloud.

## Atualizando de versões anteriores (migração automática)

Se você já usava o PhD Tracker no Firebase antes do particionamento por lista,
basta adicionar a regra de 3 linhas da subcoleção `lists`:

1. Abra o **Firebase Console** → **Firestore Database** → aba **Regras**.
2. Dentro do bloco `match /app_state/{uid} { ... }`, adicione estas 3 linhas
   (ou cole o conteúdo completo de [`firestore.rules`](firestore.rules)):

   ```
   match /lists/{listName} {
     allow read, write: if request.auth != null && request.auth.uid == uid;
   }
   ```

3. Clique em **Publicar**.

**Como funciona a transição:**

- **Antes de publicar as novas regras:** o app continua lendo e gravando
  normalmente no documento legado `/app_state/{uid}`, **sem perder nenhum dado**,
  mostrando apenas um aviso discreto para lembrar de atualizar as regras.
- **Depois de publicar:** na próxima sincronização, o app migra automaticamente
  os dados existentes para documentos separados em
  `/app_state/{uid}/lists/{listName}` (`activities`, `grants`, `costs`,
  `manuscripts`, `trips`, `collections`, `samples`, `hostMap`, `sites`,
  `permits`, `expenses`, `settings` e listas futuras como `cultures`, `taxa` e
  `checklistMeta`).
- **Por que isso ajuda:** cada lista passa a ter **1 MiB de espaço próprio**
  (em vez de 1 MiB para todo o app somado), e a sincronização envia **apenas as
  listas modificadas** — bem mais rápida e econômica em conexões móveis lentas
  em campo.

## Migrar os dados do Supabase

1. Abra o app **ainda no Supabase** e clique em **Exportar** (baixa um `.json`).
   Se o projeto Supabase estiver pausado, use um dispositivo que já tenha os dados
   em cache: entre em "Continuar offline" e exporte dali.
2. Preencha o bloco `FIREBASE` e publique.
3. Abra o app, entre com a conta nova e clique em **Importar**, escolhendo o `.json`.
4. Confira o selo "☁ salvo" no cabeçalho e abra em outro dispositivo para validar.

## Sobre a chave `apiKey`

Ela é **pública por natureza** (aparece no HTML de qualquer app Firebase) e não dá
acesso a nada sozinha: a segurança vem das regras acima + da sua senha. Não confunda
com uma chave de serviço, essa sim secreta e que não é usada aqui.

## Custos

Plano **Spark** (gratuito, sem cartão): 1 GiB de armazenamento, 50 mil leituras e
20 mil gravações por dia, autenticação ilimitada por e-mail/senha. Ao abrir, o app
lê o cabeçalho e os documentos das listas (cerca de uma dúzia de leituras), e a cada
edição grava apenas as listas alteradas — algumas centenas de operações por dia no
uso mais intenso. Fica dentro do gratuito com folga, sem consumir créditos.

Limite técnico: cada documento do Firestore aceita **1 MiB**. Com as listas
particionadas em `/app_state/{uid}/lists/{listName}`, cada lista conta com seu
próprio teto de 1 MiB (o app avisa se algum documento passar de 900 KB). Enquanto
as novas regras não forem publicadas, o modo legado em `/app_state/{uid}` mantém o
limite de 1 MiB para o estado inteiro somado.
