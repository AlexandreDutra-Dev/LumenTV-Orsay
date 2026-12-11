# Lumen TV para Smart TV Samsung 2013

App de **TV ao vivo** para as Smart TVs Samsung antigas (plataforma **Orsay**, série F de 2013),
que já não recebem apps novos. Você usa a **sua lista de canais `.m3u`** e o app mostra os
canais com logo, guia de programação e escolha automática da melhor qualidade.

Testado na **Samsung UN46F6400** (série F, 2013). Outras TVs Orsay (séries E de 2012 e H de 2014)
podem funcionar, mas não foram testadas.

| Canais | Banner com o guia | Busca |
|---|---|---|
| ![Lista de canais](docs/canais.png) | ![Banner do canal com o guia](docs/banner-guia.png) | ![Busca](docs/busca.png) |

*Telas tiradas com a lista do projeto [Lista IPTV](https://github.com/Lu-a-png/Lista-IPTV).*

## O que ele faz

- **Canais por categoria**, com logo, número e as categorias **Favoritos** e **Recentes**.
- **Versões do mesmo canal juntas**: quando a lista repete um canal com o mesmo nome, ou só mudando
  a marca de qualidade (como "SBT", "SBT HD" e "SBT FHD"), ele aparece uma vez só. O app tenta primeiro
  a versão de melhor qualidade, passa para a próxima se uma não abrir e lembra a que funcionou.
- **Selo de qualidade** (FULL HD, HD) medido no próprio vídeo, e não pelo nome.
- **Guia de programação** no banner: o programa de agora, quanto falta, a barra de progresso e o
  próximo. Ele vem do site meuguia.tv e de arquivos XMLTV gratuitos, e cobre canais brasileiros.
- **Busca** pelo nome do canal.
- Funciona com o **controle remoto da TV**: números, CH+/CH− e o botão vermelho para favoritar.

> Este projeto **não vem com canais**. O tutorial usa a lista gratuita do projeto
> [Lista IPTV](https://github.com/Lu-a-png/Lista-IPTV), de **Lu-a-png**, que reúne canais de fontes
> públicas. Os créditos e a manutenção da lista são desse projeto: problemas nos canais devem ser
> avisados lá. Você também pode usar qualquer outra lista `.m3u` que tenha o direito de acessar.

> [!WARNING]
> **Alguns canais não vão abrir por causa do codec.** As TVs Samsung de 2013 só tocam vídeo em
> **H.264**. Canais transmitidos em **H.265 (HEVC)** **não funcionam nessa TV**, e nem o app nem a
> ponte conseguem converter. O nome do canal na lista nem sempre avisa o formato: a ponte confere o
> vídeo antes de tocar. Quando o canal é H.265, o app avisa "Este canal só tem transmissão em H.265"
> e, se o canal tiver outra versão na lista, tenta ela sozinho.
>
> Na prática, a maioria dos canais é H.264 e abre normalmente. Num teste com 90 canais da lista do
> projeto Lista IPTV (dezembro de 2026), 80 abriram, 2 eram H.265 (um dos "GE TV" e o "L!ke") e 8
> estavam fora do ar.

## Antes de começar: um aparelho da casa faz a "ponte"

A TV de 2013 não consegue tocar sozinha as listas de hoje: ela não abre endereços `https`
modernos, trava em canais cujo link muda a cada minuto e recusa alguns vídeos por causa de uma
marcação. Por isso **um aparelho da sua casa faz a ponte** entre a TV e os canais:

```
 TV Samsung (o app)  ──►  a ponte (um computador da casa)  ──►  canais da sua lista
```

**O aparelho da ponte precisa estar ligado enquanto você assiste.** Se ele desligar ou dormir, os
canais param. Ele e a TV precisam estar **na mesma rede**, no mesmo roteador, por cabo ou Wi-Fi.

Onde rodar a ponte:

| | Ponte no PC com Windows | Ponte num celular Android | Ponte num computador sempre ligado |
|---|---|---|---|
| Exemplos | o PC de casa | um celular velho, parado na tomada | notebook velho, Raspberry Pi, servidor (com Linux) |
| Para assistir | o PC precisa estar ligado e com a ponte aberta | só abrir o app na TV; o PC pode ficar desligado | só abrir o app na TV; o PC pode ficar desligado |
| Montar | mais simples: o passo a passo abaixo | o passo a passo abaixo e depois [Ponte num celular Android](#ponte-num-celular-android) | o passo a passo abaixo e depois [Ponte num computador sempre ligado](#ponte-num-computador-sempre-ligado) |

**O ideal é um aparelho sempre ligado**, e um celular Android que você não usa mais serve bem: gasta
pouca energia e não faz barulho. Se você não tem um, comece pelo PC com Windows: dá para mudar
depois sem perder nada. Mesmo com a ponte em outro aparelho, o PC com Windows continua sendo usado
para **instalar** o app na TV.

O app na TV guarda o **IP do aparelho da ponte**. Se o IP mudar, é preciso instalar o app de novo;
veja [Dicas para o Windows](#dicas-para-o-windows).

## Instalação no Windows, passo a passo

### 1. Instalar o Node.js

A ponte é um programa em [Node.js](https://nodejs.org).

1. Abra **https://nodejs.org** e baixe a versão **LTS** (o botão verde).
2. Abra o arquivo baixado e clique em **Next** até terminar, sem mudar nada.

Só é preciso fazer isso uma vez.

### 2. Baixar o projeto

1. Aqui no GitHub, clique no botão verde **Code** → **Download ZIP**.
2. Clique com o botão direito no ZIP baixado → **Extrair tudo** e escolha uma pasta fácil, por
   exemplo `Documentos\LumenTV`.

### 3. Colocar a lista de canais

A lista usada aqui é a do projeto **[Lista IPTV](https://github.com/Lu-a-png/Lista-IPTV)**, com cerca
de 680 canais em 30 categorias: abertos e regionais, notícias, esportes, filmes, infantis, música,
religiosos, Pluto TV e outros. Escolha um dos jeitos abaixo.

#### Jeito fácil: dois cliques

Na pasta do projeto, dê dois cliques em **`BAIXAR-LISTA.bat`**. Ele baixa o arquivo `Canais.m3u` do
projeto Lista IPTV e salva como **`canais.m3u`** na pasta. Quando aparecer *"Pronto!"*, aperte
qualquer tecla para fechar.

#### Jeito manual, pelo navegador

1. Abra **https://github.com/Lu-a-png/Lista-IPTV**.
2. Na lista de arquivos, clique em **`Canais.m3u`**.
3. No canto direito, acima do conteúdo, clique no botão de **download** (*Download raw file*, o
   ícone de seta para baixo).
4. Mova o arquivo baixado da pasta **Downloads** para a pasta do projeto, ao lado do
   `LIGAR-SERVIDOR.bat`.

O nome do arquivo pode ser `Canais.m3u` ou `canais.m3u`, tanto faz: a ponte usa a lista `.m3u` que
estiver na pasta. Só confira se o Windows não salvou como `Canais.m3u.txt`; se salvou, renomeie
tirando o `.txt` (para ver a extensão, no Explorador de Arquivos marque *Exibir* → *Extensões de
nomes de arquivos*).

#### Usar outra lista

Qualquer lista `.m3u` serve: copie para a pasta do projeto. Se tiver mais de uma, deixe só a que você
quer usar, ou dê a ela o nome `canais.m3u`, que tem preferência.

#### Atualizar a lista

O projeto Lista IPTV é atualizado com frequência para trocar links que param de funcionar. Para
pegar a versão mais nova, dê dois cliques no **`BAIXAR-LISTA.bat`** de novo (ou baixe pelo navegador
e substitua o arquivo). Pode fazer isso com a ponte ligada: ela percebe a lista nova sozinha. Na TV,
feche e abra o app.

### 4. Ligar a ponte

Dê dois cliques em **`LIGAR-SERVIDOR.bat`**. Vai abrir uma janela preta assim:

```
Servidor da TV ligado.
  IP deste PC para colocar na TV:  192.168.0.17
  Prévia no navegador:             http://localhost/app/
  Lista de canais:                 634 canais
  Para instalar por pendrive:      copie a pasta  pendrive\userwidget  para o pendrive
Deixe esta janela aberta enquanto assiste na TV. Ctrl+C para desligar.
```

- Se o Windows perguntar sobre o **firewall**, marque **Redes privadas** e clique em **Permitir**.
  Sem isso, a TV não enxerga o computador.
- **Anote o IP** que aparece; você vai precisar dele na TV.
- **Não feche essa janela.** Pode minimizar.
- Para conferir antes de ir para a TV, abra **http://localhost/app/** no navegador. É uma prévia do
  app, que no PC não toca vídeo. Use as setas, Enter, Backspace (voltar) e PageUp/PageDown (CH+/CH−).

Na primeira vez, o **guia** leva alguns minutos para ficar pronto, porque a ponte lê o site devagar
para não sobrecarregá-lo. Depois ele se atualiza sozinho a cada 6 horas.

### 5. Instalar o app na TV

Escolha **um** dos dois jeitos. Nos dois, a ponte do passo 4 precisa estar ligada.

#### Opção A: pela rede (recomendada)

1. **Entrar como desenvolvedor:** na TV, Menu → *Recursos Smart* → *Conta Samsung* → *Entrar*.
   Usuário **`develop`**, senha **`sso1029dev!`**, que é a senha padrão pública do modo de
   desenvolvedor da série F. Se a TV pedir para criar a conta, crie com esses dados.
2. Abra o **Smart Hub** → **Mais apps** → **Opções** → **Configuração de IP** (*IP Setting*) e digite
   o IP anotado no passo 4.
3. No mesmo menu de Opções, escolha **Iniciar sincronização de apps do usuário**
   (*Start User App Sync*).
4. Saia do Smart Hub e entre de novo. O app aparece em **Mais apps**.

Os nomes dos menus podem variar um pouco conforme o firmware.

#### Opção B: por pendrive

Ao ligar, a ponte já cria o app pronto para pendrive na pasta **`pendrive\userwidget`** do projeto.

1. Use um pendrive formatado em **FAT32**.
2. Copie a pasta **`userwidget`** (de dentro de `pendrive`) para a **raiz** do pendrive. Ela tem que
   ficar exatamente como `userwidget`, tudo minúsculo, com o arquivo `.zip` dentro **sem
   descompactar**.
3. Com a TV ligada, coloque o pendrive. A TV deve avisar que está instalando o app; se não avisar,
   abra o Smart Hub.
4. O app aparece em **Mais apps**.

Cuidados com o pendrive:

- O pendrive só instala o app. **A ponte do passo 4 continua precisando estar ligada** para assistir.
- O app leva o IP do computador de quando a ponte gerou o pacote. Se o IP mudar, ligue a ponte de
  novo e copie a pasta nova para o pendrive.
- Em alguns firmwares dessa época, o app instalado por pendrive **some quando o pendrive é tirado**.
  Se acontecer, deixe o pendrive na TV ou use a Opção A.
- Este jeito não foi testado na UN46F6400; a Opção A foi.

### 6. Assistir

- **Ponte no PC com Windows:** sempre que for assistir, ligue o PC e abra o **`LIGAR-SERVIDOR.bat`**
  (ou deixe que ele abra sozinho, veja abaixo). Depois, na TV, abra o app em **Mais apps**.
- **Ponte num aparelho sempre ligado:** é só abrir o app na TV, em **Mais apps**. O PC só é preciso
  para instalar ou atualizar o app na TV.

## Dicas para o Windows

Valem para quem roda a ponte no PC com Windows.

- **Abrir a ponte junto com o Windows:** aperte **Windows + R**, digite `shell:startup` e dê Enter.
  Na pasta que abrir, coloque um **atalho** para o `LIGAR-SERVIDOR.bat`: clique com o botão direito no
  `.bat` → *Criar atalho* (no Windows 11, primeiro *Mostrar mais opções*) e arraste o atalho para
  essa pasta. A ponte só abre **depois que alguém entra no Windows**: se o PC ficar parado na tela de
  senha, os canais não funcionam.
- **Não deixar o PC dormir:** no Windows 10, Configurações → *Sistema* → *Energia e suspensão*; no
  Windows 11, Configurações → *Sistema* → *Energia e bateria* → *Tela e suspensão*. Em *Suspensão*,
  escolha **Nunca** (quando estiver na tomada). Se o PC dormir, os canais param.
- **IP fixo:** se o roteador der outro IP para o computador, por exemplo depois de faltar luz, o app
  da TV para de achar a ponte. Para evitar, reserve um IP fixo para o computador nas configurações
  do roteador (procure por "reserva de DHCP" ou "IP fixo"). Se o IP mudar, instale o app de novo.

## Usando o app

O app abre na tela **Canais**: categorias à esquerda e canais à direita.

| Tecla | Na lista | Assistindo |
|---|---|---|
| ▲ ▼ | anda na lista | troca de canal |
| CH+ / CH− | pula uma página | troca de canal |
| ◄ ► | entre categorias e canais | mostra o banner com o guia |
| OK | assiste (no canal que já está tocando, só fecha o menu) | abre a lista |
| VOLTAR | volta | abre a lista |
| INFO | | mostra o banner com o guia |
| 🔴 Vermelho | favorita / desfavorita | favorita / desfavorita |
| 0–9 | pula para o canal | troca para o canal digitado |
| PRE-CH | volta ao vídeo | canal anterior |

O banner mostra o número do canal, o selo de qualidade e a resolução medida (por exemplo
FULL HD e "1080p") e, quando o canal tem guia, o programa de agora e o próximo.

### Sobre a lista de canais

- `group-title` vira a **categoria** do app.
- As versões são juntadas pelo **nome**, dentro da mesma categoria. Nomes iguais viram uma entrada
  só, e o app também ignora as marcas de qualidade e de situação: `FHD`, `FULL HD`, `HD`, `SD`, `4K`,
  `H.265`, a resolução entre parênteses (`(720p)`, `(1080i)`), os avisos entre colchetes
  (`[Not 24/7]`, `[Geo-blocked]`), `¹ ² ³`, `*` e `- Fonte 2`. Por isso "SBT", "SBT HD" e "SBT FHD"
  ficam juntos, assim como "Trace Brazuca HD (1080p)" e "Trace Brazuca". Na TV, o nome aparece sem
  essas marcas.
- A resolução escrita no nome, como "(1080p)", serve de palpite para tentar primeiro a melhor versão,
  até a ponte medir o vídeo de verdade.
- Versões com **número no fim** ("Record News 1", "RECORD NEWS 2") continuam **separadas**, porque o
  número às vezes faz parte do nome do canal ("ESPN 2", "Premiere 3").
- Para canais sem `tvg-logo`, a ponte procura no arquivo `logos-canais.json` (nome do canal →
  endereço da imagem), que você pode editar.
- **Logos:** a ponte entrega à TV uma miniatura de cada logo (até 160×90), porque algumas listas trazem
  logos enormes (1920×1080 ou mais) que deixam a navegação da TV lenta. Os logos PNG são diminuídos
  pela própria ponte; os outros formatos passam pelo [wsrv.nl](https://wsrv.nl), um serviço gratuito
  de imagens. As miniaturas ficam guardadas na pasta `logos-cache`. Na primeira vez, os logos podem
  demorar alguns segundos para aparecer. Logos fora do ar, ou grandes demais sem miniatura, não aparecem.
- **Para trocar ou atualizar a lista**, basta substituir o arquivo `.m3u` na pasta (veja
  [Atualizar a lista](#atualizar-a-lista)). A ponte percebe sozinha e a TV não precisa ser
  reinstalada; basta fechar e abrir o app.
- Nomes como "CNN Brasil (720p)" ou "[Not 24/7]" aparecem do jeito que estão na lista.

## Configurações (`config.json`)

Na primeira vez, a ponte cria o `config.json` sozinha. Normalmente não é preciso mexer nele.

| Campo | O que é |
|---|---|
| `nomeApp` | Nome do app na TV. Termine com "TV" para o logo sair no estilo "NOME**TV**". |
| `tipo` | Deixe `"lista"`, que lê a lista `.m3u` da pasta. |
| `porta` | `80`. A TV só procura o app para instalar na porta 80. |
| `ponte` | Deixe vazio (`""`) se a ponte roda neste mesmo computador. Se ela fica em outro computador, coloque o endereço dele, por exemplo `"http://192.168.0.50:8090"`. |

Mudou o `config.json`? Feche e abra a ponte e instale o app na TV de novo.

## Ponte num celular Android

O celular fica ligado na tomada, no mesmo Wi-Fi da TV, e faz a ponte no lugar do PC. Serve quase
qualquer Android 7 ou mais novo, inclusive um celular velho (foi pensado num Moto G22). **iPhone não
serve:** o iOS não deixa um programa ficar rodando em segundo plano.

O vídeo entra e sai pelo Wi-Fi do celular. Se a TV e o roteador tiverem Wi-Fi de 5 GHz, prefira
essa rede.

### 1. Instalar o Termux

O Termux é um app gratuito que roda programas de Linux no Android.

1. No celular, instale a loja **[F-Droid](https://f-droid.org)** (baixe o arquivo no site e permita a
   instalação quando o Android perguntar).
2. No F-Droid, instale o **Termux** e o **Termux:Boot**. Não use o Termux da Play Store: aquela versão
   está abandonada e não funciona direito.
3. Abra o **Termux:Boot** uma vez e feche. Isso basta para ele ligar a ponte quando o celular reiniciar.

### 2. Deixar o Android não fechar a ponte

O Android fecha apps em segundo plano para economizar bateria. Para a ponte continuar ligada:

- Em **Configurações → Apps → Termux → Bateria**, escolha **Sem restrições** (em alguns celulares o
  nome é "Não otimizar"). Faça o mesmo com o **Termux:Boot**.
- **Proteger a bateria:** o celular vai ficar na tomada o tempo todo. Se ele tiver uma opção para
  parar a carga antes de 100% (por exemplo "Proteger bateria" nos Samsung, ou algo parecido nas
  configurações de **Bateria**), ligue. Isso ajuda a bateria a não estufar com o tempo.

### 3. Instalar a ponte

Abra o Termux, cole este comando e dê Enter:

```
curl -fsSL https://raw.githubusercontent.com/AlexandreDutra-Dev/LumenTV-Orsay/main/celular/instalar-ponte.sh | bash
```

Ele instala o Node.js, baixa a ponte deste projeto, baixa a lista de canais do
[Lista IPTV](https://github.com/Lu-a-png/Lista-IPTV) e liga a ponte. Leva alguns minutos na primeira
vez; se ele perguntar alguma coisa, responda com Enter. No fim aparece **"Ponte ligada"** e o endereço
da ponte, por exemplo `http://192.168.0.80:8090`.

Se em vez do número aparecer `IP-DO-CELULAR`, veja o IP no celular em **Configurações → Wi-Fi →**
toque na rede conectada (às vezes em **Avançado**) → **Endereço IP**.

### 4. Fixar o IP do celular

O app da TV guarda o endereço da ponte. Se o roteador der outro IP ao celular (por exemplo depois de
faltar luz), a TV para de achar a ponte. Para evitar, reserve um IP fixo para o celular nas
configurações do roteador (procure por "reserva de DHCP" ou "IP fixo").

No celular, deixe também o Wi-Fi **com o endereço do aparelho, não um aleatório**: em Configurações →
Wi-Fi → rede conectada → **Privacidade** (ou "Tipo de endereço MAC"), escolha **MAC do aparelho** /
"Usar MAC do telefone". Com o endereço aleatório, a reserva no roteador pode não funcionar.

### 5. Instalar o app na TV apontando para o celular

No PC com Windows (passos 1 e 2 da instalação, se ainda não fez):

1. Abra o `config.json` da pasta do projeto no Bloco de Notas e coloque o endereço do celular em
   `ponte`, por exemplo `"ponte": "http://192.168.0.80:8090"`. Se ainda não existe `config.json`,
   abra o `LIGAR-SERVIDOR.bat` uma vez que ele cria.
2. Abra o `LIGAR-SERVIDOR.bat` e instale o app na TV ([passo 5](#5-instalar-o-app-na-tv), Opção A ou B).
3. Pronto: feche a janela do PC. Daí em diante a TV usa a ponte do celular, e o PC só é preciso para
   instalar ou atualizar o app.

O PC não precisa de lista de canais para isso: a lista que vale é a do celular.

### Comandos no Termux

| Comando | O que faz |
|---|---|
| `ponte-tv` | Liga a ponte (se já estiver ligada, só mostra o endereço) |
| `ponte-tv status` | Diz se a ponte está ligada e mostra o endereço |
| `ponte-tv parar` | Desliga a ponte |
| `ponte-tv log` | Mostra as últimas linhas do registro (para ver erros) |
| `ponte-tv atualizar` | Baixa a lista de canais agora |

- **A lista se atualiza sozinha** quando a ponte liga e depois uma vez por dia. Se o download falhar
  ou vier um arquivo que não é lista, a ponte mantém a lista que já tinha.
- **Usar outra lista:** troque o endereço no arquivo `~/ponte-tv/lista-url.txt` (por exemplo com
  `nano ~/ponte-tv/lista-url.txt`) e rode `ponte-tv atualizar`. Para não atualizar sozinho, apague a
  linha do endereço; aí a lista fica em `~/ponte-tv/canais.m3u`.
- **Atualizar a ponte:** rode de novo o comando de instalação. A lista e as configurações são mantidas.
- **Se o celular reiniciar,** o Termux:Boot liga a ponte sozinho quando o celular termina de ligar
  (em alguns celulares, só depois de desbloquear a tela pela primeira vez). Confira com `ponte-tv status`.

## Ponte num computador sempre ligado

Para não depender do PC ligado, rode a ponte num computador com Linux que fica sempre ligado, como
um notebook velho, um Raspberry Pi ou um servidor:

1. Instale o Node.js 22 ou mais novo nele e copie a pasta do projeto, com a lista, para `~/ponte-tv`.
2. Lá, crie `~/ponte-tv/config-servidor.json` com `{ "nomeApp": "Lumen TV", "tipo": "lista", "porta": 8090 }`.
3. Use o exemplo [`exemplos/ponte-tv.service`](exemplos/ponte-tv.service) para ela ligar sozinha com
   o computador. As instruções estão dentro do arquivo.
4. No PC com Windows, coloque no `config.json` o endereço dessa ponte, por exemplo
   `"ponte": "http://192.168.0.50:8090"`, ligue o `LIGAR-SERVIDOR.bat` e instale o app na TV
   (Opção A ou B).

Daí em diante, o PC só precisa ser ligado para instalar ou atualizar o app na TV.

## Atualizar para uma versão nova do app

1. Baixe o projeto de novo e coloque a sua lista e o seu `config.json` na pasta nova.
2. Na TV, apague o app antigo e desligue e ligue a TV.
3. Ligue a ponte e instale de novo (Opção A ou B).

## Problemas comuns

- **A janela da ponte diz que "node" não é reconhecido:** o Node.js não está instalado. Volte ao
  passo 1; se acabou de instalar, feche a janela e abra o `LIGAR-SERVIDOR.bat` de novo.
- **"A porta 80 já está em uso":** outro programa usa a porta 80 (Skype antigo, IIS, outro servidor).
  Feche esse programa e abra a ponte de novo.
- **A sincronização da TV não encontra nada:** confira se a ponte está aberta, se o IP digitado na
  TV é o que a janela mostrou e se o firewall permite o Node.js em **redes privadas** (Painel de
  Controle → *Firewall do Windows Defender* → *Permitir um aplicativo* → marque *Node.js* em Privada).
- **O app abre, mas diz que não conseguiu falar com a ponte:** a ponte está fechada, o PC está
  dormindo ou o IP do computador mudou. Abra a ponte; se o IP mudou, instale o app de novo.
- **"A lista de canais está vazia":** não há arquivo `.m3u` na pasta da ponte. Confira o passo 3.
- **"Este canal só tem transmissão em H.265":** o vídeo do canal é H.265 (HEVC), formato que a TV de
  2013 não decodifica. Não tem como resolver na TV; procure outra versão do canal na lista.
- **"Canal fora do ar":** o link na lista parou de funcionar. As fontes trocam os links de tempos em
  tempos; atualize a lista com o `BAIXAR-LISTA.bat`. Se o canal continuar fora, avise no projeto
  [Lista IPTV](https://github.com/Lu-a-png/Lista-IPTV/issues), que é quem mantém os links.
- **O `BAIXAR-LISTA.bat` diz que não conseguiu baixar:** confira a internet. Se continuar, baixe
  pelo navegador (jeito manual do passo 3).
- **O IP mostrado na janela não é o da rede de casa:** se o computador tem VPN ou programas de
  máquina virtual, a ponte pode escolher o IP errado. Abra o `LIGAR-SERVIDOR.bat` no Bloco de Notas
  e, logo acima da linha `node servidor.js`, acrescente `set IP_TV=192.168.0.17`, trocando pelo IP
  certo (ele aparece no comando `ipconfig`, em "Endereço IPv4").
- **O canal não tem guia:** o guia só aparece nos canais cujo nome bate com o das fontes de guia,
  que cobrem principalmente os canais de TV paga e os grandes abertos. Com a lista do projeto Lista
  IPTV, cerca de 40 canais têm guia. Na primeira vez, espere alguns minutos até ele ficar pronto.
- **O "faltam N min" está errado:** o guia usa o relógio da TV. Acerte a hora da TV.

## Arquivos do projeto

| Arquivo | O que é |
|---|---|
| `LIGAR-SERVIDOR.bat` | Liga a ponte no Windows com dois cliques |
| `BAIXAR-LISTA.bat` | Baixa ou atualiza a lista do projeto Lista IPTV com dois cliques |
| `servidor.js` | A ponte, e também o instalador do app na TV e a prévia no navegador |
| `guia.js` | Monta o guia de programação |
| `app-tv/` | O app que vai para a TV (HTML, CSS e JavaScript para o navegador antigo da TV) |
| `logos-canais.json` | Logos para canais que não têm `tvg-logo` na lista |
| `exemplos/` | Exemplo de `config.json` e do serviço para a ponte sempre ligada no Linux |
| `celular/` | Instalação e comando `ponte-tv` para a ponte num celular Android (Termux) |

A ponte cria sozinha o `config.json`, as pastas `pendrive\` e `logos-cache\` e os arquivos `guia-cache.json`,
`codecs-canais.json` e `medidas-canais.json`. A lista `.m3u` não vem no projeto: ela é baixada do
projeto Lista IPTV, que a mantém atualizada.

## Créditos

- Lista de canais: projeto [Lista IPTV](https://github.com/Lu-a-png/Lista-IPTV), de Lu-a-png.
- Guia de programação: [meuguia.tv](https://meuguia.tv) e [epg.pw](https://epg.pw).
- Miniaturas de logos que não são PNG: [wsrv.nl](https://wsrv.nl).
