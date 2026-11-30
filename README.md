# ExploraStruct

Visualizador 3D e jogo de exploração do OpenStruct. Abra um modelo IFC ou GLB para inspecionar, medir e anotar ou percorra a estrutura em terceira pessoa e com o drone. Para jogar sem importar um modelo, comece pela **Estação Maré**, primeira fase da campanha **Vão Livre**, do cais à galeria e ao mirante da grua.

<img src="public/explorastruct-lina-bo-bardi.webp" width="192" height="192" alt="Lina Bo Bardi e o vão livre do MASP, na arte do ExploraStruct" />

## Jogar pelo código-fonte

Com Node.js 22.12 ou superior, execute na raiz do projeto:

```bash
npm ci
npm run dev
```

Abra o endereço indicado pelo Vite. O comando gera a Estação Maré a partir de `scripts/gerar-estacao.mjs`. O GLB gerado e o pavilhão IFC de exemplo ficam em `public/modelos`. Veja também a [apresentação do ExploraStruct](https://www.openstruct.com.br/apps/explorastruct).

## Distribuições

O **ExploraStruct 0.4.0** tem um instalador por usuário para Windows x64, uma AppImage para Linux x86_64 e um ZIP para jogar offline em um navegador com WebGL 2. Consulte os [downloads da versão](https://github.com/ricardocorsini/explora-struct/releases/tag/v0.4.0) e as [notas da 0.4.0](.github/release-notes/v0.4.0.md).

Para usar o ZIP de navegador, extraia **a pasta inteira**. No Linux, abra um terminal na pasta extraída e execute:

```bash
bash jogar.sh
```

No Windows, abra **jogar.cmd**. Com Node.js instalado, o script inicia o jogo e abre o navegador. No Linux também funciona com Python 3 e, no Windows, com o comando `py -3`. Nesse caso, abra manualmente o endereço mostrado no terminal. Mantenha a janela do terminal aberta durante a partida. Ctrl+C encerra o servidor.

Com Node.js, você também pode iniciar com `npm start`. A porta padrão é **4173**, em `127.0.0.1`. Se ela estiver ocupada, o servidor Node escolhe outra e imprime o endereço. Para usar somente Python 3:

```bash
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Abra **http://127.0.0.1:4173** em um navegador desktop com WebGL 2 e aceleração gráfica. O jogo compilado roda offline. Os arquivos, fontes e motores de física e navegação já estão no pacote.

## Primeira partida

Se for sua primeira visita à **Estação Maré**, escolha **Tutorial da Estação Maré** no menu principal. No treino do cais, atravesse o vão, agarre e suba pela borda, lance e recolha o drone e ative um relé. As dicas acompanham o último dispositivo que você usou. Pause com **Esc** ou **Options/Menu** para continuar, reiniciar ou pular o tutorial. Você pode revisitá-lo pelo menu. O treino não altera o dano, o ponto de partida nem os recordes do Desafio.

No menu, abra **Personagem** para ver o **Piloto de exploração** e a **Inspetora de campo** em 3D. Arraste o modelo ou use **Girar modelo** para ver o equipamento de costas. **Usar personagem** salva a escolha neste dispositivo. **Voltar** descarta a prévia. Os dois usam os mesmos comandos e podem jogar na Estação Maré e nos seus modelos IFC ou GLB.

- **Desafio**. Ative os três relés âmbar com o emissor de pulso. Aproxime-se a cerca de 11 m, mire no cristal e dispare. Os relés ativados ficam verdes. Um disparo também desativa temporariamente uma sentinela terrestre. Três contatos custam a energia do personagem e o levam ao ponto de retorno.
- **Percurso**. Saia do cais e procure o primeiro relé perto da escada à esquerda. Suba à galeria. No caminho para o segundo relé há um vão de 1,60 m com as bordas pintadas. Você pode saltar ou contornar pelo fundo da laje. A segunda escada começa no fundo da galeria e sobe até o relé do mirante.
- **Sentinela de rasante**. No Desafio, uma sentinela alada patrulha o vão pintado da galeria. Quando as luzes piscarem em vermelho e o aviso soar, use o impulso lateral para sair da trajetória. Na curva de retorno, as asas se abrem e o núcleo fica verde-água. Um pulso nessa janela desativa a sentinela por 5,5 segundos. Nos modelos importados, ela aparece quando há espaço de voo entre pontos da missão.
- **Retorno**. Ativar um relé estando sobre um piso livre atualiza seu ponto de retorno. Se cair da estrutura, você volta a esse ponto e mantém os relés ativados.
- **Passeio**. Percorra a mesma estrutura com a movimentação completa, sem sentinelas ou objetivos. Use o alfinete ao lado de **Cenário atual** para escolher outra laje como ponto de partida.

### Inspecionar um modelo

Ao importar, escolha **Abrir para inspeção**. Também dá para inspecionar o cenário atual pelo ícone junto ao nome do modelo no menu. Se já estiver no **Passeio**, aperte **I** ou escolha **Inspecionar** no HUD ou na pausa para congelar a movimentação do personagem ou do drone. Em **Perspectiva**, arraste com o botão esquerdo para orbitar e com o direito para mover o enquadramento. Use a roda para aproximar ou afastar. Em **Planta**, nas elevações e na **Isométrica**, o arraste move a vista sem alterar a projeção ortográfica. **Enquadrar modelo** recentra a vista atual.

Clique ou toque em uma peça para destacá-la e abrir a ficha. No IFC, a ficha mostra nome, classe, tipo, pavimento, GlobalId e os conjuntos de propriedades e quantidades associados no arquivo. No GLB, mostra a malha atingida e seu nome, se houver. Use **Enquadrar peça** para aproximá-la. **Esc**, o botão de limpar ou um clique no vazio tiram a seleção sem alterar o modelo.

Na ficha, **Ocultar peça** remove a seleção e libera a visão e o clique sobre os elementos atrás dela. **Isolar peça** mantém só a peça selecionada visível e a enquadra para orbitar em volta dela. **Restaurar visibilidade**, na barra superior, desfaz essas ações manuais sem limpar os filtros de pavimento e categoria. A visibilidade também volta ao normal ao sair da inspeção. As colisões e o arquivo não são alterados.

Na barra **Corte**, escolha **Horizontal** para inspecionar pavimentos ou **Vertical X** ou **Vertical Z** para atravessar fachadas. Mova o controle de **Posição do corte**, indicado em metros no referencial do visualizador, onde Y é a altura. Use **Inverter lado** para trocar o que fica visível. Só é possível selecionar as partes que aparecem. **Desativar corte** remove o plano e mantém os filtros de ocultação ou isolamento. O recorte é visual e não afeta o arquivo nem a partida.

Em um IFC, abra **Pavimentos IFC** para navegar pelas peças com geometria, agrupadas por pavimento e classe do próprio arquivo. As peças sem vínculo espacial explícito aparecem em **Sem pavimento**. Os filtros alteram a vista. A busca por nome, GlobalId ou número da peça (#ID) restringe só os resultados do painel. Selecione uma peça na árvore para destacá-la e abrir a ficha. No modelo de exemplo **Pavilhão de Concreto**, escolha **Galeria → Lajes · IfcSlab** e procure por **Laje da galeria**. **Começar passeio neste pavimento** valida um piso associado, com espaço livre para o personagem. Se ele não existir, a inspeção permanece aberta.

Na barra **Visual**, **Arestas** realça os contornos e quinas sem mostrar as diagonais da malha. **Cores por classe IFC** dá uma cor consistente a cada classe e exibe a legenda. Peças sem classe usam cinza. **Transparência** permite regular a opacidade do modelo sem alterar o destaque da seleção. Troque entre os estilos mantendo filtros, seleção e corte. **Materiais originais** restaura a aparência do arquivo. Para conferir, filtre **Galeria → Lajes · IfcSlab** no **Pavilhão de Concreto**, selecione a laje e alterne os quatro estilos. Em GLB, use materiais originais, arestas ou transparência.

Use **Medir** e marque dois pontos na geometria visível. A prévia indica **Vértice**, **Aresta** ou **Superfície**. A tolerância do encaixe é medida na tela e não muda com o zoom. O painel mostra distância 3D, distância horizontal e desnível do primeiro ponto ao segundo, em **m**, **cm** ou **mm**. **Esc** cancela uma marcação incompleta. O botão de lixeira remove a medida da lista e da vista. As medidas valem para a sessão de inspeção e não alteram o modelo.

Para reproduzir, abra o **Pavilhão de Concreto** com a unidade declarada, selecione **Planta** e filtre **Galeria → Lajes · IfcSlab**. Marque os dois vértices de uma borda longa da laje para obter **12 m**, **1.200 cm** ou **12.000 mm**. O teste de navegação também importa um GLB em centímetros e mede a altura livre de **3 m** entre a aresta superior do piso e a inferior da viga na vista **Frontal**.

Abra ou recolha o **Minimapa** pelo botão ou pela tecla **M**. Em **Inspecionar**, escolha a planta geral ou um pavimento do IFC e use **Enquadrar no visualizador** para vê-lo em planta. Marque um ponto no mapa e escolha **Começar passeio aqui**. Se faltar piso ou espaço para o piloto, a inspeção permanece aberta. Durante o **Passeio** e o **Desafio**, a marca acompanha a posição e a direção da vista do piloto ou do drone, e o pavimento de referência muda com a altura do personagem. A planta do GLB mostra o contorno geral e as alturas, mesmo sem pavimentos cadastrados. As alturas são relativas à base do cenário e −Z é o topo da planta.

No **Pavilhão de Concreto**, escolha **Galeria** no minimapa, enquadre a planta e marque um ponto na laje superior. O teste de navegação também usa uma cópia do IFC com a escada desobstruída para verificar a troca de **Térreo** para **Galeria** enquanto o piloto caminha, sem reiniciar a partida.

Em **Vistas salvas → Nova vista**, dê um nome ao enquadramento atual. A vista conserva a câmera, o plano de corte, as peças ocultas ou isoladas, os filtros IFC e o estilo visual. Para incluir um apontamento, selecione uma peça IFC para vinculá-lo pelo GlobalId ou use **Marcar ponto 3D** na superfície visível. Clique no nome de uma vista para restaurá-la e encontrar a marca do apontamento. As vistas ficam neste navegador ou aplicativo. Renomear o arquivo mantém a lista, enquanto outro conteúdo ou outra escala física usa uma lista própria.

Para experimentar, importe `public/modelos/pavilhao-de-concreto.ifc` e selecione uma viga e um pilar próximos. Depois importe `public/modelos/estacao-mare.glb` (gerado por `npm run modelo`) e selecione uma malha. Saia com **Voltar ao personagem/drone** ou, sem peça selecionada, com **Esc**. A exploração retoma do mesmo ponto, sem recarregar o cenário.

### Recorde do Desafio

O cronômetro conta do início da partida até a ativação do último relé, com a pausa e o carregamento fora da contagem. A cada ativação, o painel mostra quanto tempo você ganhou ou perdeu diante da mesma etapa da sua melhor tentativa. A comparação segue a ordem das ativações, então você pode testar caminhos diferentes. A tela de vitória reúne os tempos acumulados de todos os relés.

Só uma vitória no Desafio pode definir um recorde. O melhor tempo fica salvo neste navegador para cada modelo, escala e ponto de partida. Ao reabrir o mesmo IFC ou GLB com a mesma escala, o jogo distribui os objetivos no mesmo lugar. Um arquivo diferente, ainda que tenha o mesmo nome, tem seu próprio recorde.

### Dano estrutural

Nos modos Passeio e Desafio, o HUD mostra a fração do material original que desapareceu durante a tentativa. A pausa também mostra os volumes de jogo em m³. A malha de referência é fixada em metros ao preparar o cenário. As superfícies abertas recebem uma camada de células. O interior dos sólidos é preenchido e peças coincidentes ocupam cada célula uma única vez. A resolução se adapta ao tamanho e à densidade do modelo. O percentual mede a geometria da partida.

No IFC, a medição usa as classes de elementos de construção e estrutura, incluindo paredes, lajes, vigas, pilares, fundações e escadas. No GLB, considera a geometria jogável visível e ignora objetos marcados com `extras.decorativo: true` ou `extras.structural: false`. O pulso das sentinelas e relés preserva o material. A tela inicial mostra o dano da última tentativa. As últimas 100 tentativas ficam neste navegador, com o modelo, modo, horário de término e volumes.

O dano pode chegar a **60%** em ambos os modos. Acima desse valor, o cronômetro para e a tentativa termina em derrota, mesmo que o último relé seja ativado na mesma jogada. A pausa, o drone e o retorno ao checkpoint preservam o dano. **Tentar novamente** restaura a estrutura original e reinicia no ponto de partida da fase, com o cronômetro e o dano zerados.

### Controles

| Ação | Teclado e mouse | Controle com layout PlayStation |
| --- | --- | --- |
| Andar | W, A, S, D | Analógico esquerdo |
| Correr | Shift + movimento | Analógico até o fim ou L3 + movimento |
| Olhar | Mouse ou setas | Analógico direito |
| Saltar | Espaço | ✕ |
| Subir quando pendurado na borda | Apertar Espaço de novo | Apertar ✕ de novo |
| Soltar a borda | Mover para longe da laje | Analógico para longe da laje |
| Dar impulso na direção do movimento | E + WASD | □ + analógico esquerdo |
| Escanear relé em voo (Desafio) | E | □ |
| Pilotar ou recolher o drone | V | △ (Y no Xbox) |
| Acionar o propulsor do drone | Segurar Espaço | Segurar ✕ ou R1 (A ou RB no Xbox) |
| Mirar | Segure o botão direito ou Q | Segure L2 |
| Disparar | Botão esquerdo ou F | R2 |
| Recentrar a câmera | C | R3 |
| Pausar | Esc | Options |
| Navegar no menu | Tab, setas e Enter | Direcional e ✕. ○ volta |

No Desafio, a câmera fica sobre o ombro direito e deixa o personagem à esquerda da mira. Segure o botão direito para aproximar a câmera. Com ele pressionado, clique com o esquerdo para um pulso ou segure para uma sequência. No controle, a mesma combinação usa L2 e R2. O tiro livre funciona com o botão esquerdo sozinho. Se a câmera encostar em uma parede, o personagem fica translúcido para deixar o alvo visível.

Com a mira levantada, o tronco acompanha o ponto visado e as pernas seguem a direção do movimento. Mantenha o botão direito ou L2, escolha a direção com WASD ou o analógico esquerdo e use **E** ou **□** para dar um impulso. Você pode disparar durante o deslocamento. O ponto que estava sob a mira permanece enquadrado durante o impulso até você mover o mouse, usar o analógico direito ou soltar a mira. Sem direção de movimento, o impulso segue para a frente.

Em degraus, a câmera suaviza a variação de altura. Ao passar junto de um pilar ou atravessar um recorte, ela se aproxima do personagem e recupera a distância gradualmente. A frenagem e o pouso mudam a postura do piloto. Quedas maiores produzem um som mais forte e levantam poeira no ponto de contato.

Se o salto ficar curto, continue avançando em direção à laje. O personagem se agarra quando as mãos alcançam uma borda com espaço para subir. Isso também funciona nos modelos importados.

Um toque dá um salto curto. Segure o botão para alcançar mais altura. Você pode usar um impulso no ar antes do próximo pouso. Se o navegador liberar o mouse, clique no cenário para capturá-lo novamente. No menu do jogo, **Controles** mostra os comandos. Para detectar o gamepad, pressione um botão após conectá-lo. O mapeamento usa o padrão Web Gamepad.

### Emissor de recorte

Na Estação Maré, experimente o **painel verde à frente do cais**. A pé, equipe o emissor com **2** ou **→** no direcional. O anel na superfície indica a posição e o tamanho da abertura. Aproxime-se até ele aparecer. **1** ou **←** volta ao pulso.

- **Toque e solte** o botão esquerdo, **F** ou **R2** para abrir uma passagem de **1,20 m** para o drone.
- **Segure por 0,55 s** até o anel aumentar e solte para abrir uma passagem de **2,30 m** para o personagem. Numa parede, mire perto da altura do tronco para alcançar a abertura a pé.
- No **Desafio**, cada tentativa começa com **duas cargas grandes**. Um recorte grande concluído consome uma carga. As pequenas são livres. No **Passeio**, os dois tamanhos são livres.

A ferramenta alcança superfícies a até 12 m do personagem e atravessa até 2,5 m da peça atingida. O painel do cais e as lajes da Estação aceitam recortes. No IFC, o jogo identifica paredes e lajes. No GLB, marque a malha sólida (ou seu grupo) com `extras.recortavel: true`. Use uma malha estática fechada com um material por primitiva. O recorte altera a cópia da partida, entra no medidor de dano e permanece ao alternar para o drone. Ao iniciar outra tentativa, a geometria é restaurada.

### Pilotar o drone

No **Desafio**, pressione **E** ou **□** em voo para escanear o relé pendente mais próximo em um raio de **30 m** do drone. A marca atravessa lajes e paredes e dura **12 segundos de jogo**, inclusive depois de recolher o drone. A distância parte de quem você controla, e o desnível sempre usa o piloto como referência. A marca desaparece ao energizar o relé.

O drone de exploração começa equipado na mochila. A opção **Drone equipado** no menu e **Drone de exploração** na pausa permitem mudar essa escolha. Ela fica salva neste navegador. O equipamento está disponível no **Passeio** e no **Desafio**, tanto na Estação Maré quanto nos seus modelos IFC e GLB.

Pressione **V** ou **△** para lançar o drone e assumir a câmera dele. Use **WASD** ou o analógico esquerdo para voar na direção da câmera, e o mouse ou o analógico direito para olhar. Segure **Espaço**, **✕** ou **R1** para aplicar empuxo. O R1 deixa o polegar livre para girar a câmera. Ao soltar, o motor corta e a gravidade traz o drone de volta. Toques curtos ajudam a dosar a altura. **Shift** ou **L3** permitem voar mais rápido. O painel mostra a altura em relação à decolagem. Pressione **V** ou **△** novamente para recolher o drone e retomar o personagem onde ele ficou.

Experimente subir ao lado da galeria e pousar sobre a laje. Se o drone cair para fora do cenário, ele volta à mochila. No Desafio, as sentinelas continuam patrulhando e um contato com o piloto devolve o controle ao personagem. O emissor de pulso é operado a pé.

## Abrir seu modelo

1. No menu inicial ou na pausa, clique em **Abrir modelo** e escolha um arquivo `.glb` ou `.ifc`. Também é possível arrastá-lo para o menu.
2. Confira a **unidade de comprimento**. O GLB começa em metros. Se os números da sua exportação representam centímetros ou milímetros, selecione **cm** ou **mm**. Para IFC, **Usar unidade do IFC** lê a unidade de comprimento declarada no projeto. Também é possível substituí-la. Se a declaração estiver ausente ou não for reconhecida, escolha a unidade manualmente.
3. A largura, a profundidade e a altura mostram as dimensões totais do modelo no jogo, em metros. Uma laje com **12 000 mm** de largura deve aparecer com **12,00 m**. A conversão vale para a estrutura inteira, inclusive posições de peças, colisões e caminhos. O tamanho e a velocidade do personagem permanecem em escala humana.
4. **Abrir para inspeção** mostra a geometria na unidade confirmada, mesmo sem piso caminhável. **Passeio a pé** e **Desafio** preparam a física e as rotas apenas quando acionados e reaproveitam o modelo já aberto. Se faltar espaço para caminhar, a câmera continua disponível. Use **Ajustar unidade** para reaproveitar o arquivo ou **Abrir outro modelo** para trocá-lo.
5. **Importar e jogar** tenta iniciar no modo atual. **Abrir no menu** permite escolher o modo e marcar uma laje pelo alfinete. O espaço no ponto marcado é conferido ao iniciar a partida. Cancelar uma importação aberta durante a pausa permite retomar a partida anterior.

No Desafio, o jogo distribui até três relés e cria patrulhas nas superfícies alcançáveis a partir da área inicial. Um piso pequeno pode oferecer apenas passeio. O ícone de retorno junto ao nome do modelo restaura a Estação Maré.

### Testar com o IFC incluído

Abra **`public/modelos/pavilhao-de-concreto.ifc`** no repositório ou **`dist/modelos/pavilhao-de-concreto.ifc`** no ZIP de navegador. O arquivo IFC4 foi modelado em milímetros. Com **Usar unidade do IFC**, a tela deve mostrar **12,00 m de largura, 8,00 m de profundidade e 3,40 m de altura**. O pavilhão tem duas lajes, seis pilares, duas vigas e uma escada com 18 degraus. A abertura da laje da galeria é um recorte IFC. Use o ponto de partida no térreo para subir a escada até a galeria.

### Arquivos aceitos

- **IFC-SPF (`.ifc`)**. O leitor local triangula os elementos físicos e aplica posicionamentos e aberturas. Volumes de espaço e objetos auxiliares de abertura ficam fora da colisão. Arquivos de teste incluem IFC2x3, IFC4 e IFC4.3 ADD2. Exporte as representações 3D dos elementos. Para um arquivo IFCZIP, extraia o `.ifc` antes de abrir.
- **GLB 2.0 estático (`.glb`)**. Use superfícies triangulares, Y para cima e texturas incorporadas. Draco e Meshopt têm decodificação local. Para texturas KTX2 obrigatórias, reexporte com PNG ou JPEG. Um modelo analítico de barras precisa de seções ou superfícies para formar um piso.
- **Capacidade inicial** de 64 MiB por arquivo, 400 mil triângulos de colisão e 2,5 km de diagonal após a conversão. Para modelos maiores, exporte os pavimentos ou elementos que deseja explorar. O arquivo importado e a partida ficam em memória. A leitura do IFC acontece no computador, usando o decodificador incluído no ZIP.

## Desenvolver

Use Node.js 22.12 ou mais recente.

```bash
npm ci
npm run dev
```

Acesse o endereço que o Vite imprimir. `npm test` verifica os comandos, a troca de piloto, o voo e as colisões do drone. `npm run check` verifica o TypeScript. `npm run build` atualiza `dist`. O desenvolvimento e o build geram a Estação Maré automaticamente. Para exportar o GLB separadamente, rode `npm run modelo`.

Para verificar a transição entre inspeção e jogo no navegador, rode `npx playwright install chromium`, `npm run build` e `npm run test:navigation`. O teste usa o pacote compilado, registra o tempo até o primeiro quadro após confirmar a unidade e verifica que a física começa só quando é solicitada. A variável `EXPLORA_CHROMIUM` permite usar um executável Chromium já instalado.

O menu e o HUD usam React e TypeScript. O leitor web-ifc roda em um Web Worker e entrega a geometria local ao jogo. Three.js renderiza a obra, o personagem e os efeitos. Rapier controla a cápsula do jogador e os impactos. Recast/Detour calcula as rotas das sentinelas. A física avança em passos fixos de 1/60 s. O avatar, as sentinelas, o cenário e os sons foram gerados para este jogo.

O diretório `src-tauri` contém o projeto desktop Tauri 2. Com os pré-requisitos de Rust e da plataforma instalados, use `npm run desktop:dev` para desenvolver em janela nativa ou `npm run desktop:build` para gerar o pacote local. O fluxo de distribuição usa a mesma revisão do código para os três pacotes. [Pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/)

As notas versionadas ficam em [`.github/release-notes`](.github/release-notes). Ao adicionar ou alterar a nota correspondente à versão na `master`, o GitHub Actions testa o jogo, compila os três pacotes e reúne os arquivos e suas somas SHA-256 em uma release em rascunho. Por padrão, a publicação é manual no GitHub. Para autorizar a publicação de uma versão específica no mesmo push da nota, adicione `.github/release-notes/vX.Y.Z.publish` contendo apenas `vX.Y.Z`. Nesse caso, o fluxo verifica a revisão e as somas dos pacotes anexados antes de publicar. Executar o fluxo pela aba Actions não autoriza a publicação.

Os créditos e as licenças dos componentes de terceiros distribuídos estão em [`public/TERCEIROS.txt`](public/TERCEIROS.txt).
