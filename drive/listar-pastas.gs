/**
 * Gera um CSV ligando cada coleta à sua pasta de fotos no Google Drive.
 * Só é necessário se você quiser links diretos — sem isso, o app já acha as
 * fotos procurando pelo código no Drive (o botão 🔍 de cada coleta).
 *
 * Como usar:
 *   1. Abra a pasta "Specimens" no Drive e copie o id da URL:
 *      drive.google.com/drive/folders/ESTE_TRECHO_AQUI
 *   2. Vá em script.google.com → Novo projeto → cole este arquivo inteiro.
 *   3. Troque ID_DA_PASTA abaixo pelo id copiado.
 *      (Se suas fotos ficam dentro de subpastas por expedição — ex.: "Ducke 2026/TAJ102" —
 *      mude RECURSIVO para true.)
 *   4. Executar → autorize o acesso ao seu Drive (é o seu próprio script).
 *   5. O arquivo "pastas-fotos.csv" aparece na raiz do seu Drive. Baixe.
 *   6. No app: aba Coletas → Importar planilha → escolha o CSV →
 *      em "Modo", selecione "Completar registros existentes (casar pelo código)".
 *
 * Pastas com sufixo (TAJ102A, TAJ102B) não casam com nenhum registro e vão
 * aparecer como "não encontrados" — tudo bem: para essas coletas o botão 🔍
 * continua funcionando e mostra todas as subpastas de uma vez.
 */
function gerarCSV() {
  var ID_DA_PASTA = "COLE_O_ID_AQUI";
  var RECURSIVO = false; // mude para true para vasculhar subpastas de expedição (ex.: "Ducke 2026/TAJ102")
  var PROFUNDIDADE_MAX = 10;

  var raiz = DriveApp.getFolderById(ID_DA_PASTA);
  var linhas = ['"Coleta";"Pasta de fotos"'];
  var total = 0;

  // Código típico de coleta (ex.: TAJ102, TAJ102A, JPMA-45); exclui sufixo de ano (2026)
  var pareceCodigo = /^[A-Za-z]{2,5}[-_]?\d{1,5}[A-Za-z]?$/;
  var terminaComAno = /(?:^|[\s_-])(?:19|20)\d{2}$/;

  function adicionar(pasta, nome) {
    var url = "https://drive.google.com/drive/folders/" + pasta.getId();
    linhas.push('"' + nome.replace(/"/g, '""') + '";"' + url + '"');
    total++;
  }

  function listarFilhas(pasta) {
    var it = pasta.getFolders();
    var lista = [];
    while (it.hasNext()) lista.push(it.next());
    return lista;
  }

  function visitarLista(filhas, prof) {
    if (prof > PROFUNDIDADE_MAX) return;
    for (var i = 0; i < filhas.length; i++) {
      var pasta = filhas[i];
      var nome = pasta.getName().trim();
      if (!RECURSIVO) {
        if (!/\d/.test(nome)) continue;          // ignora "pending" e afins
        adicionar(pasta, nome);
        continue;
      }
      // Em modo recursivo: verifica se há subpastas com dígitos (ex.: expedição contendo TAJ___)
      var subpastas = listarFilhas(pasta);
      var temSubComDigito = false;
      var temSubamostra = false;
      var prefixo = nome.toLowerCase();
      for (var j = 0; j < subpastas.length; j++) {
        var subNome = subpastas[j].getName().trim();
        if (/\d/.test(subNome)) {
          temSubComDigito = true;
          if (subNome.toLowerCase().indexOf(prefixo) === 0) temSubamostra = true;
        }
      }
      // Pasta contêiner de expedição (ex.: "Ducke 2026", "ZF-2", "PDBFF 2026" com "TAJ102" dentro):
      // só desce sem listar a expedição; pastas folha ou pai de subamostras ("TAJ102" → "TAJ102A") entram.
      var ehCodigoPai = pareceCodigo.test(nome) && !terminaComAno.test(nome) && temSubamostra;
      if (/\d/.test(nome) && (!temSubComDigito || ehCodigoPai)) {
        adicionar(pasta, nome);
      }
      if (subpastas.length) {
        visitarLista(subpastas, prof + 1);
      }
    }
  }

  visitarLista(listarFilhas(raiz), 0);

  var csv = "\uFEFF" + linhas.join("\r\n");
  var antigos = DriveApp.getFilesByName("pastas-fotos.csv");
  while (antigos.hasNext()) antigos.next().setTrashed(true);
  DriveApp.createFile("pastas-fotos.csv", csv, MimeType.CSV);

  Logger.log(total + " pastas exportadas para pastas-fotos.csv");
}
