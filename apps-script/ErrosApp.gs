/**
 * Erros na hora de bater o ponto, para o admin enxergar o que antes sumia:
 * - APARELHO: o celular/tablet anota o erro (sem internet, câmera, GPS, servidor fora do ar...) e guarda
 *   no próprio aparelho até conseguir enviar. Chega aqui por apiRegistrarErros, às vezes horas depois.
 * - SERVIDOR: erro que o servidor devolveu numa chamada de ponto (ex.: "Sistema ocupado"), anotado no doPost.
 * Batida recusada por rosto/raio NÃO entra aqui: já fica na aba Batidas (tela Recusadas).
 * Aba nova "ErrosApp", criada sozinha na primeira vez.
 */
var ERROS_POR_CHAMADA = 30;
var ERROS_POR_HORA = 300;                // trava contra enxurrada (aparelho em loop)
var ERROS_FN_SERVIDOR = { apiBaterPonto: 1, apiTotemBater: 1, apiCadastrarRosto: 1, apiTotemEstado: 1 };
var _erroJaRegistrado = false;           // baterPonto_ liga quando a recusa já foi para a aba Batidas

/** Texto seguro para a planilha (sem fórmula, tamanho limitado). */
function textoErro_(v, max) {
  var s = String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0008\u000B-\u001F]/g, ' ').slice(0, max || 300);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function gravarErros_(linhas) {
  if (!linhas.length) return 0;
  var chave = kc_('erros_hora_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMddHH'));
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get(chave) || 0);
  if (n >= ERROS_POR_HORA) return 0;
  linhas = linhas.slice(0, ERROS_POR_HORA - n);
  cache.put(chave, String(n + linhas.length), 3700);
  var cab = CAB.ErrosApp, a = aba_('ErrosApp');
  var dados = linhas.map(function (o) { return cab.map(function (c) { return o[c] === undefined ? '' : o[c]; }); });
  a.getRange(a.getLastRow() + 1, 1, dados.length, cab.length).setValues(dados);
  return dados.length;
}

/**
 * Público (o erro pode ser antes do login ou no totem). lista = [{ k, quando (ms do aparelho), acao, tipo, erro,
 * semInternet, login, nome, origem, tela, versao, aparelho }]. token (opcional) confirma quem é.
 * Devolve os "k" gravados, para o aparelho tirar da fila.
 */
function apiRegistrarErros(lista, token) {
  if (!Array.isArray(lista)) throw new Error('Lista inválida.');
  lista = lista.slice(0, ERROS_POR_CHAMADA);
  var quem = null;
  if (token) { try { quem = sessao_(token); } catch (e) {} }
  var agora = new Date();
  var chaves = lista.map(function (x) { return String((x && x.k) || ''); });   // inválidos também saem da fila
  var linhas = lista.filter(function (x) { return x && typeof x === 'object' && x.erro; }).map(function (x) {
    var q = Number(x.quando), dq = isNaN(q) || q <= 0 ? null : new Date(q);
    var totem = String(x.origem) === 'TOTEM';
    return {
      data_hora_servidor: agora,
      data_hora_aparelho: dq && Math.abs(dq - agora) < 400 * 864e5 ? dq : '',
      usuario: textoErro_(quem && !totem ? quem.login : x.login, 60),
      nome: textoErro_(quem && !totem ? quem.nome : x.nome, 80),
      origem: totem ? 'TOTEM' : 'APP',
      lado: 'APARELHO',
      acao: textoErro_(x.acao, 40),
      tipo: textoErro_(x.tipo, 30),
      erro: textoErro_(x.erro, 500),
      sem_internet: x.semInternet ? 'SIM' : 'NÃO',
      tela: textoErro_(x.tela, 30),
      versao_app: textoErro_(x.versao, 30),
      aparelho: textoErro_(x.aparelho, 250)
    };
  });
  gravarErros_(linhas);
  return chaves;
}

/** Chamado pelo doPost quando uma função de ponto falha no servidor. Nunca lança. */
function registrarErroServidor_(fn, args, mensagem) {
  try {
    if (!ERROS_FN_SERVIDOR[fn] || _erroJaRegistrado) return;
    var m = String(mensagem || '');
    if (m.indexOf('TOTEM_DESLIGADO') >= 0) return;
    var totem = fn.indexOf('apiTotem') === 0, c = null, dados = {};
    dados = (totem ? args[2] : args[1]) || {};
    try { c = totem ? colaboradorPorId_(args[1]) : sessao_(args[0]); } catch (e) {}
    gravarErros_([{
      data_hora_servidor: new Date(), data_hora_aparelho: '',
      usuario: c ? c.login : '', nome: c ? c.nome : '', origem: totem ? 'TOTEM' : 'APP', lado: 'SERVIDOR',
      acao: fn, tipo: textoErro_(dados && dados.tipo, 30), erro: textoErro_(m, 500), sem_internet: 'NÃO',
      tela: '', versao_app: '', aparelho: textoErro_(dados && dados.dispositivo, 250)
    }]);
  } catch (e) { console.error(e); }
}

/** Admin: erros dos últimos N dias (mais novos primeiro). */
function apiAdminErrosApp(token, dias) {
  sessao_(token, true);
  var a = ss_().getSheetByName('ErrosApp');
  if (!a || a.getLastRow() < 2) return [];
  var limite = new Date(Date.now() - (Number(dias) || 30) * 864e5);
  var n = a.getLastRow(), ini = Math.max(2, n - 3000);
  var cab = CAB.ErrosApp, I = {}; cab.forEach(function (h, i) { I[h] = i; });
  return a.getRange(ini, 1, n - ini + 1, cab.length).getValues()
    .filter(function (l) { return l[I.data_hora_servidor] instanceof Date && l[I.data_hora_servidor] >= limite; })
    .reverse().slice(0, 300).map(function (l) {
      var ap = l[I.data_hora_aparelho] instanceof Date ? l[I.data_hora_aparelho] : null, sv = l[I.data_hora_servidor];
      return {
        quando: dataHoraStr_(ap || sv),
        chegou: ap && Math.abs(sv - ap) > 3 * 60000 ? dataHoraStr_(sv) : '',
        nome: String(l[I.nome] || l[I.usuario] || ''), origem: l[I.origem], lado: l[I.lado], acao: l[I.acao],
        tipo: (typeof NOME_TIPO !== 'undefined' && NOME_TIPO[l[I.tipo]]) || l[I.tipo], erro: l[I.erro], semInternet: l[I.sem_internet] === 'SIM'
      };
    });
}

/**
 * Público: o app avisa que foi aberto (aba Log, ação ABRIU_APP). Serve para saber se um celular chega ao sistema,
 * com qual versão e de qual aparelho (id aleatório do aparelho, porque o Android esconde o modelo).
 * info = { aparelho (id), versao, modo ('instalado' | 'navegador'), tela, ua, login }. token (opcional) confirma quem é.
 */
var ABERTURAS_POR_HORA = 200;
function apiAbriuApp(info, token) {
  info = info && typeof info === 'object' ? info : {};
  ss_();   // cliente que não existe: devolve o erro, para o app esquecer o link errado
  var chave = kc_('aberturas_hora_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMddHH'));
  var cache = CacheService.getScriptCache(), n = Number(cache.get(chave) || 0);
  if (n >= ABERTURAS_POR_HORA) return false;
  cache.put(chave, String(n + 1), 3700);
  var quem = null;
  if (token) { try { quem = sessao_(token); } catch (e) {} }
  var detalhe = [
    textoErro_(info.versao, 20), 'aparelho ' + textoErro_(info.aparelho, 12), textoErro_(info.modo, 12),
    'tela ' + textoErro_(info.tela, 20), quem ? '' : 'sem sessão', textoErro_(info.ua, 160)
  ].filter(String).join(' · ');
  log_(quem ? quem.login : textoErro_(info.login, 60), 'ABRIU_APP', detalhe);
  return true;
}
