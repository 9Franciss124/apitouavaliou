// Bingo de Natal (/bingo). Guarda os números cantados para todos os celulares.
// GET  -> { v, r, d }   v: versão, r: rodada, d: números cantados, em ordem
// POST { chave, acao: ver|sortear|desfazer|nova|importar, n, d } -> só quem canta
const crypto = require('crypto');
const { json } = require('./_lib');
const db = require('./_db');

const CHAVE = 'bingo:estado';
const HASH = '01fb9df36ee5179486942ae4e699e60407469e182d65f68b01acb3524e8e2e73'; // sha256 da chave de quem canta

const ler = async () => JSON.parse((await db.cmd(['GET', CHAVE])) || 'null') || { v: 0, r: 0, d: [] };
const gravar = async (e) => {
  e.v = Math.max(Date.now(), e.v + 1);
  await db.cmd(['SET', CHAVE, JSON.stringify(e), 'EX', 60 * 60 * 24 * 7]);
  return e;
};
const autorizado = (c) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(c || '')).digest(), Buffer.from(HASH, 'hex'));
const resposta = (r, cache) => ({ ...r, headers: { ...(r.headers || {}), 'Cache-Control': cache } });

exports.handler = async (event) => {
  if (!db.disponivel()) return resposta(json(503, { erro: 'Banco não conectado.' }), 'no-store');
  try {
    // 1 s de cache na CDN: muitos celulares consultando viram poucas leituras no banco
    if (event.httpMethod === 'GET') return resposta(json(200, await ler()), 'public, max-age=0, s-maxage=1');
    if (event.httpMethod !== 'POST') return resposta(json(405, { erro: 'Método não permitido.' }), 'no-store');
    let b;
    try { b = JSON.parse(event.body || '{}') || {}; } catch (e) { return resposta(json(400, { erro: 'Pedido inválido.' }), 'no-store'); }
    if (!autorizado(b.chave)) return resposta(json(403, { erro: 'Só quem canta pode sortear.' }), 'no-store');
    let e = await ler();
    const igual = b.n === e.d.length; // evita sortear duas vezes em toque repetido
    if (b.acao === 'sortear' && igual && e.d.length < 75) {
      const resto = Array.from({ length: 75 }, (_, i) => i + 1).filter((x) => !e.d.includes(x));
      e.d.push(resto[crypto.randomInt(resto.length)]);
      e = await gravar(e);
    } else if (b.acao === 'desfazer' && igual && e.d.length) {
      e.d.pop();
      e = await gravar(e);
    } else if (b.acao === 'nova') {
      e = await gravar({ v: e.v, r: e.r + 1, d: [] });
    } else if (b.acao === 'importar' && !e.v && Array.isArray(b.d)) {
      e.d = [...new Set(b.d)].filter((x) => Number.isInteger(x) && x >= 1 && x <= 75);
      e = await gravar(e);
    }
    return resposta(json(200, e), 'no-store');
  } catch (err) {
    console.error('bingo:', err.message);
    return resposta(json(502, { erro: 'Falha no banco.' }), 'no-store');
  }
};
