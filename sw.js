/* Service worker do Ponto: deixa o app abrir rápido e guarda os modelos do rosto.
   As chamadas ao servidor (script.google.com) NUNCA passam pelo cache. */
var VERSAO = 'ponto-v31';
// Modelos do rosto (~7 MB), biblioteca e fontes ficam num cache SEPARADO, que não é apagado quando o app atualiza.
// (Até a v30 ficavam no cache da versão: cada atualização obrigava todos os celulares a baixar tudo de novo.)
var MODELOS = 'faceapi-1.7.13';
var SHELL = ['./', './index.html', './logo.jpg', './manifest.webmanifest', './escala-turnos.js', './marca-util.js', './regras/trabalhistas.json', './icons/icon-192.png', './icons/neutro-192.png'];
function deFora(u) { return u.hostname === 'cdn.jsdelivr.net' || /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname); }

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSAO).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

/** Antes de apagar um cache antigo, passa os modelos dele para o cache de modelos (não baixa de novo). */
function salvarModelos(nome) {
  return Promise.all([caches.open(nome), caches.open(MODELOS)]).then(function (cc) {
    return cc[0].keys().then(function (reqs) {
      return Promise.all(reqs.filter(function (r) { return deFora(new URL(r.url)); }).map(function (r) {
        return cc[1].match(r).then(function (ja) { return ja || cc[0].match(r).then(function (resp) { return resp && cc[1].put(r, resp); }); });
      }));
    });
  }).catch(function () {});
}

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== VERSAO && k.indexOf('ponto-') === 0; }).map(function (k) {
      return salvarModelos(k).then(function () { return caches.delete(k); });
    }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;                                   // API é POST: segue direto
  if (/script\.google(usercontent)?\.com$/.test(url.hostname)) return;

  // Modelos do face-api, biblioteca e fontes: não mudam → cache primeiro.
  if (deFora(url)) {
    e.respondWith(caches.open(MODELOS).then(function (c) {
      return c.match(req).then(function (r) {
        return r || fetch(req).then(function (resp) { if (resp.ok || resp.type === 'opaque') c.put(req, resp.clone()); return resp; });
      });
    }));
    return;
  }

  // Arquivos do próprio app: rede primeiro (pega atualização), cache se estiver sem internet.
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(req).then(function (resp) {
      if (resp.ok) { var cp = resp.clone(); caches.open(VERSAO).then(function (c) { c.put(req, cp); }); }
      return resp;
    }).catch(function () { return caches.match(req).then(function (r) { return r || caches.match('./index.html'); }); }));
  }
});
