// Teste local do servidor com vários clientes (Google simulado, com planilhas falsas). Uso: node teste-multicliente.js
const fs = require('fs'), vm = require('vm'), crypto = require('crypto');
const SRC = fs.existsSync('src/Util.gs') ? require('path').join(__dirname, '..') + '/' : require('path').join(__dirname, '..') + '/';

// ---- planilha falsa
function Aba(nome) {
  this.nome = nome; this.d = [];
  const self = this;
  this.getName = () => self.nome; this.setName = n => { self.nome = n; };
  this.setFrozenRows = () => {};
  this.getLastRow = () => { let n = 0; self.d.forEach((l, i) => { if (l && l.some(x => x !== '' && x !== undefined)) n = i + 1; }); return n; };
  this.getLastColumn = () => self.d.reduce((m, l) => Math.max(m, (l || []).reduce((mm, x, i) => (x !== '' && x !== undefined ? i + 1 : mm), 0)), 0);
  this.appendRow = l => { self.d[self.getLastRow()] = l.slice(); };
  this.getRange = (r, c, nr, nc) => {
    nr = nr || 1; nc = nc || 1;
    const o = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => ((self.d[r - 1 + i] || [])[c - 1 + j] === undefined ? '' : self.d[r - 1 + i][c - 1 + j]))),
      setValues: v => { v.forEach((l, i) => { self.d[r - 1 + i] = self.d[r - 1 + i] || []; l.forEach((x, j) => { self.d[r - 1 + i][c - 1 + j] = x; }); }); return o; },
      getValue: () => (self.d[r - 1] || [])[c - 1] === undefined ? '' : self.d[r - 1][c - 1],
      setValue: x => { self.d[r - 1] = self.d[r - 1] || []; self.d[r - 1][c - 1] = x; return o; },
      setFontWeight: () => o, setNumberFormat: () => o
    };
    return o;
  };
}
function Livro(id, abas) {
  const self = this; this.id = id; this.abas = (abas || ['Página1']).map(n => new Aba(n));
  this.getId = () => id; this.getUrl = () => 'https://docs.google.com/spreadsheets/d/' + id;
  this.getSheets = () => self.abas; this.getSheetByName = n => self.abas.filter(a => a.nome === n)[0] || null;
  this.insertSheet = n => { const a = new Aba(n); self.abas.push(a); return a; };
  this.deleteSheet = a => { self.abas = self.abas.filter(x => x !== a); };
  this.setSpreadsheetTimeZone = () => {};
}
const livros = {}, arquivos = {}, pastas = {};
const reg = (id, dono, idade) => { livros[id] = new Livro(id); arquivos[id] = { getOwner: () => dono ? { getEmail: () => dono } : null, getDateCreated: () => new Date(Date.now() - (idade || 60000)) }; };
const luciana = new Livro('LUCIANA', ['Página1']);
const cacheMap = {}, props = {};
const ctx = {
  console, Date, Math, String, Number, Error, Object, Array, RegExp, JSON, Buffer,
  SpreadsheetApp: {
    getActiveSpreadsheet: () => luciana,
    openById: id => { if (!livros[id]) throw new Error('sem acesso'); return livros[id]; },
    create: () => { const l = new Livro('CONTATOS' + Math.random().toString(36).slice(2), ['Página1']); livros[l.id] = l; return l; }
  },
  DriveApp: { getFileById: id => { if (!arquivos[id]) throw new Error('nf'); return arquivos[id]; }, getFolderById: id => { if (!pastas[id]) throw new Error('nf'); return pastas[id]; } },
  CacheService: { getScriptCache: () => ({ get: k => cacheMap[k] || null, put: (k, v) => { cacheMap[k] = v; }, remove: k => { delete cacheMap[k]; }, getAll: ks => { const o = {}; ks.forEach(k => { if (cacheMap[k]) o[k] = cacheMap[k]; }); return o; }, putAll: t => Object.assign(cacheMap, t) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }, getProperties: () => ({ ...props }) }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'operador@exemplo.com' }) },
  Utilities: {
    getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(s, 'utf8').digest(), b => (b > 127 ? b - 256 : b)),
    formatDate: (d, tz, f) => d.toISOString().slice(0, 10), gzip: () => ({ getBytes: () => [] }),
    computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', k).update(v, 'utf8').digest(), b => (b > 127 ? b - 256 : b)),
    base64EncodeWebSafe: x => Buffer.from(typeof x === 'string' ? Buffer.from(x, 'utf8') : x.map(b => b & 255)).toString('base64url'),
    base64DecodeWebSafe: s => Array.from(Buffer.from(s, 'base64url'), b => (b > 127 ? b - 256 : b)),
    newBlob: bytes => ({ getDataAsString: () => Buffer.from((bytes || []).map(b => b & 255)).toString('utf8') })
  },
  ContentService: { createTextOutput: s => ({ txt: s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } }
};
vm.createContext(ctx);
['Util.gs', 'Auth.gs', 'Clientes.gs', 'Contatos.gs', 'Marca.gs', 'ErrosApp.gs', 'Regras.gs', 'Calculo.gs', 'Api.gs'].forEach(f => vm.runInContext(fs.readFileSync(SRC + f, 'utf8'), ctx, { filename: f }));
const run = s => vm.runInContext(s, ctx);
ctx.__post = o => JSON.parse(run('doPost({ postData: { contents: ' + JSON.stringify(JSON.stringify(o)) + ' } })').txt);

const ok = [];
const T = (t, c) => ok.push([t, !!c]);
const base = d => ({ empresa: 'Padaria São João', responsavel: 'Ana', whatsapp: '(81) 99999-1234', emailDono: 'ana@exemplo.com', planilhaId: 'P'.repeat(30), pastaId: 'F'.repeat(30), senhaAdmin: 'senha-forte-1', lat: -8.05, lng: -34.88, raio: 150, aceita: false, ...d });

T('cliente original: vazio, luciana e padrao viram ""', run("normalizarCliente_('')") === '' && run("normalizarCliente_('Luciana')") === '' && run("normalizarCliente_('padrao')") === '');
T('id de cliente é higienizado', run("normalizarCliente_('ACME-1!! /x')") === 'acme-1x');
T('chave de cache: original igual a antes; cliente com prefixo', run("kc_('calc_meta')") === 'calc_meta' && (run("_cliente='acme'"), run("kc_('calc_meta')") === 'acme:calc_meta') && (run("_cliente=''"), true));

// --- cadastro de cliente novo
reg('P'.repeat(30), 'ana@exemplo.com'); pastas['F'.repeat(30)] = { getOwner: () => ({ getEmail: () => 'ana@exemplo.com' }) };
const bad = d => { try { run('apiRegistrarCliente(' + JSON.stringify(base(d)) + ')'); return null; } catch (e) { return e.message; } };
T('rejeita senha curta', /pelo menos 6/.test(bad({ senhaAdmin: '123' })));
T('rejeita planilha sem acesso (não compartilhada)', /compartilhada/.test(bad({ planilhaId: 'Z'.repeat(30) })));
T('rejeita id de planilha inválido', /inválidos/.test(bad({ planilhaId: 'curto' })));
T('rejeita planilha de outro dono', /não pertence/.test(bad({ emailDono: 'outro@exemplo.com' })));
reg('Q'.repeat(30), 'ana@exemplo.com', 7 * 3600 * 1000); pastas['G'.repeat(30)] = pastas['F'.repeat(30)];
T('rejeita planilha antiga (>6 h)', /antiga demais/.test(bad({ planilhaId: 'Q'.repeat(30), pastaId: 'G'.repeat(30) })));
livros['P'.repeat(30)].abas[0].appendRow(['dado']);
T('rejeita planilha com conteúdo', /já tem conteúdo/.test(bad({})));
livros['P'.repeat(30)].abas[0].d = [];

const r1 = run('apiRegistrarCliente(' + JSON.stringify(base({})) + ')');
T('cadastra cliente: id com nome da empresa sem acento', /^padaria-sao-joao-[a-z0-9]{4}$/.test(r1.id));
T('devolve o link do app com ?c=', r1.appUrl.endsWith('?c=' + r1.id));
const nomes = livros['P'.repeat(30)].abas.map(a => a.nome);
T('planilha do cliente ganhou as abas e perdeu a "Página1"', ['Config', 'Lojas', 'Colaboradores', 'Jornadas', 'Batidas', 'Feriados', 'Log'].every(n => nomes.includes(n)) && !nomes.includes('Página1'));
T('administrador criado sem senha em texto', JSON.stringify(livros['P'.repeat(30)].getSheetByName('Colaboradores').d).indexOf('senha-forte-1') < 0);
const cat = Object.values(livros).filter(l => l.getSheetByName('Clientes'))[0].getSheetByName('Clientes');
T('catálogo marca o cliente como ativo', cat.d[1][0] === r1.id && cat.d[1][9] === 'ativo');

// --- isolamento por cliente (via doPost, como o app faz)
reg('R'.repeat(30), 'bia@exemplo.com'); pastas['H'.repeat(30)] = { getOwner: () => ({ getEmail: () => 'bia@exemplo.com' }) };
const r2 = run('apiRegistrarCliente(' + JSON.stringify(base({ empresa: 'Loja Bia', emailDono: 'bia@exemplo.com', planilhaId: 'R'.repeat(30), pastaId: 'H'.repeat(30), senhaAdmin: 'outra-senha-2' })) + ')');
const l1 = ctx.__post({ c: r1.id, fn: 'apiLogin', args: ['admin', 'senha-forte-1', false] });
T('login do cliente 1 funciona', l1.ok && !!l1.dados.token);
T('mesma senha NÃO entra no cliente 2', !ctx.__post({ c: r2.id, fn: 'apiLogin', args: ['admin', 'senha-forte-1', false] }).ok);
T('senha do cliente 2 entra no cliente 2', ctx.__post({ c: r2.id, fn: 'apiLogin', args: ['admin', 'outra-senha-2', false] }).ok);
T('token do cliente 1 vale no cliente 1', ctx.__post({ c: r1.id, fn: 'apiEu', args: [l1.dados.token] }).ok);
const cruz = ctx.__post({ c: r2.id, fn: 'apiEu', args: [l1.dados.token] });
T('token do cliente 1 NÃO vale no cliente 2', !cruz.ok && /SESSAO_EXPIRADA/.test(cruz.erro));
const semC = ctx.__post({ fn: 'apiEu', args: [l1.dados.token] });
T('token do cliente 1 NÃO vale no cliente original', !semC.ok && /SESSAO_EXPIRADA/.test(semC.erro));
T('cliente inexistente é recusado', /não encontrado/.test(ctx.__post({ c: 'fantasma-abcd', fn: 'apiMarca', args: [] }).erro));
T('marca do cliente devolve o nome da empresa', ctx.__post({ c: r1.id, fn: 'apiMarca', args: [] }).dados.empresa === 'Padaria São João');
T('operador: e-mail da conta que roda o servidor', ctx.__post({ fn: 'apiOperadorEmail', args: [] }).dados === 'operador@exemplo.com');
T('cliente desativado é recusado', (() => { cat.d[1][9] = 'inativo'; delete cacheMap['cli_' + r1.id]; return /não encontrado/.test(ctx.__post({ c: r1.id, fn: 'apiMarca', args: [] }).erro); })());

// --- marca (logo, cores, fontes)
const LOGO = 'data:image/png;base64,' + 'A'.repeat(400);
reg('M'.repeat(30), 'cris@exemplo.com'); pastas['N'.repeat(30)] = { getOwner: () => ({ getEmail: () => 'cris@exemplo.com' }) };
T('cor inválida é recusada antes de criar qualquer coisa', /Cor principal inválida/.test(bad({ empresa: 'Loja Cris', emailDono: 'cris@exemplo.com', planilhaId: 'M'.repeat(30), pastaId: 'N'.repeat(30), marca: { cor: 'vermelho' } })) && livros['M'.repeat(30)].abas.length === 1);
T('fonte fora da lista é recusada', /Fonte do texto/.test(bad({ empresa: 'Loja Cris', emailDono: 'cris@exemplo.com', planilhaId: 'M'.repeat(30), pastaId: 'N'.repeat(30), marca: { fonte: 'Comic Sans' } })));
T('logo que não é imagem é recusada', /Logo inválida/.test(bad({ empresa: 'Loja Cris', emailDono: 'cris@exemplo.com', planilhaId: 'M'.repeat(30), pastaId: 'N'.repeat(30), marca: { logo: 'data:text/html;base64,AAAA' } })));
const r3 = run('apiRegistrarCliente(' + JSON.stringify(base({ empresa: 'Loja Cris', emailDono: 'cris@exemplo.com', planilhaId: 'M'.repeat(30), pastaId: 'N'.repeat(30), senhaAdmin: 'senha-cris-3', marca: { logo: LOGO, cor: '#0a7d4f', cor2: '#12a36b', fonte: 'Poppins', fonteTitulo: 'Playfair Display' } })) + ')');
const mk = ctx.__post({ c: r3.id, fn: 'apiMarca', args: [] }).dados;
T('marca escolhida no instalador já vem no app', mk.cor === '#0A7D4F' && mk.cor2 === '#12A36B' && mk.fonte === 'Poppins' && mk.fonteTitulo === 'Playfair Display' && mk.logo === LOGO);
const lc = ctx.__post({ c: r3.id, fn: 'apiLogin', args: ['admin', 'senha-cris-3', false] }).dados.token;
const mk2 = ctx.__post({ c: r3.id, fn: 'apiAdminSalvarMarca', args: [lc, { logo: '', cor: '#112233', cor2: '', fonte: '', fonteTitulo: 'Lora' }] });
T('admin troca a marca depois (e limpa a logo)', mk2.ok && mk2.dados.cor === '#112233' && mk2.dados.logo === '' && mk2.dados.fonteTitulo === 'Lora');
T('marca de um cliente não aparece em outro', ctx.__post({ c: r2.id, fn: 'apiMarca', args: [] }).dados.cor === '');
T('sem login de admin não troca a marca', !ctx.__post({ c: r3.id, fn: 'apiAdminSalvarMarca', args: ['token-falso', { cor: '#000000' }] }).ok);

// --- "manter conectado" com token assinado (nada guardado no servidor)
const propsAntes = Object.keys(props).filter(k => k.indexOf('sess_') === 0).length;
const lv = ctx.__post({ c: r2.id, fn: 'apiLogin', args: ['admin', 'outra-senha-2', true] });
T('manter conectado gera token assinado v2', lv.ok && /^v2.[A-Za-z0-9_-]+.[A-Za-z0-9_-]+$/.test(lv.dados.token));
T('manter conectado não grava nada nas Propriedades do script', Object.keys(props).filter(k => k.indexOf('sess_') === 0).length === propsAntes);
Object.keys(cacheMap).forEach(k => delete cacheMap[k]);
T('token assinado vale mesmo sem cache', ctx.__post({ c: r2.id, fn: 'apiEu', args: [lv.dados.token] }).ok);
T('token assinado não vale em outro cliente', !ctx.__post({ c: r3.id, fn: 'apiEu', args: [lv.dados.token] }).ok);
const adulterado = lv.dados.token.replace(/.([^.]+)./, (m, d) => '.' + d.slice(0, -2) + (d.slice(-2) === 'AA' ? 'BB' : 'AA') + '.');
T('token adulterado é recusado', !ctx.__post({ c: r2.id, fn: 'apiEu', args: [adulterado] }).ok);
// --- erros do aparelho (aba ErrosApp)
const abaErros = () => livros['R'.repeat(30)].getSheetByName('ErrosApp');
const agoraMs = Date.now();
const e1 = ctx.__post({ c: r2.id, fn: 'apiRegistrarErros', args: [[
  { k: 'a1', quando: agoraMs - 3600e3, acao: 'BATER_PONTO', tipo: 'SAIDA', erro: 'Sem internet. Conecte-se e tente de novo.', semInternet: true, login: 'maria', nome: 'Maria', origem: 'TOTEM' },
  { k: 'a2', quando: agoraMs, acao: 'CAMERA', erro: '=HYPERLINK("x")', login: 'x', nome: 'Fulano' },
  { k: 'a3', acao: 'vazio' }
], lv.dados.token] });
T('erros do aparelho: grava, ignora item vazio e devolve todas as chaves', e1.ok && e1.dados.join() === 'a1,a2,a3' && abaErros().getLastRow() === 3);
const cabE = abaErros().d[0], lE = abaErros().d[1], lE2 = abaErros().d[2];
T('erros do aparelho: guarda a hora do aparelho e o "sem internet"', lE[cabE.indexOf('data_hora_aparelho')] instanceof Date && lE[cabE.indexOf('sem_internet')] === 'SIM' && lE[cabE.indexOf('origem')] === 'TOTEM' && lE[cabE.indexOf('lado')] === 'APARELHO');
T('erros do aparelho: texto que parece fórmula é neutralizado', String(lE2[cabE.indexOf('erro')]).charAt(0) === "'");
T('erros do aparelho: com token, o nome vem do servidor (não do aparelho); no totem vale o nome tocado', lE2[cabE.indexOf('usuario')] === 'admin' && lE[cabE.indexOf('usuario')] === 'maria');
T('erros do aparelho: lista inválida é recusada', !ctx.__post({ c: r2.id, fn: 'apiRegistrarErros', args: ['x'] }).ok);
const muitos = Array.from({ length: 50 }, (_, i) => ({ k: 'm' + i, erro: 'e' + i }));
const e2 = ctx.__post({ c: r2.id, fn: 'apiRegistrarErros', args: [muitos] });   // sem token (antes do login)
T('erros do aparelho: no máximo 30 por chamada', e2.ok && e2.dados.length === 30 && abaErros().getLastRow() === 33);
run("_cliente = " + JSON.stringify(r2.id) + "; _erroJaRegistrado = false; registrarErroServidor_('apiBaterPonto', ['token-ruim', { tipo: 'ENTRADA' }], 'Sistema ocupado, tente de novo em alguns segundos.')");
T('erro do servidor numa batida vai para a aba (lado SERVIDOR)', abaErros().getLastRow() === 34 && abaErros().d[33][cabE.indexOf('lado')] === 'SERVIDOR' && abaErros().d[33][cabE.indexOf('tipo')] === 'ENTRADA');
run("_erroJaRegistrado = true; registrarErroServidor_('apiBaterPonto', [], 'Rosto não reconhecido'); _erroJaRegistrado = false; registrarErroServidor_('apiAdminPainel', [], 'x'); _cliente = ''");
T('recusa de rosto/raio e funções fora do ponto não duplicam na aba', abaErros().getLastRow() === 34);
const ea = ctx.__post({ c: r2.id, fn: 'apiAdminErrosApp', args: [lv.dados.token, 30] });
T('admin lê os erros, mais novos primeiro, e vê quando chegou atrasado', ea.ok && ea.dados.length === 33 && ea.dados[0].lado === 'SERVIDOR' && ea.dados[ea.dados.length - 1].chegou !== '' && ea.dados[ea.dados.length - 1].semInternet === true);
T('só o admin lê os erros', !ctx.__post({ c: r2.id, fn: 'apiAdminErrosApp', args: ['', 30] }).ok);
// --- jornada com vigência (mudar vale do dia escolhido em diante)
const abaJ = () => livros['R'.repeat(30)].getSheetByName('Jornadas');
const rg0 = ctx.__post({ c: r2.id, fn: 'apiAdminRegras', args: [lv.dados.token] });
const rg1 = ctx.__post({ c: r2.id, fn: 'apiAdminSalvarRegras', args: [lv.dados.token, { jornada: { seg_sex: '8.4', sabado: '8', domingo: '8', desde: '2026-12-14' } }] });
T('jornada: nova mudança vira linha nova com a data, a antiga continua', rg0.ok && rg1.ok && abaJ().getLastRow() === 3 && abaJ().d[0].indexOf('vigente_desde') >= 0 && rg1.dados.jornadas.length === 2 && rg1.dados.jornadas[0].sabado === 4 && rg1.dados.jornadas[1].desde === '2026-12-14');
const rg2 = ctx.__post({ c: r2.id, fn: 'apiAdminSalvarRegras', args: [lv.dados.token, { jornada: { seg_sex: '8', sabado: '8', domingo: '8', desde: '2026-12-14' } }] });
T('jornada: mesma data corrige a linha em vez de criar outra', rg2.ok && abaJ().getLastRow() === 3 && rg2.dados.jornadas[1].seg_sex === 8);
T('jornada: mudar sem dizer a data é recusado', !ctx.__post({ c: r2.id, fn: 'apiAdminSalvarRegras', args: [lv.dados.token, { jornada: { seg_sex: '7', sabado: '8', domingo: '8' } }] }).ok);
T('jornada: salvar outras regras sem mudar a jornada não cria linha', ctx.__post({ c: r2.id, fn: 'apiAdminSalvarRegras', args: [lv.dados.token, { jornada: { seg_sex: '8', sabado: '8', domingo: '8', desde: '' } }] }).ok && abaJ().getLastRow() === 3);
// --- abertura do app (aba Log, ABRIU_APP)
const abaLog = () => livros['R'.repeat(30)].getSheetByName('Log');
const logAntes = abaLog().getLastRow();
const ab1 = ctx.__post({ c: r2.id, fn: 'apiAbriuApp', args: [{ aparelho: 'k3x9q2', versao: 'ponto-v30', modo: 'navegador', tela: 'login', ua: 'Mozilla/5.0 (iPhone)', login: 'maria' }] });
const lAb = abaLog().d[abaLog().getLastRow() - 1];
T('abriu o app: sem sessão, grava no Log com aparelho e versão', ab1.ok && abaLog().getLastRow() === logAntes + 1 && lAb[2] === 'ABRIU_APP' && lAb[1] === 'maria' && /k3x9q2/.test(lAb[3]) && /ponto-v30/.test(lAb[3]) && /sem sessão/.test(lAb[3]));
const ab2 = ctx.__post({ c: r2.id, fn: 'apiAbriuApp', args: [{ aparelho: 'k3x9q2', ua: '=HYPERLINK("x")', login: 'outra' }, lv.dados.token] });
const lAb2 = abaLog().d[abaLog().getLastRow() - 1];
T('abriu o app: com token, o login vem do servidor; texto de fórmula não começa a célula', ab2.ok && lAb2[1] === 'admin' && !/^[=+\-@]/.test(String(lAb2[3])));
T('abriu o app: info inválida não quebra', ctx.__post({ c: r2.id, fn: 'apiAbriuApp', args: ['x'] }).ok);
const lucLog = luciana.getSheetByName('Log'), lucAntes = lucLog ? lucLog.getLastRow() : 0;
T('abriu o app: cliente que não existe é recusado (e não grava na Luciana)', /Cliente não encontrado/.test(ctx.__post({ c: 'nao-existe', fn: 'apiAbriuApp', args: [{}] }).erro || '') && (luciana.getSheetByName('Log') ? luciana.getSheetByName('Log').getLastRow() : 0) === lucAntes);
const colB = livros['R'.repeat(30)].getSheetByName('Colaboradores'), iSalt = colB.d[0].indexOf('senha_salt');
colB.d[1][iSalt] = 'novosal-trocado'; Object.keys(cacheMap).forEach(k => delete cacheMap[k]);
T('trocar a senha (sal) derruba o token na hora', !ctx.__post({ c: r2.id, fn: 'apiEu', args: [lv.dados.token] }).ok);

ok.forEach(([t, v]) => console.log((v ? 'OK    ' : 'FALHA ') + t));
process.exit(ok.every(x => x[1]) ? 0 : 1);
