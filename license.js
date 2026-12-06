'use strict';
// Kiem tra key ban quyen (chu ky Ed25519, kiem tra offline).
// Chi chua KHOA CONG KHAI (license-pub.json). Khoa bi mat nam trong keygen.js tren may chu so huu.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const DIR = __dirname;
const KEY_FILE = path.join(DIR, 'license.key');
const PUB_FILE = path.join(DIR, 'license-pub.json');
const SEEN_FILE = path.join(DIR, '.license-seen');
const PREFIX = 'LIEM-';
const TIER_NAMES = ['', 'MEM', 'VIP', 'VVIP', 'MVIP', 'VVP', 'OWNER'];

const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function machineId() {
  const parts = [os.hostname(), os.platform(), os.arch()];
  try { parts.push((os.cpus()[0] || {}).model || ''); } catch (_) {}
  try {
    const nets = os.networkInterfaces();
    const macs = [];
    Object.keys(nets).forEach((k) => (nets[k] || []).forEach((n) => {
      if (n && !n.internal && n.mac && n.mac !== '00:00:00:00:00:00') macs.push(n.mac);
    }));
    macs.sort();
    if (macs[0]) parts.push(macs[0]);
  } catch (_) {}
  const h = crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 12).toUpperCase();
  return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12);
}

function loadPublicKey() {
  try {
    const j = JSON.parse(fs.readFileSync(PUB_FILE, 'utf8'));
    return crypto.createPublicKey({ key: Buffer.from(j.publicKey, 'base64'), format: 'der', type: 'spki' });
  } catch (_) { return null; }
}

// Tra ve { ok, reason, info:{id,name,exp,hw,max} }
function verifyKey(key, pub) {
  const k = String(key || '').trim().replace(/\s+/g, '');
  if (!k.startsWith(PREFIX)) return { ok: false, reason: 'Key không đúng định dạng' };
  const pk = pub || loadPublicKey();
  if (!pk) return { ok: false, reason: 'Thiếu file license-pub.json (chạy bash update.sh để tải lại)' };
  const dot = k.indexOf('.');
  let out;
  if (dot < 0) {
    // Dinh dang ngan (nhi phan): [2][id 5B][han 4B][cap 1B][max 1B][co hw 1B][hw 6B?] + chu ky 64B
    let raw;
    try { raw = unb64u(k.slice(PREFIX.length)); } catch (_) { return { ok: false, reason: 'Key không đúng định dạng' }; }
    if (raw.length < 77 || raw[0] !== 2) return { ok: false, reason: 'Key không đúng định dạng' };
    const data = raw.slice(0, raw.length - 64);
    const hasHw = (data[12] & 1) === 1;
    if (data.length !== (hasHw ? 19 : 13)) return { ok: false, reason: 'Key không đúng định dạng' };
    let valid = false;
    try { valid = crypto.verify(null, data, pk, raw.slice(raw.length - 64)); } catch (_) {}
    if (!valid) return { ok: false, reason: 'Key không hợp lệ' };
    let hw = '';
    if (hasHw) { const h = data.slice(13, 19).toString('hex').toUpperCase(); hw = h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12); }
    out = { id: data.slice(1, 6).toString('hex'), name: '', exp: data.readUInt32BE(6), hw: hw, max: data[11], tier: TIER_NAMES[data[10]] || '' };
  } else {
    const body = k.slice(PREFIX.length, dot);
    let sig, info;
    try {
      sig = unb64u(k.slice(dot + 1));
      info = JSON.parse(unb64u(body).toString('utf8'));
    } catch (_) { return { ok: false, reason: 'Key không đúng định dạng' }; }
    let valid = false;
    try { valid = crypto.verify(null, Buffer.from(body), pk, sig); } catch (_) {}
    if (!valid || !info || typeof info !== 'object' || !info.i) return { ok: false, reason: 'Key không hợp lệ' };
    out = { id: String(info.i), name: String(info.n || ''), exp: Number(info.e) || 0, hw: info.h ? String(info.h) : '', max: Number(info.m) || 0, tier: info.t ? String(info.t).slice(0, 8) : '' };
  }
  if (out.hw && out.hw !== machineId()) return { ok: false, reason: 'Key này gắn với máy khác (mã máy của bạn: ' + machineId() + ')', info: out };
  const now = Date.now();
  // chong chinh dong ho lui de keo dai han
  let seen = 0;
  try { seen = Number(fs.readFileSync(SEEN_FILE, 'utf8')) || 0; } catch (_) {}
  if (seen && now < seen - 86400000) return { ok: false, reason: 'Đồng hồ máy bị chỉnh lùi, hãy chỉnh lại đúng giờ', info: out };
  if (out.exp && now > out.exp * 1000) return { ok: false, reason: 'Key đã hết hạn ngày ' + new Date(out.exp * 1000).toLocaleDateString('vi-VN'), info: out };
  try { if (now > seen) fs.writeFileSync(SEEN_FILE, String(now)); } catch (_) {}
  return { ok: true, info: out };
}

function readSavedKey() {
  if (process.env.LICENSE_KEY) return process.env.LICENSE_KEY;
  try { return fs.readFileSync(KEY_FILE, 'utf8'); } catch (_) { return ''; }
}

function saveKey(key) {
  fs.writeFileSync(KEY_FILE, String(key).trim().replace(/\s+/g, '') + '\n');
}

function check() {
  const key = readSavedKey();
  if (!String(key).trim()) return { ok: false, reason: 'Chưa có key' };
  return verifyKey(key);
}

function fetchText(url, ms) {
  return new Promise((resolve) => {
    let done = false;
    const end = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const lib = url.startsWith('https:') ? https : http;
      const req = lib.get(url, { timeout: ms }, (res) => {
        if (res.statusCode !== 200) { res.resume(); return end(null); }
        let s = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { s += c; if (s.length > 200000) req.destroy(); });
        res.on('end', () => end(s));
      });
      req.on('timeout', () => { req.destroy(); end(null); });
      req.on('error', () => end(null));
    } catch (_) { end(null); }
  });
}

// Key bi thu hoi neu id nam trong revoked.txt canh file update. Khong co mang thi bo qua.
async function isRevoked(id) {
  let base = '';
  try { base = fs.readFileSync(path.join(DIR, '.update-url'), 'utf8').trim().replace(/\/+$/, ''); } catch (_) {}
  if (!base.startsWith('https://')) return false;
  const txt = await fetchText(base + '/revoked.txt', 8000);
  if (!txt) return false;
  return txt.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean).includes(id);
}

const GATE_HTML = '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Nhập key</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1020;color:#eef2ff;font-family:system-ui,sans-serif;padding:16px}' +
  '.c{width:100%;max-width:460px;background:#141b2f;border:1px solid #273252;border-radius:14px;padding:22px}h1{margin:0 0 6px;font-size:20px}p{color:#8d9abc;font-size:14px;line-height:1.5}' +
  'textarea{width:100%;box-sizing:border-box;height:96px;background:#0b1020;color:#eef2ff;border:1px solid #273252;border-radius:8px;padding:10px;font-family:monospace;font-size:12px;resize:none}' +
  'button{width:100%;margin-top:12px;padding:12px;border:0;border-radius:8px;background:#60a5fa;color:#071022;font-weight:700;font-size:15px;cursor:pointer}' +
  '#m{margin-top:12px;font-size:14px;min-height:20px}.e{color:#f87171}.o{color:#34d399}code{background:#0b1020;padding:2px 6px;border-radius:5px}</style></head><body><div class="c">' +
  '<h1>LIEMVN MULTI-AFK</h1><p>Tool này cần key để sử dụng. Dán key mà người bán/chủ tool đã gửi cho bạn.</p>' +
  '<p>Mã máy của bạn: <code id="mid">...</code></p><p id="why" class="e"></p>' +
  '<textarea id="k" placeholder="LIEM-..."></textarea><button id="b">Kích hoạt</button><div id="m"></div></div>' +
  '<script>' +
  'var m=document.getElementById("m");' +
  'fetch("/api/license").then(function(r){return r.json()}).then(function(d){document.getElementById("mid").textContent=d.machineId;document.getElementById("why").textContent=d.reason||""});' +
  'document.getElementById("b").onclick=function(){m.className="";m.textContent="Đang kiểm tra...";' +
  'fetch("/api/license",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:document.getElementById("k").value})})' +
  '.then(function(r){return r.json()}).then(function(d){if(d.ok){m.className="o";m.textContent="Key hợp lệ, bot đang khởi động. Đang tải lại...";setTimeout(function(){location.reload()},3000)}else{m.className="e";m.textContent=d.error||"Lỗi"}})' +
  '.catch(function(){m.className="e";m.textContent="Không kết nối được tới bot"})};' +
  '</script></body></html>';

// Mo trang nhap key tren web va cho den khi co key hop le.
function gate(port, auth, reason) {
  return new Promise((resolve, reject) => {
    let fails = 0;
    let lock = 0;
    const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
    const server = http.createServer((req, res) => {
      if (auth && !auth(req, res)) return;
      const p = (req.url || '/').split('?')[0];
      if (req.method === 'GET' && p === '/api/license') return send(res, 200, { machineId: machineId(), reason: reason || '' });
      if (req.method === 'POST' && p === '/api/license') {
        if (!/^application\/json/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, error: 'Yêu cầu không hợp lệ' });
        if (Date.now() < lock) return send(res, 429, { ok: false, error: 'Nhập sai nhiều lần, thử lại sau 1 phút' });
        let raw = '';
        req.on('data', (c) => { raw += c; if (raw.length > 4096) req.destroy(); });
        req.on('end', async () => {
          let key = '';
          try { key = String(JSON.parse(raw).key || ''); } catch (_) {}
          const r = verifyKey(key);
          if (r.ok && await isRevoked(r.info.id)) { r.ok = false; r.reason = 'Key đã bị thu hồi'; }
          if (!r.ok) {
            if (++fails >= 8) { fails = 0; lock = Date.now() + 60000; }
            return send(res, 200, { ok: false, error: r.reason });
          }
          try { saveKey(key); } catch (e) { return send(res, 200, { ok: false, error: 'Không lưu được key: ' + e.message }); }
          send(res, 200, { ok: true });
          setTimeout(() => {
            try { if (server.closeAllConnections) server.closeAllConnections(); } catch (_) {}
            server.close(() => resolve(r.info));
          }, 300);
        });
        return;
      }
      if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(GATE_HTML);
      }
      res.writeHead(404); res.end();
    });
    server.on('error', reject);
    server.listen(port, '0.0.0.0');
  });
}

module.exports = { machineId, verifyKey, check, saveKey, readSavedKey, isRevoked, gate, PREFIX, TIER_NAMES, b64u, unb64u, KEY_FILE, PUB_FILE };
