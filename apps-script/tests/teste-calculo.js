// Teste local do cálculo de ajustes (stubs do Apps Script). Uso: node teste-calculo.js
const fs = require('fs'), vm = require('vm');
const ctx = {
  console, Date, Math, Number, String, Object, Array, JSON, isNaN,
  Utilities: {
    formatDate(d, tz, f) { // America/Recife = UTC-3 fixo
      const x = new Date(d.getTime() - 3 * 3600e3), p = n => ('0' + n).slice(-2);
      const m = { yyyy: x.getUTCFullYear(), MM: p(x.getUTCMonth() + 1), dd: p(x.getUTCDate()), HH: p(x.getUTCHours()), mm: p(x.getUTCMinutes()), ss: p(x.getUTCSeconds()) };
      return f.replace(/yyyy|MM|dd|HH|mm|ss/g, k => m[k]);
    }
  },
  CacheService: { getScriptCache: () => ({ get() { return null; }, remove() {}, put() {}, putAll() {}, getAll() { return {}; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }
};
vm.createContext(ctx);
['Util.gs', 'Ponto.gs', 'Calculo.gs', 'Ajustes.gs', 'Painel.gs', 'Admin.gs'].forEach(f => vm.runInContext(fs.readFileSync(require('path').join(__dirname, '..') + '/' + f, 'utf8'), ctx, { filename: f }));

const D = (iso, hm) => new Date(iso + 'T' + hm + ':00-03:00');
const colab = { id: 'C1', nome: 'Teste', id_jornada: 'PADRAO', salario_padrao: 1800, passagem_dia: 8.2, abono_qtd: 0, desconto_pct: '', ativo: 'SIM' };
let linhas = [];
const B = ctx.CAB.Batidas;
function lin(tipo, iso, hm, extra) {
  const o = Object.assign({ id: Math.random(), id_colaborador: 'C1', nome: 'Teste', tipo, data_hora_servidor: D(iso, hm), status: 'OK' }, extra || {});
  return B.map(c => o[c] === undefined ? '' : o[c]);
}
vm.runInContext(`
  var __linhas = [];
  var __jornadas = [{ id_jornada: 'PADRAO', horas_seg_sex: 8, horas_sabado: 4, horas_domingo: 8 }];
  function aba_(n) { return { getLastRow: function () { return n === 'Batidas' ? __linhas.length + 1 : 1; }, getRange: function () { return { getValues: function () { return __linhas; } }; } }; }
  function lerObjetos_(n) {
    if (n === 'Colaboradores') return [__colab];
    if (n === 'Jornadas') return __jornadas;
    if (n === 'Feriados') return [];
    if (n === 'TiposAjuste') return TIPOS_PADRAO.map(function (t) { return Object.assign({}, t); });
    return [];
  }
  function cfg_(k, p) { return p; }
`, ctx);
ctx.__colab = colab;

function dia(batidas, iso) {
  ctx.__linhas = batidas;
  const r = vm.runInContext('calcularBruto_({})', ctx);
  return r.dias.filter(d => d.data === iso)[0];
}
const QUA = '2026-11-04', SAB = '2026-11-07';   // quarta e sábado
let falhas = 0;
function esperar(nome, d, exp) {
  const ok = Object.keys(exp).every(k => JSON.stringify(d[k]) === JSON.stringify(exp[k]));
  if (!ok) falhas++;
  console.log((ok ? 'OK    ' : 'FALHA ') + nome, ok ? '' : JSON.stringify({ obtido: ['horas', 'saldo', 'pagos', 'passagem', 'ajustes'].reduce((a, k) => (a[k] = d[k], a), {}), esperado: exp }));
}
esperar('Abonar falta (qua)', dia([lin('ABONAR_FALTA', QUA, '12:00')], QUA), { horas: 8, saldo: 0, pagos: 1, passagem: 0, ajustes: ['Abonar falta'] });
esperar('Abonar falta (sáb)', dia([lin('ABONAR_FALTA', SAB, '12:00')], SAB), { horas: 4, saldo: 0, pagos: 1, passagem: 0 });
esperar('Abonar metade (qua)', dia([lin('ABONAR_METADE', QUA, '12:00')], QUA), { horas: 4, saldo: -4, pagos: 1, passagem: 8.2, ajustes: ['Abonar metade'] });
esperar('Abonar metade (sáb)', dia([lin('ABONAR_METADE', SAB, '12:00')], SAB), { horas: 2, saldo: -2, pagos: 1, passagem: 8.2 });
esperar('Folga do banco (qua)', dia([lin('RETIRAR_BANCO', QUA, '12:00')], QUA), { horas: -8, saldo: -8, pagos: 1, passagem: 0, ajustes: ['Folga do banco -8:00'] });
esperar('Folga do banco (sáb)', dia([lin('RETIRAR_BANCO', SAB, '12:00')], SAB), { horas: -4, saldo: -4, pagos: 1, passagem: 0 });
esperar('Somar 2,5h ao banco', dia([lin('ADICIONAR_BANCO', QUA, '12:00', { ajuste_horas: 2.5 })], QUA), { horas: null, saldo: 2.5, pagos: 0, passagem: 0, ajustes: ['Somar horas ao banco 2:30'] });
esperar('Tirar 1h do banco', dia([lin('ADICIONAR_BANCO', QUA, '12:00', { ajuste_horas: -1 })], QUA), { saldo: -1, pagos: 0 });
// dia normal 08:00–17:00 com 1h de almoço = 8h, saldo 0, e abonos combinados
const normal = [lin('ENTRADA', QUA, '08:00'), lin('SAIDA_INTERVALO', QUA, '12:00'), lin('VOLTA_INTERVALO', QUA, '13:00'), lin('SAIDA', QUA, '17:00')];
esperar('Dia normal', dia(normal, QUA), { horas: 8, saldo: 0, pagos: 1, passagem: 8.2 });
esperar('Dia normal + abonar metade', dia(normal.concat([lin('ABONAR_METADE', QUA, '12:00')]), QUA), { horas: 12, saldo: -4, pagos: 2 });
esperar('Saída 16h (-1h) + Abonar Horas', dia([lin('ENTRADA', QUA, '08:00'), lin('SAIDA_INTERVALO', QUA, '12:00'), lin('VOLTA_INTERVALO', QUA, '13:00'), lin('SAIDA', QUA, '16:00', { observacao: 'Abonar Horas - consulta' })], QUA), { horas: 7, saldo: 0 });
esperar('Sem almoço + Abonar Almoço', dia([lin('ENTRADA', QUA, '08:00'), lin('SAIDA', QUA, '17:00', { observacao: 'Abonar Almoço' })], QUA), { horas: 9, saldo: 0 });

// tipo personalizado: "Abonar 2h (consulta)" = horas informadas, banco recebe o mesmo, não paga dia
ctx.TIPOS_PADRAO.push({ codigo: 'X1', rotulo: 'Abonar 2h', chip: 'Abonar 2h', horas_modo: 'INFORMADO', saldo_modo: 'HORAS', paga_dia: 'NÃO', passagem: 'NÃO', sistema: 'PERSONALIZADO', ativo: 'SIM' });
const saida6 = [lin('ENTRADA', QUA, '08:00'), lin('SAIDA_INTERVALO', QUA, '12:00'), lin('VOLTA_INTERVALO', QUA, '13:00'), lin('SAIDA', QUA, '15:00')];
esperar('Personalizado: saiu 15h (−2h) + abonar 2h', dia(saida6.concat([lin('X1', QUA, '12:00', { ajuste_horas: 2 })]), QUA), { horas: 8, saldo: 0, pagos: 1, ajustes: ['Abonar 2h 2:00'] });

// jornada com vigência: a nova (8,4 / 8) vale a partir de 14/12; o sábado 12/12 continua com 4 h
const ANTES = '2026-12-12', DEPOIS = '2026-12-19', SEG = '2026-12-14';
vm.runInContext(`__jornadas = [
  { id_jornada: 'PADRAO', horas_seg_sex: 8.4, horas_sabado: 8, horas_domingo: 8, vigente_desde: '2026-12-14' },
  { id_jornada: 'PADRAO', horas_seg_sex: 8, horas_sabado: 4, horas_domingo: 8, vigente_desde: '' }]`, ctx);
const sab = iso => [lin('ENTRADA', iso, '09:00'), lin('SAIDA', iso, '14:00')];
esperar('Vigência: sábado antes da mudança usa a jornada antiga (4 h)', dia(sab(ANTES), ANTES), { horas: 5, saldo: 1 });
esperar('Vigência: sábado depois usa a nova (8 h)', dia(sab(DEPOIS), DEPOIS), { horas: 5, saldo: -3 });
esperar('Vigência: segunda do dia da mudança já usa a nova', dia([lin('RETIRAR_BANCO', SEG, '12:00')], SEG), { saldo: -8.4 });
esperar('Tirar horas: rótulo diz "Tirar", não "Somar"', dia([lin('ADICIONAR_BANCO', QUA, '12:00', { ajuste_horas: -8 })], QUA), { saldo: -8, ajustes: ['Tirar horas do banco -8:00'] });
vm.runInContext(`__jornadas = [{ id_jornada: 'PADRAO', horas_seg_sex: 8, horas_sabado: 4, horas_domingo: 8, vigente_desde: new Date('2026-12-20T12:00:00-03:00') }]`, ctx);
esperar('Vigência: só uma linha, com data futura, vale também para trás', dia(sab(ANTES), ANTES), { saldo: 1 });

// painel do dia: folga do banco não pode aparecer como "Abonado"
vm.runInContext(`__jornadas = [{ id_jornada: 'PADRAO', horas_seg_sex: 8.4, horas_sabado: 8.4, horas_domingo: 8 }];
  function sessao_() { return { login: 'admin' }; }`, ctx);
function painel(linhas) { ctx.__linhas = linhas; return vm.runInContext(`apiAdminHoje('t', '${QUA}')`, ctx); }
function esperarPainel(nome, linhas, situacao, ajustes, cont) {
  const r = painel(linhas), p = r.lista[0];
  esperar('Painel: ' + nome, { situacao: p.situacao, status: p.status, ajustes: p.ajustes, cont: [r.contagem.abonado, r.contagem.folgaBanco, r.contagem.folga] },
    { situacao, ajustes, cont });
}
esperarPainel('folga do banco', [lin('RETIRAR_BANCO', QUA, '12:00', { observacao: 'FOLGA' })], 'Folga do banco', ['Folga do banco -8:24 (FOLGA)'], [1, 1, 0]);
esperarPainel('folga da escala', [lin('ABONAR_FALTA', QUA, '12:00', { observacao: 'FOLGA DA ESCALA 5X2' })], 'Folga', ['Abonar falta (FOLGA DA ESCALA 5X2)'], [1, 0, 1]);
esperarPainel('atestado', [lin('ABONAR_FALTA', QUA, '12:00', { observacao: 'ATESTADO' })], 'Abonado', ['Abonar falta (ATESTADO)'], [1, 0, 0]);
esperarPainel('desconto em dobro fica visível', [lin('ADICIONAR_BANCO', QUA, '12:00', { observacao: 'FOLGA', ajuste_horas: -8 }), lin('RETIRAR_BANCO', QUA, '12:00', { observacao: 'FOLGA' })],
  'Folga do banco', ['Tirar horas do banco -8:00 (FOLGA)', 'Folga do banco -8:24 (FOLGA)'], [1, 1, 0]);
esperarPainel('dia trabalhado', normal, 'Saiu', [], [0, 0, 0]);

// aviso de repetido e botão "anular"
vm.runInContext(`var SpreadsheetApp = { flush: function () {} };
  LockService = { getScriptLock: function () { return { tryLock: function () { return true; }, waitLock: function () {}, releaseLock: function () {} }; } };
  function colaboradorPorId_(id) { return id === 'C1' ? __colab : null; }
  function log_() {}
  function atualizarLinha_(aba, linha, c) { __linhas[linha - 2][CAB.Batidas.indexOf('status')] = c.status; }`, ctx);
ctx.__linhas = [lin('ADICIONAR_BANCO', QUA, '12:00', { id: 'a1', observacao: 'FOLGA', ajuste_horas: -8 }), lin('RETIRAR_BANCO', QUA, '12:00', { id: 'a2' }),
  lin('OBSERVACAO', QUA, '12:00', { id: 'a3', observacao: 'AVISO' }), lin('ENTRADA', QUA, '08:00', { id: 'b1' }), lin('RETIRAR_BANCO', SAB, '12:00', { id: 'a4' })];
const roda = s => { try { return vm.runInContext(s, ctx); } catch (e) { return 'ERRO: ' + e.message; } };
const ids = () => roda(`apiAdminAjustesDia('t', 'C1', '${QUA}')`).map(x => x.id + (x.soma ? '+' : ''));
esperar('Ajustes do dia: só os do dia, sem batidas', { v: ids() }, { v: ['a1+', 'a2+', 'a3'] });
const saldoQua = () => roda('calcularBruto_({})').dias.filter(d => d.data === QUA)[0].saldo;
esperar('Em dobro: desconta 16h24', { v: Math.round(saldoQua() * 100) / 100 }, { v: -16.4 });
roda(`apiAdminAnularAjuste('t', 'a1')`);
esperar('Anulado some da lista e do banco (fica 8h24)', { v: ids(), s: saldoQua(), n: ctx.__linhas.length }, { v: ['a2+', 'a3'], s: -8.4, n: 5 });
esperar('Anular de novo / batida / inexistente dá erro', { v: ['a1', 'b1', 'zz', ''].map(i => String(roda(`apiAdminAnularAjuste('t', '${i}')`)).indexOf('ERRO')) }, { v: [0, 0, 0, 0] });
esperar('Painel devolve o id para anular', { v: roda(`apiAdminHoje('t', '${QUA}')`).lista[0].lancamentos.map(x => x.id) }, { v: ['a2', 'a3'] });

console.log(falhas ? falhas + ' FALHA(S)' : 'Tudo certo');
process.exit(falhas ? 1 : 0);
