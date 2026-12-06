'use strict';
const __pixelBanner = require('./pixel-banner');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { URL } = require('url');
const readline = require('readline');
const { extractInventorySnapshot, startInventoryWebServer, createAuth } = require('./web-viewer');
const license = require('./license');

const CONFIG_PATH = path.join(__dirname, 'config.json');

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[90m',
  red: '\x1b[91m',
  green: '\x1b[92m',
  yellow: '\x1b[93m',
  blue: '\x1b[94m',
  magenta: '\x1b[95m',
  cyan: '\x1b[96m',
  white: '\x1b[97m',
  bgCyan: '\x1b[46m\x1b[30m',
};

const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');

function fitAnsi(str, maxCols) {
  const plain = stripAnsi(str);
  if (plain.length <= maxCols) return str;
  const target = Math.max(1, maxCols - 1);
  let vis = 0;
  let out = '';
  let i = 0;
  while (i < str.length && vis < target) {
    if (str[i] === '\x1b' && str[i + 1] === '[') {
      const m = /^\x1b\[[0-9;]*m/.exec(str.slice(i));
      if (m) {
        out += m[0];
        i += m[0].length;
        continue;
      }
    }
    out += str[i];
    vis++;
    i++;
  }
  return out + '…' + C.reset;
}

function colorStage(stage) {
  if (stage === 'AFK') return C.bold + C.green + stage + C.reset;
  if (stage === 'STOPPED' || stage === 'DISCONNECTED') return C.bold + C.red + stage + C.reset;
  if (stage === 'WAIT_STAGGER') return C.dim + stage + C.reset;
  return C.yellow + stage + C.reset;
}

function colorTag(tag) {
  if (tag === 'AFK') return C.green + tag + C.reset;
  if (tag === 'CHAT') return C.cyan + tag + C.reset;
  if (tag === 'WARN') return C.yellow + tag + C.reset;
  if (tag === 'ERR') return C.bold + C.red + tag + C.reset;
  if (tag === 'OK') return C.bold + C.green + tag + C.reset;
  return C.blue + tag + C.reset;
}

const DEFAULTS = {
  server: { host: 'liemvn.com', port: 25565, version: '1.21.11' },
  web: { enabled: true, port: 3000, username: 'admin', password: '0404' },
  accounts: [],
  multi: { staggerMs: 5000 },
  account: {
    username: '', password: '', register: false,
    dialog: {
      enabled: true,
      inputKey: null,
      buttonRegex: 'log ?in|đăng nhập',
      registerButtonRegex: 'create account|tạo tài khoản|register|create',
    },
  },
  lobby: {
    menuItem: { name: 'nether_star', hotbarSlot: null },
    smpClick: { slot: 24, itemName: null, displayRegex: null },
    smpReadyRegex: null,
    warpCommand: '/warp afk',
    warpConfirmRegex: null,
  },
  keys: { chatRegex: null, target: 1000 },
  webhook: { url: '', username: 'AFK Bot' },
  discord: { webhookUrl: '' },
  patterns: {
    ban: '(you are banned|permanently banned|bị ban|bị cấm)',
    wrongPassword: '(wrong password|incorrect password|sai mật khẩu|mật khẩu không đúng)',
  },
  afk: { minMs: 12000, maxMs: 28000, jumpChance: 0.35, moveChance: 0.65, sneakChance: 0.25 },
  timing: {
    joinTimeoutMs: 120000,
    keepAliveTimeoutMs: 90000,
    loginDelayMs: 4000,
    loginRetries: 3,
    loginRetryGapMs: 6000,
    dialogDelayMs: 1500,
    menuTimeoutMs: 40000,
    windowTimeoutMs: 20000,
    clickDelayMs: 2000,
    transferTimeoutMs: 30000,
    settleMs: 8000,
    warpRetries: 3,
    warpConfirmMs: 15000,
    heartbeatMs: 300000,
    worldGraceMs: 10000,
  },
  reconnect: { baseMs: 5000, maxMs: 300000, stableMs: 300000, maxFailures: 10, throttleMs: 30000 },
  sell: {
    command: '/sell',   // lenh mo menu ban do
    lootSlot: 13,       // o nut ruong loot trong menu long (o giua hang 2)
    mode: 'button',     // 'button' = bam nut BAN TAT CA (cu) | 'loot' = loot ruong + /sell
    cycleSec: 300,      // mac dinh cho giua 2 lan chay (loot: nen dat 150)
    moneyRegex: 'ti[ềe]n[^0-9]{0,6}([0-9][0-9.,]*)', // dong 'Tien' tren bang diem de do doanh thu
    moneyPollSec: 30,   // chu ky doc so tien
  },
  trade: {
    tpaCommand: '/tpa {player}',
    tpahereCommand: '/tpahere {player}',
    maxDistance: 6, // chi cho nem khi nguoi nhan dung trong khoang nay (block)
  },
  performance: {
    viewChunks: 2, // so chunk nhin thay: cang nho cang it RAM
    disablePlugins: [
      'anvil', 'book', 'boss_bar', 'command_block', 'craft', 'creative', 'enchantment_table',
      'explosion', 'fishing', 'furnace', 'particle', 'rain', 'sound', 'title', 'villager',
    ],
  },
};

const DISCONNECT_LOG = require('path').join(__dirname, 'disconnect.log');
const LAST_ACCOUNTS = require('path').join(__dirname, '.last-accounts.json');
const DISCONNECT_LOG_MAX = 1024 * 1024;

// Moi lan mat ket noi ghi 1 dong; qua 1MB thi chuyen sang disconnect.log.1
function writeDisconnectLog(fields) {
  try {
    try {
      if (fs.statSync(DISCONNECT_LOG).size > DISCONNECT_LOG_MAX) fs.renameSync(DISCONNECT_LOG, DISCONNECT_LOG + '.1');
    } catch (_) {}
    const line = [new Date().toLocaleString('sv-SE')].concat(fields)
      .map((v) => String(v).replace(/§./g, '').replace(/\s+/g, ' ').slice(0, 400))
      .join(' | ');
    fs.appendFileSync(DISCONNECT_LOG, line + '\n', 'utf8');
  } catch (_) {}
}

// BOT_ACCOUNTS=ALL | ten1,ten2 ; neu khong co thi chay lai cac acc dang bat tren web
function accountsWithoutMenu(rawCfg, env) {
  const all = rawCfg.accounts || [];
  let wanted = String(env.BOT_ACCOUNTS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!wanted.length) {
    try { wanted = JSON.parse(fs.readFileSync(LAST_ACCOUNTS, 'utf8')).map((x) => String(x).toLowerCase()); } catch (_) {}
  }
  if (!wanted.length) return [];
  const picked = wanted.includes('all') ? all.slice() : all.filter((a) => wanted.includes(String(a.username).toLowerCase()));
  return picked;
}

// Web chua co mat khau thi tu tao va luu vao config.json
function ensureWebPassword(rawCfg, env) {
  if (env.WEB_PASSWORD || rawCfg.web.enabled === false || rawCfg.web.password) return false;
  rawCfg.web.password = '0404';
  saveRawConfig(rawCfg);
  return true;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function merge(base, over) {
  const out = Object.assign({}, base);
  if (!isObj(over)) return out;
  for (const k of Object.keys(over)) {
    out[k] = isObj(base[k]) && isObj(over[k]) ? merge(base[k], over[k]) : over[k];
  }
  return out;
}

function serializeConfig(cfg) {
  return JSON.stringify({
    server: cfg.server,
    web: cfg.web,
    multi: cfg.multi,
    accounts: cfg.accounts,
    account: {
      username: cfg.account.username,
      password: cfg.account.password,
      register: cfg.account.register,
      dialog: cfg.account.dialog,
    },
    lobby: cfg.lobby,
    keys: cfg.keys,
    webhook: cfg.webhook,
    discord: cfg.discord,
    afk: cfg.afk,
    patterns: cfg.patterns,
    timing: cfg.timing,
    reconnect: cfg.reconnect,
    performance: cfg.performance,
    trade: cfg.trade,
    sell: cfg.sell,
    proxy: cfg.proxy,
  }, null, 2);
}

function saveRawConfig(cfg) {
  try {
    const tmp = CONFIG_PATH + '.tmp';
    fs.writeFileSync(tmp, serializeConfig(cfg), 'utf8');
    fs.renameSync(tmp, CONFIG_PATH);
    console.log('\n[SAVED config.json] So acc: ' + (Array.isArray(cfg.accounts) ? cfg.accounts.length : 0));
    return true;
  } catch (e) {
    console.log('\n[LOI LUU config.json]: ' + e.message);
    return false;
  }
}

function loadRawConfig() {
  let raw = {};
  let existed = false;
  try {
    raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    existed = true;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const cfg = merge(JSON.parse(JSON.stringify(DEFAULTS)), raw);
  if (!Array.isArray(cfg.accounts)) cfg.accounts = [];
  let changed = false;
  if (cfg.account && cfg.account.username && !cfg.accounts.some((a) => a.username === cfg.account.username)) {
    const entry = {
      username: cfg.account.username,
      password: cfg.account.password ? cfg.account.password : '',
      register: cfg.account.register === true,
    };
    if (cfg.account.proxy) entry.proxy = cfg.account.proxy;
    cfg.accounts.push(entry);
    changed = true;
  }
  if (!existed || changed) saveRawConfig(cfg);
  return cfg;
}

function compileRe(src, name, errs) {
  if (src === null || src === undefined || src === '') return null;
  try {
    return new RegExp(String(src).normalize('NFC'), 'i');
  } catch (e) {
    errs.push(name + ': invalid regex (' + e.message + ')');
    return null;
  }
}

function buildConfig(rawCfg, env) {
  const cfg = merge(JSON.parse(JSON.stringify(DEFAULTS)), rawCfg);
  if (env.AFK_WEBHOOK) cfg.webhook.url = env.AFK_WEBHOOK;
  if (env.DISCORD_WEBHOOK_URL) cfg.discord.webhookUrl = env.DISCORD_WEBHOOK_URL;
  if (env.WEB_PORT && Number.isInteger(Number(env.WEB_PORT))) cfg.web.port = Number(env.WEB_PORT);
  if (env.WEB_PASSWORD) cfg.web.password = env.WEB_PASSWORD;
  const errs = [];
  if (!Number.isInteger(cfg.server.port) || cfg.server.port < 1 || cfg.server.port > 65535) {
    errs.push('server.port must be 1..65535');
  }
  if (!Number.isSafeInteger(cfg.keys.target) || cfg.keys.target <= 0) errs.push('keys.target must be a positive integer');
  const mi = cfg.lobby.menuItem;
  if (!mi.name && mi.hotbarSlot === null) errs.push('lobby.menuItem needs name or hotbarSlot');
  if (mi.hotbarSlot !== null && !(Number.isInteger(mi.hotbarSlot) && mi.hotbarSlot >= 0 && mi.hotbarSlot <= 8)) {
    errs.push('lobby.menuItem.hotbarSlot must be 0..8');
  }
  if (cfg.afk.minMs < 1000 || cfg.afk.maxMs < cfg.afk.minMs) errs.push('afk.minMs/maxMs invalid');
  cfg.re = {
    key: compileRe(cfg.keys.chatRegex, 'keys.chatRegex', errs),
    ban: compileRe(cfg.patterns.ban, 'patterns.ban', errs),
    wrongPassword: compileRe(cfg.patterns.wrongPassword, 'patterns.wrongPassword', errs),
    smpReady: compileRe(cfg.lobby.smpReadyRegex, 'lobby.smpReadyRegex', errs),
    warpConfirm: compileRe(cfg.lobby.warpConfirmRegex, 'lobby.warpConfirmRegex', errs),
    smpDisplay: compileRe(cfg.lobby.smpClick.displayRegex, 'lobby.smpClick.displayRegex', errs),
    dialogButton: compileRe(cfg.account.dialog.buttonRegex, 'account.dialog.buttonRegex', errs),
    dialogRegisterButton: compileRe(cfg.account.dialog.registerButtonRegex, 'account.dialog.registerButtonRegex', errs),
  };
  if (cfg.account.dialog.enabled && !cfg.re.dialogButton) errs.push('account.dialog.buttonRegex is required when dialog.enabled');
  if (errs.length) throw new Error(errs.join('; '));
  return cfg;
}

function extractKeyAmount(re, text) {
  if (!re || typeof text !== 'string') return 0;
  const m = re.exec(text);
  if (!m) return 0;
  const raw = m.groups && m.groups.n !== undefined ? m.groups.n : '1';
  const n = Number.parseInt(String(raw).replace(/[.,\s]/g, ''), 10);
  return Number.isSafeInteger(n) && n > 0 && n <= 100000 ? n : 0;
}

function backoffMs(failures, baseMs, maxMs, rnd) {
  const rfn = rnd ? rnd : Math.random;
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.min(Math.max(failures, 0), 10)));
  return Math.round(exp * (0.8 + 0.4 * rfn()));
}

const NBT_TYPES = new Set(['byte', 'short', 'int', 'long', 'float', 'double', 'byteArray', 'string', 'list', 'compound', 'intArray', 'longArray']);

function simplifyNbt(t) {
  if (t === null || typeof t !== 'object' || typeof t.type !== 'string') return t;
  if (t.type === 'compound') {
    const out = {};
    for (const [k, v] of Object.entries(t.value ? t.value : {})) out[k] = simplifyNbt(v);
    return out;
  }
  if (t.type === 'list') {
    const inner = t.value;
    if (!inner || !Array.isArray(inner.value)) return [];
    if (inner.type === 'compound') return inner.value.map((o) => simplifyNbt({ type: 'compound', value: o }));
    if (inner.type === 'list') return inner.value.map((l) => simplifyNbt({ type: 'list', value: l }));
    return inner.value.slice();
  }
  return t.value;
}

function unwrapNbt(x, depth) {
  const d = depth ? depth : 0;
  if (d > 4 || !isObj(x)) return x;
  if (typeof x.type === 'string' && NBT_TYPES.has(x.type)) return x;
  const vals = Object.values(x);
  if (vals.length > 0 && vals.every((v) => isObj(v) && typeof v.type === 'string' && NBT_TYPES.has(v.type))) {
    return { type: 'compound', value: x };
  }
  if (x.value !== undefined) return unwrapNbt(x.value, d + 1);
  return x;
}

function componentText(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(componentText).join('');
  if (!isObj(c)) return '';
  let s = typeof c.text === 'string' ? c.text : '';
  if (c.extra !== undefined) s += componentText(c.extra);
  return s;
}

function asComponent(v) {
  if (isObj(v) && typeof v.type === 'string' && NBT_TYPES.has(v.type) && ('value' in v)) return simplifyNbt(v);
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch (_) { return v; }
  }
  return v;
}

function itemText(item) {
  const parts = [item.displayName ? item.displayName : '', componentText(asComponent(item.customName))];
  if (Array.isArray(item.components)) {
    for (const c of item.components) {
      if (c && (c.type === 'custom_name' || c.type === 'item_name')) parts.push(componentText(asComponent(c.data)));
    }
  }
  return parts.join(' ').replace(/§./g, '').replace(/\s+/g, ' ').trim();
}

function itemMatches(item, rule) {
  if (!item || (!rule.itemName && !rule.re)) return false;
  if (rule.itemName && item.name !== rule.itemName) return false;
  if (rule.re && !rule.re.test(itemText(item))) return false;
  return true;
}

function resolveSmpSlot(win, rule) {
  const n = win.inventoryStart;
  if (rule.slot !== null) {
    if (!Number.isInteger(rule.slot) || rule.slot < 0 || rule.slot >= n) {
      return { error: 'smpClick.slot ' + rule.slot + ' outside 0..' + (n - 1) };
    }
    if (!win.slots[rule.slot]) return { error: 'smpClick.slot ' + rule.slot + ' is empty' };
    return { slot: rule.slot };
  }
  if (!rule.itemName && !rule.re) return { error: 'lobby.smpClick is not configured' };
  const hits = [];
  for (let i = 0; i < n; i++) if (itemMatches(win.slots[i], rule)) hits.push(i);
  if (hits.length !== 1) return { error: 'smpClick matched ' + hits.length + ' slots' };
  return { slot: hits[0] };
}

function findMenuItem(inventorySlots, rule) {
  const hotbar = [];
  for (let i = 0; i < 9; i++) {
    const it = inventorySlots[36 + i];
    if (it) hotbar.push({ item: it, idx: i });
  }
  if (rule.name) {
    const h = hotbar.find((x) => x.item.name === rule.name);
    if (h) return h;
  }
  if (rule.hotbarSlot !== null) return hotbar.find((x) => x.idx === rule.hotbarSlot) || null;
  return null;
}

function isAfkKeyItem(it) {
  if (!it) return false;
  const itemId = String(it.name || '').toLowerCase();
  const rawJson = JSON.stringify({
    d: it.displayName || '',
    c: it.components || null,
    n: it.nbt || null,
  }).replace(/§./g, '');
  const isCrateAfk =
    rawJson.includes('"excellentcrates:crate_key.id"') &&
    /"value"\s*:\s*"afk"/i.test(rawJson);
  const isNameAfk =
    itemId === 'tripwire_hook' &&
    (/ch[ìi]a\s*r(?:ương|uong)\s*afk/i.test(rawJson.normalize('NFC')) || /"afk"/i.test(rawJson));
  return isCrateAfk || isNameAfk;
}

function extractAfkKeyNameAndCount(bot) {
  let total = 0;
  const foundName = 'Chìa Rương AFK';
  if (!bot || !bot.inventory || !Array.isArray(bot.inventory.slots)) {
    return { count: 0, itemName: foundName };
  }
  for (const it of bot.inventory.slots) {
    if (!isAfkKeyItem(it)) continue;
    total += Number.isInteger(it.count) && it.count > 0 ? it.count : 1;
  }
  return { count: total, itemName: foundName };
}

const DISCORD_SUMMARY_INTERVAL_MS = 2 * 60 * 60 * 1000;
const ZONE_WATCHDOG_MS = 150 * 1000;
const ANTI_AFK_MOVE_MS = 65 * 1000;
const KEY_SAMPLE_MS = 30 * 1000;
const STATE_SAVE_MS = 30 * 1000;
const FORCE_END_MS = 5000;
const DEAD_SOCKET_RE = /EPIPE|ECONNRESET|ECONNABORTED|ERR_STREAM_(DESTROYED|WRITE_AFTER_END)|write after end/i;
const THROTTLE_KICK_RE = /already (online|connected|logged|playing)|logged in from another|another location|logging in too fast|throttl|too (fast|many)|đã (online|đăng nhập|kết nối)|quá nhanh|nơi khác/i;

// Xep lich ket noi de cac acc khong vao server cung luc
const joinSlots = [];
function reserveJoinDelay(delayMs, gapMs) {
  const now = Date.now();
  for (let i = joinSlots.length - 1; i >= 0; i--) if (joinSlots[i] < now - gapMs) joinSlots.splice(i, 1);
  let at = now + delayMs;
  joinSlots.sort((a, b) => a - b);
  for (const t of joinSlots) if (Math.abs(at - t) < gapMs) at = t + gapMs;
  joinSlots.push(at);
  return at - now;
}

function sendDiscordNotify(text, cfgObj, uiObj) {
  const webhookUrl =
    (cfgObj && cfgObj.discord && cfgObj.discord.webhookUrl) ||
    (cfgObj && cfgObj.webhook && cfgObj.webhook.url) ||
    process.env.DISCORD_WEBHOOK_URL ||
    '';
  if (!webhookUrl || typeof text !== 'string' || !text.trim()) return;
  try {
    const parsed = new URL(webhookUrl);
    const payload = JSON.stringify({ content: text.slice(0, 1900) });
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request({
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
    }, (res) => { res.resume(); });
    req.on('error', (err) => {
      if (uiObj && uiObj.warn) uiObj.warn('DISCORD', err.message);
    });
    req.write(payload);
    req.end();
  } catch (_) {}
}

function buildProxyConnectOption(acc, cfgObj, uiObj) {
  const p = (acc && acc.proxy) ? acc.proxy : ((cfgObj && cfgObj.proxy) ? cfgObj.proxy : null);
  if (!p || !p.host || !p.port) return null;
  const type = String(p.type || 'socks5').toLowerCase();
  const host = String(p.host).trim();
  const port = Number(p.port);
  const username = p.username ? String(p.username) : undefined;
  const password = p.password ? String(p.password) : undefined;
  if (!host || !port) return null;

  if (type === 'socks4' || type === 'socks5' || type === 'socks') {
    try {
      const { SocksClient } = require('socks');
      return (client) => {
        SocksClient.createConnection({
          proxy: {
            host: host,
            port: port,
            type: type === 'socks4' ? 4 : 5,
            userId: username,
            password: password,
          },
          command: 'connect',
          destination: {
            host: (cfgObj && cfgObj.server && cfgObj.server.host) || 'liemvn.com',
            port: (cfgObj && cfgObj.server && cfgObj.server.port) || 25565,
          },
        }).then((info) => {
          client.setSocket(info.socket);
          client.emit('connect');
        }).catch((err) => {
          client.emit('error', new Error('Proxy SOCKS error: ' + err.message));
        });
      };
    } catch (e) {
      if (uiObj && uiObj.warn) uiObj.warn('PROXY', 'Thiếu gói socks (npm i socks): ' + e.message);
      return null;
    }
  }

  if (type === 'http' || type === 'https') {
    try {
      const { HttpsProxyAgent } = require('https-proxy-agent');
      const authPart = username ? (encodeURIComponent(username) + ':' + encodeURIComponent(password || '') + '@') : '';
      return new HttpsProxyAgent(type + '://' + authPart + host + ':' + port);
    } catch (e) {
      if (uiObj && uiObj.warn) uiObj.warn('PROXY', 'Thiếu gói https-proxy-agent: ' + e.message);
      return null;
    }
  }
  return null;
}

function recordKeySample(st, countVal) {
  if (!st) return;
  const now = Date.now();
  const c = Math.max(0, Number(countVal) || 0);
  if (!Array.isArray(st.keyHistory)) st.keyHistory = [];
  const last = st.keyHistory[st.keyHistory.length - 1];
  if (last && last.k === c && now - last.t < KEY_SAMPLE_MS) return;
  st.keyHistory.push({ t: now, k: c });
  const cutoff = now - 2 * 60 * 60 * 1000;
  st.keyHistory = st.keyHistory.filter((item) => item && item.t >= cutoff && typeof item.k === 'number');
}

function calcKeysPerHour(st) {
  if (!st || !Array.isArray(st.keyHistory) || st.keyHistory.length < 2) return 0;
  const now = Date.now();
  const oneHourAgo = now - 60 * 60 * 1000;
  const recent = st.keyHistory.filter((item) => item.t >= oneHourAgo);
  const base = recent.length >= 2 ? recent[0] : st.keyHistory[0];
  const latest = st.keyHistory[st.keyHistory.length - 1];
  const deltaKeys = Math.max(0, (latest.k || 0) - (base.k || 0));
  const elapsedMs = Math.max(10000, (latest.t || now) - (base.t || now));
  return Math.round((deltaKeys * 3600000) / elapsedMs);
}

async function promptAccountProxy(askFn) {
  const useProxyAns = String(await askFn(C.cyan + 'Có gắn Proxy cho acc này không? (y/N): ' + C.reset) || '').trim().toLowerCase();
  if (useProxyAns !== 'y' && useProxyAns !== 'yes') return null;

  const pTypeRaw = String(await askFn(C.cyan + 'Loại proxy (socks5 / socks4 / http) [mặc định socks5]: ' + C.reset) || '').trim().toLowerCase();
  const type = (pTypeRaw === 'socks4' || pTypeRaw === 'http' || pTypeRaw === 'https') ? pTypeRaw : 'socks5';
  const hp = String(await askFn(C.cyan + 'Nhập IP:Port (vd 123.45.67.89:1080): ' + C.reset) || '').trim();
  const parts = hp.split(':');
  const host = (parts[0] || '').trim();
  const port = Number((parts[1] || '').trim());
  if (!host || !port || port < 1 || port > 65535) {
    console.log(C.yellow + 'IP:Port không hợp lệ, bỏ qua proxy.' + C.reset);
    return null;
  }
  const pUser = String(await askFn(C.cyan + 'Username proxy (Enter bỏ qua): ' + C.reset) || '').trim();
  const pPass = pUser ? String(await askFn(C.cyan + 'Password proxy (Enter bỏ qua): ' + C.reset) || '').trim() : '';
  const proxy = { type, host, port };
  if (pUser) proxy.username = pUser;
  if (pPass) proxy.password = pPass;
  return proxy;
}

function getStatePath(username) {
  const safe = String(username).replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(__dirname, 'state_' + safe + '.json');
}

function loadState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      keys: Number.isSafeInteger(s.keys) && s.keys >= 0 ? s.keys : 0,
      afkKeys: Number.isSafeInteger(s.afkKeys) && s.afkKeys >= 0 ? s.afkKeys : 0,
      afkKeyLabel: typeof s.afkKeyLabel === 'string' && s.afkKeyLabel ? s.afkKeyLabel : 'Chìa Rương AFK',
      notified: s.notified === true,
      lastJoinAt: s.lastJoinAt || null,
      lastOutAt: s.lastOutAt || null,
      lastDisconnectReason: typeof s.lastDisconnectReason === 'string' ? s.lastDisconnectReason : '',
      keyHistory: Array.isArray(s.keyHistory) ? s.keyHistory : [],
    };
  } catch (e) {
    if (e.code === 'ENOENT') {
      return {
        keys: 0,
        afkKeys: 0,
        afkKeyLabel: 'Chìa Rương AFK',
        notified: false,
        lastJoinAt: null,
        lastOutAt: null,
        lastDisconnectReason: '',
        keyHistory: [],
      };
    }
    throw e;
  }
}

function saveState(file, state) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({
    keys: Number(state.keys) || 0,
    afkKeys: Number(state.afkKeys) || 0,
    afkKeyLabel: state.afkKeyLabel || 'Chìa Rương AFK',
    notified: state.notified === true,
    lastJoinAt: state.lastJoinAt || null,
    lastOutAt: state.lastOutAt || null,
    lastDisconnectReason: state.lastDisconnectReason || '',
    keyHistory: Array.isArray(state.keyHistory) ? state.keyHistory.slice(-240) : [],
    updatedAt: new Date().toISOString(),
  }, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function collectButtons(d) {
  const out = [];
  const add = (b) => { if (isObj(b) && isObj(b.action)) out.push(b); };
  if (Array.isArray(d.actions)) d.actions.forEach(add);
  for (const k of ['yes', 'no', 'action', 'exit_action']) add(d[k]);
  return out;
}

function planDialogResponse(d, password, opts) {
  if (!isObj(d)) return { error: 'dialog is not an inline compound' };
  const inputs = Array.isArray(d.inputs) ? d.inputs.filter(isObj) : [];
  const texts = inputs.filter((i) => /(^|:)text$/.test(String(i.type)) && typeof i.key === 'string');
  let keys;
  let btnRe;
  if (opts.inputKey) {
    if (!inputs.some((i) => i.key === opts.inputKey)) return { error: 'no input with key ' + opts.inputKey };
    keys = [opts.inputKey];
    btnRe = opts.buttonRegex;
  } else if (texts.length === 1) {
    keys = [texts[0].key];
    btnRe = opts.buttonRegex;
  } else if (texts.length >= 2) {
    if (!opts.allowRegister) {
      return { error: 'dialog has ' + texts.length + ' text inputs: set register=true for this account' };
    }
    keys = texts.map((i) => i.key);
    btnRe = opts.registerButtonRegex || opts.buttonRegex;
  } else {
    return { error: 'dialog has no text input' };
  }
  if (!btnRe) return { error: 'button regex is not configured' };
  const hits = collectButtons(d).filter((b) => btnRe.test(JSON.stringify(b.label ? b.label : '').normalize('NFC')));
  if (hits.length !== 1) return { error: 'button regex matched ' + hits.length + ' buttons' };
  const a = hits[0].action;
  const type = String(a.type ? a.type : '').replace(/^minecraft:/, '');
  const mode = keys.length > 1 ? 'register' : 'login';
  if (type === 'dynamic/custom') {
    if (typeof a.id !== 'string' || !a.id) return { error: 'dynamic/custom action has no id' };
    const payload = {};
    for (const k of keys) payload[k] = password;
    return { kind: 'custom', mode: mode, id: a.id, payload: payload };
  }
  if (type === 'dynamic/run_command') {
    if (typeof a.template !== 'string') return { error: 'dynamic/run_command action has no template' };
    const cmd = a.template.replace(/\$\(([A-Za-z0-9_]+)\)/g, (_m, k) => (keys.includes(k) ? password : ''));
    return { kind: 'command', mode: mode, command: cmd.replace(/^\//, '') };
  }
  return { error: 'unsupported button action type ' + a.type };
}

function askQuestion(rl, promptText) {
  return new Promise((resolve) => rl.question(promptText, (ans) => resolve(ans.trim())));
}

async function selectAccountsCLI(rawCfg) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  while (true) {
    const cols = Math.max(36, Math.min(process.stdout.columns || 42, 72));
    const hr = C.dim + '─'.repeat(cols) + C.reset;
    console.clear();
__pixelBanner.showMenuBanner(['LIEMVN', 'LIEMVN MULTI-AFK'], 'LIEMVN LIEMVN MULTI-AFK');
    console.log(C.bold + C.cyan + '⚡ LIEMVN LIEMVN MULTI-AFK' + C.reset + C.dim + ' | Giãn cách ' + ((rawCfg.multi.staggerMs || 5000) / 1000) + 's/acc' + C.reset);
    console.log(hr);
    if (rawCfg.accounts.length === 0) {
      console.log(C.dim + '(Chưa có tài khoản nào)' + C.reset);
    } else {
      rawCfg.accounts.forEach((acc, idx) => {
        const badge = acc.register
          ? (C.yellow + '[REG]' + C.reset)
          : (C.green + '[LOG]' + C.reset);
        const proxyTag = acc.proxy && acc.proxy.host
          ? (C.cyan + ' [P:' + acc.proxy.type + ':' + acc.proxy.host + ':' + acc.proxy.port + ']' + C.reset)
          : '';
        console.log(C.cyan + '[' + (idx + 1) + ']' + C.reset + ' ' + C.bold + C.white + acc.username + C.reset + ' ' + badge + proxyTag);
      });
    }
    console.log(hr);
    console.log(
      C.yellow + '[1,2..]' + C.reset + ' Chọn | ' +
      C.green + '[ALL]' + C.reset + ' Tất cả | ' +
      C.magenta + '[R]' + C.reset + ' REG/LOG | ' +
      C.cyan + '[A]' + C.reset + ' Thêm | ' +
      C.red + '[D]' + C.reset + ' Xóa | ' +
      C.dim + '[Q]' + C.reset + ' Thoát'
    );
    const choice = await askQuestion(rl, C.bold + C.cyan + 'Chọn: ' + C.reset);
    const upper = choice.toUpperCase();
    if (upper === 'Q') { rl.close(); process.exit(0); }
    if (upper === 'A') {
      const username = await askQuestion(rl, C.cyan + 'Username: ' + C.reset);
      if (!username) continue;
      const password = await askQuestion(rl, C.cyan + 'Password: ' + C.reset);
      if (!password) continue;
      const regAns = await askQuestion(rl, C.yellow + 'Chưa đăng ký? (y/N): ' + C.reset);
      const isReg = /^y(es)?$/i.test(regAns);
      const proxy = await promptAccountProxy((q) => askQuestion(rl, q));

      const idx = rawCfg.accounts.findIndex((a) => a.username.toLowerCase() === username.toLowerCase());
      const entry = { username: username, password: password, register: isReg };
      if (proxy) entry.proxy = proxy;
      if (idx !== -1) rawCfg.accounts[idx] = entry;
      else rawCfg.accounts.push(entry);

      rawCfg.account.username = username;
      rawCfg.account.password = password;
      rawCfg.account.register = isReg;
      if (proxy) rawCfg.account.proxy = proxy;
      else delete rawCfg.account.proxy;

      saveRawConfig(rawCfg);
      continue;
    }
    if (upper === 'R' && rawCfg.accounts.length > 0) {
      const i = Number.parseInt(await askQuestion(rl, C.magenta + 'Số acc đổi REG/LOG: ' + C.reset), 10) - 1;
      if (i >= 0 && i < rawCfg.accounts.length) {
        rawCfg.accounts[i].register = !rawCfg.accounts[i].register;
        saveRawConfig(rawCfg);
      }
      continue;
    }
    if (upper === 'D' && rawCfg.accounts.length > 0) {
      const i = Number.parseInt(await askQuestion(rl, C.red + 'Số acc xóa: ' + C.reset), 10) - 1;
      if (i >= 0 && i < rawCfg.accounts.length) {
        rawCfg.accounts.splice(i, 1);
        saveRawConfig(rawCfg);
      }
      continue;
    }
    if (upper === 'ALL' && rawCfg.accounts.length > 0) { rl.close(); return rawCfg.accounts.slice(); }
    if (rawCfg.accounts.length > 0) {
      const nums = choice.split(/[\s,]+/).map((s) => Number.parseInt(s, 10) - 1).filter((n) => n >= 0 && n < rawCfg.accounts.length);
      const uniq = Array.from(new Set(nums));
      if (uniq.length > 0) {
        const sel = uniq.map((k) => rawCfg.accounts[k]);
        rawCfg.account.username = sel[0].username;
        rawCfg.account.password = sel[0].password;
        rawCfg.account.register = sel[0].register === true;
        if (sel[0].proxy) rawCfg.account.proxy = sel[0].proxy;
        else delete rawCfg.account.proxy;
        saveRawConfig(rawCfg);
        rl.close();
        return sel;
      }
    }
  }
}

function fmtDur(ms) {
  if (!ms || ms <= 0) return '00:00:00';
  const t = Math.floor(ms / 1000);
  const h = String(Math.floor(t / 3600)).padStart(2, '0');
  const m = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
  const s = String(t % 60).padStart(2, '0');
  return h + ':' + m + ':' + s;
}

function createMultiUI(workers, onCommand, headless) {
  const isTTY = !headless && Boolean(process.stdout.isTTY);
  const logs = [];
  let activeIdx = 0;
  let lastTypingAt = 0;

  function render() {
    if (!isTTY) return;
    if (Date.now() - lastTypingAt < 1200) return;
    const cols = Math.max(36, Math.min(process.stdout.columns || 42, 88));
    const rows = Math.max(14, process.stdout.rows || 24);
    const hr = C.dim + '─'.repeat(cols) + C.reset;
    const active = workers[activeIdx] ? workers[activeIdx] : workers[0];
    const header = C.bold + C.cyan + '⚡ LIEMVN MULTI-AFK (' + workers.length + ')' + C.reset +
      C.dim + ' | Chat: ' + C.reset + C.bold + C.yellow + (active ? active.username : '-') + C.reset;
    const lines = ['\x1b[2J\x1b[H', fitAnsi(header, cols), hr];

    workers.forEach((w, i) => {
      const st = w.getStats();
      const pos = st.pos ? (st.pos.x + ',' + st.pos.y + ',' + st.pos.z) : '-';
      const isSel = i === activeIdx;
      const mark = isSel ? (C.bold + C.green + '▶' + C.reset) : ' ';
      const idxTxt = (isSel ? C.bold + C.green : C.cyan) + '[' + (i + 1) + ']' + C.reset;
      const nameTxt = (isSel ? C.bold + C.white : C.white) + w.username + C.reset;
      const afkTxt = C.dim + fmtDur(st.afkSince ? Date.now() - st.afkSince : 0) + C.reset;
      const keyTxt = C.magenta + 'K:' + (st.afkKeys != null ? st.afkKeys : st.keys) + C.reset;
      const posTxt = C.dim + '(' + pos + ')' + C.reset;
      const row = mark + idxTxt + ' ' + nameTxt + ' [' + colorStage(st.stage) + '] ' + afkTxt + ' ' + keyTxt + ' ' + posTxt;
      lines.push(fitAnsi(row, cols));
    });

    lines.push(hr);
    lines.push(fitAnsi(C.dim + '@1,@2 đổi | /all <lệnh> | /stats | /relog | /quit' + C.reset, cols));
    const logBudget = Math.max(4, Math.min(8, rows - lines.length - 2));
    for (const l of logs.slice(-logBudget)) {
      const colored = C.dim + '[' + l.tm + ']' + C.reset + ' ' +
        C.white + l.bot + C.reset + ':' + colorTag(l.tag) + ' ' + l.msg;
      lines.push(fitAnsi(colored, cols));
    }
    lines.push(C.bold + C.cyan + '[' + (active ? active.username : '') + ']> ' + C.reset);
    process.stdout.write(lines.join('\n'));
  }

  function push(botName, tag, msg) {
    const clean = String(msg).replace(/§./g, '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const tm = new Date().toTimeString().slice(0, 8);
    logs.push({ tm, bot: botName, tag, msg: clean });
    if (logs.length > 40) logs.shift();
    // che do web: terminal chi in canh bao, loi va thong tin web
    if (!isTTY) { if (!headless || tag === 'WARN' || tag === 'ERR' || botName === 'WEB') console.log(tm, botName, tag, clean); }
    else render();
  }

  if (isTTY) {
    process.stdin.on('data', () => { lastTypingAt = Date.now(); });
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
    rl.on('line', (line) => {
      lastTypingAt = 0;
      const cmd = line.trim();
      if (!cmd) return render();
      if (cmd === '/quit' || cmd === '/exit') return onCommand('__QUIT__', -1);
      if (cmd === '/stats' || cmd.startsWith('/relog')) return onCommand(cmd, activeIdx);
      const m = /^@(\d+)$/.exec(cmd);
      if (m) {
        const idx = Number.parseInt(m[1], 10) - 1;
        if (idx >= 0 && idx < workers.length) { activeIdx = idx; push('SYS', 'OK', 'Chat -> ' + workers[idx].username); }
        return;
      }
      if (cmd.startsWith('/all ')) return onCommand(cmd.slice(5).trim(), -1);
      onCommand(cmd, activeIdx);
    });
    setInterval(render, 1500);
  }

  return {
    log: (b, m) => push(b, 'SYS', m),
    chat: (b, m) => push(b, 'CHAT', m),
    warn: (b, m) => push(b, 'WARN', m),
    err: (b, m) => push(b, 'ERR', m),
    afk: (b, m) => push(b, 'AFK', m),
    getLogs: () => logs.slice(-30).map((l) => '[' + l.tm + '] [' + l.bot + ':' + l.tag + '] ' + l.msg),
    render: render,
  };
}

function startMobileOverviewEndpoint(port, workers, ui, auth) {
  if (!port) return null;
  const server = http.createServer((req, res) => {
    if (auth && !auth(req, res)) return;
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/api/overview') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({
        updatedAt: new Date().toISOString(),
        accounts: workers.map((w) => {
          const st = w.getStats();
          return {
            username: st.username,
            zone: st.zone || 'Lobby',
            stage: st.stage,
            afkMs: st.afkSince ? Date.now() - st.afkSince : 0,
            pos: st.pos,
            keys: st.afkKeys != null ? st.afkKeys : st.keys,
            failures: st.failures,
          };
        }),
        logs: ui.getLogs ? ui.getLogs() : [],
      }));
    }
    res.writeHead(404);
    res.end();
  });
  server.on('error', () => {});
  server.listen(Number(port) + 1);
  return server;
}

const SELL_MIN_SEC = 10;
const SELL_REACH = 4.5; // tam voi chuot phai (block)
const SELL_BUTTON_RE = /b[áa]nt[ấa]tc[ảa]|sellall/;

// Gom chu tu ten/lore vat pham (chuoi thuong, JSON chat hoac NBT)
function plainText(v, depth) {
  const d = depth || 0;
  if (v == null || d > 12) return '';
  if (typeof v === 'string') {
    if (/^\s*[[{"]/.test(v)) {
      try { return plainText(JSON.parse(v), d + 1); } catch (_) {}
    }
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => plainText(x, d + 1)).join('');
  if (typeof v !== 'object') return '';
  if (typeof v.type === 'string' && 'value' in v) return plainText(v.value, d + 1);
  return plainText(v.text, d + 1) + plainText(v[''], d + 1) + plainText(v.extra, d + 1);
}
const squash = (t) => String(t).replace(/§./g, '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
function itemLabel(it) {
  const parts = [plainText(it.customName), plainText(it.displayName)];
  if (Array.isArray(it.customLore)) it.customLore.forEach((l) => parts.push(plainText(l)));
  else parts.push(plainText(it.customLore));
  (it.components || []).forEach((cp) => { if (cp && /name|lore/.test(String(cp.type))) parts.push(plainText(cp.data)); });
  return parts.map(squash).join('|');
}
// Tim nut ban trong phan o cua menu (khong dung den tui do cua bot)
function findSellSlot(win) {
  const top = win.slots.slice(0, win.inventoryStart);
  const byName = top.findIndex((it) => it && SELL_BUTTON_RE.test(itemLabel(it)));
  if (byName !== -1) return byName;
  const bottles = top.map((it, i) => (it && it.name === 'experience_bottle' ? i : -1)).filter((i) => i !== -1);
  return bottles.length === 1 ? bottles[0] : -1;
}

// Nut ruong loot trong menu long: o cau hinh (mac dinh 13 = o giua hang 2), khong co thi tim vat pham 'chest'
function findLootSlot(win, want) {
  const top = win.slots.slice(0, win.inventoryStart);
  const w = Number(want);
  if (Number.isInteger(w) && top[w] && top[w].name !== 'experience_bottle') return w;
  return top.findIndex((it) => it && it.name === 'chest');
}

// Doc so tien tu bang diem ben phai (scoreboard / team). Tra ve so nguyen hoac null
function readMoney(bot, re) {
  const txt = (v) => {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v.toString === 'function' && v.toString !== Object.prototype.toString) {
      const t = v.toString();
      if (t && t !== '[object Object]') return t;
    }
    return plainText(v);
  };
  const lines = [];
  try {
    Object.values(bot.scoreboards || {}).forEach((sb) => {
      const items = (sb && sb.itemsMap) || {};
      Object.keys(items).forEach((k) => { const it = items[k] || {}; lines.push(txt(it.displayName) + ' ' + txt(it.name)); });
    });
  } catch (_) {}
  try {
    Object.values(bot.teams || {}).forEach((t) => {
      if (t) lines.push(txt(t.prefix) + (Array.isArray(t.members) ? t.members.join('') : '') + txt(t.suffix));
    });
  } catch (_) {}
  for (const line of lines) {
    const clean = line.replace(/§./g, '').normalize('NFC');
    const m = re.exec(clean);
    if (!m) continue;
    const digits = String(m[1]).replace(/[^0-9]/g, '');
    if (digits && digits.length < 16) return Number(digits);
  }
  return null;
}

const BASE_VIEW_CHUNKS = 6; // tam nhin khi treo base, lon hon de giu nhieu chunk quanh bot

function createWorker(accEntry, cfg, rawCfg, ui) {
  // Che do AFK base cua rieng acc nay (doc moi lan de doi tren web co tac dung ngay)
  const baseMode = () => {
    const a = (rawCfg.accounts || []).find((x) => x.username === accEntry.username) || accEntry;
    return a.base && a.base.on ? a.base : null;
  };
  const viewChunks = () => (baseMode() ? BASE_VIEW_CHUNKS : cfg.performance.viewChunks || 2);
  const mineflayer = require('mineflayer');
  let nbt = null;
  try { nbt = require('prismarine-nbt'); } catch (_) {}
  const username = accEntry.username;
  const password = accEntry.password;
  const statePath = getStatePath(username);
  let state = loadState(statePath);
  let current = null;
  let failures = 0;
  let stopping = false;
  let stopReason = '';
  const chatLog = []; // chat rieng cua acc nay, giu qua cac lan reconnect
  function addChat(text, mine) {
    let line = String(text || '').replace(/§./g, '').trim();
    if (!line) return;
    // khong luu mat khau khi gui /login, /register...
    if (mine) line = line.replace(/^(\/(?:login|l|register|reg|changepassword)\s+).*/i, '$1******');
    chatLog.push({ t: Date.now(), m: line.slice(0, 500), mine: Boolean(mine) });
    if (chatLog.length > 150) chatLog.shift();
  }
  let staggerTimer = null; // timer duy nhat cho moi lan vao lai
  let waitStage = 'STOPPED';
  const moneyLog = []; // mau so tien theo thoi gian de tinh doanh thu 1h

  function clearPending() {
    if (staggerTimer) {
      clearTimeout(staggerTimer);
      staggerTimer = null;
    }
  }

  function scheduleStart(delayMs) {
    clearPending();
    staggerTimer = setTimeout(() => { staggerTimer = null; startSession(); }, delayMs);
  }

  // Bo phien cu: su kien 'end' cua no se khong duoc tao them reconnect
  function discardCurrent(why) {
    const old = current;
    if (!old) return;
    current = null;
    old.discarded = true;
    if (!old.ended) {
      state.lastOutAt = Date.now();
      state.lastDisconnectReason = why;
    }
    old.teardown();
    try { old.bot.end(why); } catch (_) {}
  }

  function startReal() {
    stopping = false;
    if (current && current.alive && !current.ended) return;
    failures = 0;
    clearPending();
    discardCurrent('restart');
    startSession();
  }

  function stop(reason) {
    stopReason = reason;
    stopping = true;
    clearPending();
    if (current) {
      current.teardown();
      try { current.bot.quit(); } catch (_) {}
    }
    waitStage = 'STOPPED';
    ui.err(username, 'STOP: ' + reason);
  }

  function relogNow() {
    if (stopping) return;
    ui.warn(username, 'Relog vào lại khu AFK...');
    discardCurrent('manual_relog');
    failures = 0;
    waitStage = 'DISCONNECTED';
    scheduleStart(1500);
  }

  function startSession() {
    if (stopping) return;
    clearPending();
    discardCurrent('new_session');
    waitStage = 'JOIN';
    const latest = (rawCfg.accounts || []).find((a) => a.username === username) || accEntry;
    const shouldRegister = latest.register === true;
    const pOpt = buildProxyConnectOption(latest, cfg, ui);

    const botOpts = {
      host: cfg.server.host,
      port: cfg.server.port,
      username: username,
      version: cfg.server.version ? cfg.server.version : false,
      auth: 'offline',
      checkTimeoutInterval: cfg.timing.keepAliveTimeoutMs,
      viewDistance: viewChunks(),
      // Tat cac plugin mineflayer ma bot AFK khong dung den
      plugins: Object.fromEntries((cfg.performance.disablePlugins || []).map((name) => [name, false])),
    };
    if (typeof pOpt === 'function') botOpts.connect = pOpt;
    else if (pOpt) botOpts.agent = pOpt;

    const bot = mineflayer.createBot(botOpts);

    state.lastJoinAt = Date.now();
    state.lastDisconnectReason = '';
    saveState(statePath, state);

    const s = {
      bot: bot,
      stage: 'JOIN',
      zone: 'Lobby',
      alive: true,
      ended: false,
      discarded: false,
      closeReason: '',
      kickText: '',
      errorText: '',
      afkTimer: null,
      warpTimer: null,
      trade: null, // dang giao key: { player }
      throwing: false,
      selling: false,
      sellInfo: '',
      lastSellAt: 0,
      reachedAfk: false,
      afkSince: 0,
      connectedAt: Date.now(),
      afkKeyCount: state.afkKeys || 0,
      afkKeyLabel: state.afkKeyLabel || 'Chìa Rương AFK',
      timers: new Set(),
      loginTries: 0,
      menuTries: 0,
      warpTries: 0,
      warpPending: false,
      dialogPlan: null,
      dialogSent: false,
      dialogAnswers: 0,
    };
    current = s;

    const later = (fn, ms) => {
      const t = setTimeout(() => { s.timers.delete(t); if (s.alive && !stopping) fn(); }, ms);
      s.timers.add(t);
      return t;
    };
    s.teardown = () => {
      s.alive = false;
      try { bot.physicsEnabled = false; } catch (_) {} // ngung gui goi tin vao ket noi da bo
      for (const t of s.timers) clearTimeout(t);
      s.timers.clear();
      try { bot.clearControlStates(); } catch (_) {}
    };
    const cancel = (t) => { if (t) { clearTimeout(t); s.timers.delete(t); } };
    const setStage = (st) => {
      s.stage = st;
      waitStage = st;
      if (st !== 'AFK') { try { bot.clearControlStates(); } catch (_) {} }
      ui.log(username, 'stage ' + st);
    };
    // Dong ket noi; neu 'end' khong ban ra (vd loi proxy) thi tu xu ly de khong bi treo
    const closeSession = (why) => {
      s.closeReason = why;
      try { bot.end(why); } catch (_) {}
      setTimeout(() => onSessionEnd(why), FORCE_END_MS);
    };
    const fail = (why) => { if (s.closeReason || s.ended) return; ui.err(username, 'fail: ' + why); closeSession(why); };
    let lastErrorAt = 0;
    // Loi mang: moi loi chi ghi 1 lan; socket da chet (EPIPE...) thi dong ngay roi reconnect
    function onNetError(e) {
      const text = String(e && e.message ? e.message : e || 'loi ket noi');
      const repeated = text === s.errorText && Date.now() - lastErrorAt < 30000;
      const dead = DEAD_SOCKET_RE.test(text + ' ' + ((e && e.code) || ''));
      s.errorText = text;
      if (!repeated) {
        lastErrorAt = Date.now();
        if (!s.ended) ui.err(username, 'Đường truyền: ' + text);
      }
      if (dead && !s.ended && !s.closeReason) {
        try { bot.physicsEnabled = false; } catch (_) {}
        closeSession('mat ket noi: ' + text);
      }
    }

    let lastZone = '';
    const setZone = (z) => {
      const cleanZ = String(z || '').replace(/§./g, '').trim();
      if (!cleanZ || cleanZ === lastZone) return;
      lastZone = cleanZ;
      s.zone = cleanZ;
      ui.log(username, 'Đang ở khu: ' + cleanZ);
    };

    later(() => { if (s.stage === 'JOIN') fail('join timeout'); }, cfg.timing.joinTimeoutMs);

    function doLogin() {
      if (s.loginTries >= cfg.timing.loginRetries) return fail('no menu item after auth');
      s.loginTries++;
      if (s.dialogPlan) {
        if (s.dialogSent && s.loginTries === 1) ui.log(username, 'dialog sent, waiting');
        else submitDialog();
      } else {
        bot.chat(shouldRegister ? ('/register ' + password + ' ' + password) : ('/login ' + password));
        ui.log(username, 'sent ' + (shouldRegister ? 'register' : 'login') + ' #' + s.loginTries);
      }
      setStage('AUTH_WAIT');
      waitMenuItem(Date.now() + cfg.timing.menuTimeoutMs);
    }

    function submitDialog() {
      const plan = s.dialogPlan;
      if (!plan) return;
      if (s.dialogAnswers >= 3) return stop('dialog repeated');
      s.dialogAnswers++;
      s.dialogSent = true;
      try {
        if (plan.kind === 'command') {
          bot.chat('/' + plan.command);
          return;
        }
        if (!nbt) throw new Error('missing prismarine-nbt');
        const comp = {};
        for (const [k, v] of Object.entries(plan.payload)) comp[k] = nbt.string(v);
        bot._client.write('custom_click_action', { id: plan.id, payload: nbt.comp(comp) });
      } catch (e) {
        stop('dialog error: ' + e.message);
      }
    }

    function onShowDialog(meta, data) {
      const simple = simplifyNbt(unwrapNbt(data.dialog));
      if (!cfg.account.dialog.enabled) return;
      if (meta.state !== 'configuration' && ['JOIN', 'AUTH', 'AUTH_WAIT'].indexOf(s.stage) === -1) return;
      const plan = planDialogResponse(simple, password, {
        inputKey: cfg.account.dialog.inputKey,
        buttonRegex: cfg.re.dialogButton,
        registerButtonRegex: cfg.re.dialogRegisterButton,
        allowRegister: shouldRegister,
      });
      if (plan.error) return ui.log(username, 'dialog skip: ' + plan.error);
      s.dialogPlan = plan;
      if (meta.state === 'configuration') submitDialog();
      else if (s.stage === 'AUTH_WAIT') later(submitDialog, cfg.timing.dialogDelayMs);
    }

    bot._client.on('packet', (data, meta) => {
      if (meta && meta.name === 'show_dialog') onShowDialog(meta, data);
    });
    bot._client.on('error', (err) => onNetError(err));

    function waitMenuItem(deadline) {
      if (s.stage !== 'AUTH_WAIT') return;
      const found = findMenuItem(bot.inventory.slots, cfg.lobby.menuItem);
      if (found) return openMenu(found);
      if (Date.now() > deadline) { setStage('AUTH'); return later(doLogin, cfg.timing.loginRetryGapMs); }
      later(() => waitMenuItem(deadline), 1000);
    }

    function openMenu(found) {
      s.menuTries++;
      setStage('MENU');
      bot.setQuickBarSlot(found.idx);
      later(() => bot.activateItem(), 500);
      later(() => {
        if (s.stage !== 'MENU') return;
        if (s.menuTries >= 3) return fail('menu timeout');
        const again = findMenuItem(bot.inventory.slots, cfg.lobby.menuItem);
        if (again) openMenu(again);
        else fail('menu item missing');
      }, cfg.timing.windowTimeoutMs);
    }

    bot.on('windowOpen', (win) => {
      if (s.stage !== 'MENU') return;
      later(() => handleMenuWindow(win), cfg.timing.clickDelayMs);
    });

    function handleMenuWindow(win) {
      if (s.stage !== 'MENU') return;
      if (bot.currentWindow !== win) return fail('menu closed');
      const r = resolveSmpSlot(win, { slot: cfg.lobby.smpClick.slot, itemName: cfg.lobby.smpClick.itemName, re: cfg.re.smpDisplay });
      if (r.error) return stop(r.error);
      cfg.lobby.smpClick.slot = r.slot;
      if (rawCfg.lobby.smpClick.slot !== r.slot) {
        rawCfg.lobby.smpClick.slot = r.slot;
        saveRawConfig(rawCfg);
      }
      setStage('CLICK');
      Promise.resolve(bot.clickWindow(r.slot, 0, 0)).catch((e) => fail('click: ' + e.message));
      later(() => { if (s.stage === 'CLICK') fail('click no effect'); }, cfg.timing.transferTimeoutMs);
    }

    function confirmClick() {
      if (!s.alive || s.stage !== 'CLICK') return;
      setZone('SMP Lucky');
      setStage('WARP');
      s.warpTries = 0;
      s.warpPending = false;
      scheduleWarp();
    }

    function scheduleWarp() {
      cancel(s.warpTimer);
      s.warpTimer = later(doWarp, cfg.timing.settleMs);
    }

    function doWarp() {
      if (s.stage !== 'WARP') return;
      if (s.warpTries >= cfg.timing.warpRetries) return fail('warp timeout');
      s.warpTries++;
      s.warpPending = true;
      const target = baseMode() ? baseMode().command : cfg.lobby.warpCommand;
      ui.log(username, 'Đang vào warp: ' + target);
      bot.chat(target);
      cancel(s.warpTimer);
      s.warpTimer = later(() => { if (s.stage === 'WARP' && s.warpPending) doWarp(); }, cfg.timing.warpConfirmMs);
    }

    function confirmWarp() {
      if (!s.alive || s.stage !== 'WARP' || !s.warpPending) return;
      s.warpPending = false;
      cancel(s.warpTimer);
      lastZone = '';
      setZone(baseMode() ? 'Base' : 'Khu AFK');
      ui.log(username, 'Đã vào warp (' + (baseMode() ? baseMode().command : cfg.lobby.warpCommand) + ')');
      enterAfk();
    }

    const rand = (a, b) => a + Math.random() * (b - a);
    const dirs = ['forward', 'back', 'left', 'right'];

    const NO_KEY_RELOG_MS = 45 * 60 * 1000;
    let lastKeyGainAt = Date.now();
    let lastTrackedKeys = Math.max(Number(state.keys) || 0, Number(state.afkKeys) || 0);
    let noKeyRelogDoneForStreak = false;

    function markKeyProgress(newTotal, reasonTag) {
      const val = Number(newTotal) || 0;
      if (val > lastTrackedKeys) {
        lastTrackedKeys = val;
        lastKeyGainAt = Date.now();
        noKeyRelogDoneForStreak = false;
        if (reasonTag) {
          ui.log(username, 'Tăng key (' + reasonTag + '): ' + val);
        }
      }
    }

    const noKeyTimer = setInterval(() => {
      if (!s.alive || stopping) return;
      if (s.trade || baseMode()) { lastKeyGainAt = Date.now(); return; } // treo base khong co key
      if (s.stage !== 'AFK') return;
      const curKeys = Math.max(
        Number(s.afkKeyCount) || 0,
        Number(state.afkKeys) || 0,
        Number(state.keys) || 0
      );
      if (curKeys > lastTrackedKeys) {
        markKeyProgress(curKeys, 'inv');
        return;
      }
      if (!noKeyRelogDoneForStreak && Date.now() - lastKeyGainAt >= NO_KEY_RELOG_MS) {
        noKeyRelogDoneForStreak = true;
        lastKeyGainAt = Date.now();
        ui.warn(username, '45 phút không + key -> Out ra vào lại khu AFK');
        s.teardown();
        closeSession('relog_no_key_45m');
      }
    }, 15000);
    s.timers.add(noKeyTimer);

    let lastInvCount = null;
    let lastSavedAt = 0;
    let lastSavedSig = '';
    let scanQueued = false;

    function scanAndSyncRealtimeKeys(sourceTag) {
      try {
        // Chi dem khi dang o khu AFK, tranh ghi de so key bang 0 luc con o lobby
        if (!s.alive || s.stage !== 'AFK') return;
        if (!bot || !bot.inventory || !Array.isArray(bot.inventory.slots)) return;
        const info = extractAfkKeyNameAndCount(bot);
        const liveCount = Number.isInteger(info.count) && info.count >= 0 ? info.count : 0;
        const gained = lastInvCount !== null && liveCount > lastInvCount;
        lastInvCount = liveCount;
        s.afkKeyCount = liveCount;
        s.afkKeyLabel = info.itemName || 'Chìa Rương AFK';
        state.afkKeys = liveCount;
        if (liveCount > state.keys) state.keys = liveCount;
        if (gained) {
          // Tang so voi lan quet truoc (ke ca sau khi da vut/dung key) deu tinh la co key
          lastKeyGainAt = Date.now();
          noKeyRelogDoneForStreak = false;
        }
        markKeyProgress(Math.max(liveCount, state.keys || 0), gained ? sourceTag : '');
        recordKeySample(state, liveCount > 0 || !cfg.re.key ? liveCount : state.keys);
        const sig = state.afkKeys + ':' + state.keys;
        if (sig !== lastSavedSig || Date.now() - lastSavedAt >= STATE_SAVE_MS) {
          saveState(statePath, state);
          lastSavedSig = sig;
          lastSavedAt = Date.now();
        }
      } catch (e) {
        ui.warn(username, 'quét key lỗi: ' + e.message);
      }
    }

    // Gom nhieu su kien updateSlot thanh 1 lan quet
    function queueScan(tag) {
      if (scanQueued) return;
      scanQueued = true;
      later(() => { scanQueued = false; scanAndSyncRealtimeKeys(tag); }, 300);
    }

    const realtimeKeyTimer = setInterval(() => {
      if (!s.alive || stopping) return;
      scanAndSyncRealtimeKeys('tick');
    }, 2000);
    s.timers.add(realtimeKeyTimer);

    const antiAfkTimer = setInterval(() => {
      if (!s.alive || stopping) return;
      if (s.stage !== 'AFK' || s.trade || !bot || !bot.entity) return;
      if (baseMode() && !baseMode().move) return;
      try {
        const yaw = bot.entity.yaw + ((Math.random() - 0.5) * 0.35);
        const pitch = Math.max(-0.4, Math.min(0.4, bot.entity.pitch + ((Math.random() - 0.5) * 0.15)));
        Promise.resolve(bot.look(yaw, pitch, false)).catch(() => {});
        if (Math.random() < 0.45) {
          bot.setControlState('jump', true);
          later(() => { try { bot.setControlState('jump', false); } catch (_) {} }, 220);
        }
        if (Math.random() < 0.5 && typeof bot.swingArm === 'function') {
          bot.swingArm('right');
        }
      } catch (_) {}
    }, ANTI_AFK_MOVE_MS);
    s.timers.add(antiAfkTimer);

    const zoneWatchdogTimer = setInterval(() => {
      if (!s.alive || stopping) return;
      if (s.stage !== 'AFK' || s.trade) return;
      const z = String(s.zone || '').toLowerCase();
      const wrongZone = z.includes('lobby') || z.includes('hub') || z.includes('spawn');
      if (wrongZone) {
        ui.warn(username, 'Watchdog phát hiện lạc khu (' + (s.zone || 'unknown') + ') -> Vào lại khu AFK');
        setStage('WARP');
        s.reachedAfk = false;
        s.warpTries = 0;
        s.warpPending = false;
        doWarp();
      }
    }, ZONE_WATCHDOG_MS);
    s.timers.add(zoneWatchdogTimer);

    function enterAfk() {
      s.reachedAfk = true;
      s.afkSince = Date.now();
      lastKeyGainAt = Date.now();
      noKeyRelogDoneForStreak = false;
      setStage('AFK');
      scanAndSyncRealtimeKeys('enter-afk');
      scheduleAfkTick(rand(3000, 6000));
    }

    function scheduleAfkTick(ms) {
      cancel(s.afkTimer);
      s.afkTimer = later(afkTick, ms);
    }

    function afkTick() {
      if (s.stage !== 'AFK') return;
      if (s.trade) return scheduleAfkTick(cfg.afk.minMs); // dang giao key thi dung yen
      if (baseMode() && !baseMode().move) {
        // dung yen tai base, chi xoay nhe goc nhin
        const p = bot.entity;
        if (p && Number.isFinite(p.yaw)) Promise.resolve(bot.look(p.yaw + (Math.random() - 0.5) * 0.3, p.pitch, false)).catch(() => {});
        return scheduleAfkTick(rand(cfg.afk.minMs, cfg.afk.maxMs));
      }
      const e = bot.entity;
      if (e && Number.isFinite(e.yaw) && Number.isFinite(e.pitch)) {
        Promise.resolve(bot.look(e.yaw + (Math.random() - 0.5) * 2.2, Math.max(-1.2, Math.min(1.2, (Math.random() - 0.5) * 0.9)), false)).catch(() => {});
      }
      if (Math.random() < (cfg.afk.moveChance ? cfg.afk.moveChance : 0.65)) {
        const dir = dirs[Math.floor(Math.random() * dirs.length)];
        const opp = { forward: 'back', back: 'forward', left: 'right', right: 'left' }[dir];
        const ms = Math.round(rand(220, 480));
        bot.setControlState(dir, true);
        later(() => {
          bot.setControlState(dir, false);
          later(() => {
            if (s.stage !== 'AFK' || s.trade) return;
            bot.setControlState(opp, true);
            later(() => bot.setControlState(opp, false), Math.round(ms * 0.85));
          }, 300);
        }, ms);
      }
      if (Math.random() < (cfg.afk.jumpChance ? cfg.afk.jumpChance : 0.35)) {
        bot.setControlState('jump', true);
        later(() => bot.setControlState('jump', false), 220);
      } else if (Math.random() < (cfg.afk.sneakChance ? cfg.afk.sneakChance : 0.25)) {
        bot.setControlState('sneak', true);
        later(() => bot.setControlState('sneak', false), Math.round(rand(400, 900)));
      } else {
        bot.swingArm('right');
      }
      ui.afk(username, 'tick');
      scheduleAfkTick(rand(cfg.afk.minMs, cfg.afk.maxMs));
    }

    let lastWorld = 0;
    const worldChanged = () => {
      const now = Date.now();
      if (!s.alive || now - lastWorld < 500) return;
      lastWorld = now;
      if (s.stage === 'JOIN') {
        ui.log(username, 'Đã vào server ' + cfg.server.host);
        setZone('Lobby');
        setStage('AUTH');
        later(doLogin, cfg.timing.loginDelayMs);
      } else if (s.stage === 'CLICK') confirmClick();
      else if (s.stage === 'WARP') confirmWarp();
      else if (s.stage === 'AFK' && !s.trade && now - s.afkSince >= cfg.timing.worldGraceMs) {
        // Bo qua spawn/respawn den tre cua chinh lan warp vua xong (tranh warp lap lai)
        setStage('WARP');
        s.warpTries = 0;
        s.warpPending = false;
        scheduleWarp();
      }
      later(() => scanAndSyncRealtimeKeys('world'), 800);
      later(() => scanAndSyncRealtimeKeys('world-2s'), 2000);
    };

    // ---- Giao key: nguoi dung tu quyet dinh luc nem ----
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const findPlayer = (name) => {
      const players = bot.players || {};
      const key = Object.keys(players).find((n) => n.toLowerCase() === name.toLowerCase());
      return key ? players[key] : null;
    };
    const playerDistance = (name) => {
      const p = findPlayer(name);
      const a = p && p.entity ? p.entity.position : null;
      const b = bot.entity ? bot.entity.position : null;
      if (!a || !b) return null;
      return Math.round(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * 10) / 10;
    };
    // Danh sach nguoi choi theo tab list ma server gui cho bot
    s.listPlayers = () => Object.keys(bot.players || {})
      .filter((n) => /^[A-Za-z0-9_.*]{1,32}$/.test(n) && n.toLowerCase() !== username.toLowerCase())
      .map((n) => ({ name: n, distance: playerDistance(n) }))
      .sort((a, b) => (a.distance === null) - (b.distance === null) || a.distance - b.distance || a.name.localeCompare(b.name));
    s.tradeInfo = () => (s.trade ? { player: s.trade.player, distance: playerDistance(s.trade.player) } : null);

    s.teleport = (player, mode) => {
      if (s.selling) return { ok: false, error: 'Đang bán đồ, đợi vài giây' };
      if (s.stage !== 'AFK') return { ok: false, error: 'Acc phải đang ở khu AFK' };
      if (s.throwing) return { ok: false, error: 'Đang ném, hãy đợi' };
      const tpl = mode === 'tpahere' ? cfg.trade.tpahereCommand : cfg.trade.tpaCommand;
      s.trade = { player: player };
      cancel(s.warpTimer);
      try { bot.clearControlStates(); } catch (_) {}
      const command = tpl.replace('{player}', player);
      bot.chat(command);
      addChat(command, true);
      ui.log(username, 'Giao key: đã gửi ' + command);
      return { ok: true };
    };

    s.throwKeys = async (amount) => {
      if (!s.trade) return { ok: false, error: 'Hãy gửi TP trước' };
      if (s.throwing) return { ok: false, error: 'Đang ném, hãy đợi' };
      if (bot.currentWindow) return { ok: false, error: 'Bot đang mở một menu, chưa ném được' };
      const target = s.trade.player;
      const dist = playerDistance(target);
      if (dist === null || dist > cfg.trade.maxDistance) {
        return { ok: false, error: dist === null ? 'Bot chưa thấy ' + target + ' ở gần' : target + ' còn cách ' + dist + ' block' };
      }
      const keySlots = () => bot.inventory.slots
        .map((it, slot) => ({ it: it, slot: slot }))
        .filter((x) => x.slot >= 9 && x.slot <= 45 && isAfkKeyItem(x.it));
      const have = keySlots().reduce((sum, x) => sum + x.it.count, 0);
      if (!have) return { ok: false, error: 'Không có key trong túi' };
      let left = amount === 'all' ? have : Math.min(amount, have);
      let thrown = 0;
      const trade = s.trade;
      const stillOk = () => s.alive && s.trade === trade;
      s.throwing = true;
      try {
        await bot.lookAt(findPlayer(target).entity.position.offset(0, 1.2, 0), true);
        await pause(400);
        for (const x of keySlots()) {
          if (left <= 0 || !stillOk()) break;
          const count = x.it.count;
          if (count <= left) {
            await bot.tossStack(x.it);
            left -= count;
            thrown += count;
          } else {
            // Chi nem mot phan: nhac ca chong len, tha tung cai ra ngoai, roi tra lai o cu
            await bot.clickWindow(x.slot, 0, 0);
            try {
              while (left > 0 && stillOk()) {
                await bot.clickWindow(-999, 1, 0);
                left -= 1;
                thrown += 1;
                await pause(60);
              }
            } finally {
              await bot.clickWindow(x.slot, 0, 0);
            }
          }
          await pause(200);
        }
      } catch (e) {
        return { ok: false, error: 'Ném lỗi sau ' + thrown + ' key: ' + e.message };
      } finally {
        s.throwing = false;
        queueScan('trade');
      }
      ui.log(username, 'Giao key: đã ném ' + thrown + ' key cho ' + target);
      return { ok: true, thrown: thrown };
    };

    s.finishTrade = () => {
      if (!s.trade) return { ok: false, error: 'Acc không ở chế độ giao key' };
      if (s.throwing) return { ok: false, error: 'Đang ném, hãy đợi' };
      s.trade = null;
      lastKeyGainAt = Date.now();
      setStage('WARP');
      s.warpTries = 0;
      s.warpPending = false;
      scheduleWarp();
      return { ok: true };
    };

    bot.on('messagestr', (msg, position) => {
      if (position !== 'game_info') addChat(msg, false); // bo dong action bar cho do rac
    });
    // ---- Tu ban do trong long spawner khi treo base ----
    const withTimeout = (p, ms) => Promise.race([Promise.resolve(p), pause(ms).then(() => { throw new Error('het thoi gian cho'); })]);
    function openByRightClick(block) {
      return new Promise((resolve) => {
        const done = (win) => { clearTimeout(timer); bot.removeListener('windowOpen', done); resolve(win || null); };
        const timer = setTimeout(done, 5000);
        bot.on('windowOpen', done);
        Promise.resolve(bot.activateBlock(block)).catch(() => done(null));
      });
    }
    // ---- Tu dong loot long + /sell ----
    const invSlots = () => { const a = []; for (let i = 9; i <= 44; i++) a.push(bot.inventory.slots[i]); return a; };
    const freeSlots = () => invSlots().filter((x) => !x).length;
    const canFit = (it) => {
      if (freeSlots() > 0) return true;
      const max = it.stackSize || 64;
      return invSlots().some((x) => x && x.name === it.name && x.count < max);
    };
    const countByName = () => {
      const m = {};
      invSlots().forEach((x) => { if (x) m[x.name] = (m[x.name] || 0) + x.count; });
      return m;
    };
    const waitWindow = (ms, trigger) => new Promise((resolve) => {
      const done = (w) => { clearTimeout(timer); bot.removeListener('windowOpen', done); resolve(w || null); };
      const timer = setTimeout(() => done(null), ms);
      bot.on('windowOpen', done);
      if (trigger) Promise.resolve().then(trigger).catch(() => {});
    });
    // chi lay vat pham that, bo nut/dieu huong (co ten tuy chinh, kinh, barrier)
    const lootable = (it) => it && !plainText(it.customName) && !/glass_pane|barrier/.test(String(it.name));

    // Lay het do trong kho loot. full = tui da day, con do chua lay duoc
    const takeAll = async (lw, stillOk) => {
      const names = {};
      let count = 0;
      let full = false;
      for (let i = 0; i < lw.inventoryStart; i++) {
        if (!stillOk()) break;
        const it = lw.slots[i];
        if (!lootable(it)) continue;
        if (!canFit(it)) { full = true; break; }
        const n = it.count;
        try { await withTimeout(bot.clickWindow(i, 0, 1), 4000); } catch (_) {}
        await pause(150);
        if (lw.slots[i] && lw.slots[i].name === it.name && lw.slots[i].count === n) { full = true; break; } // khong chuyen duoc
        names[it.name] = true;
        count += n;
      }
      return { names, count, full };
    };

    // /sell: bo cac vat pham vua loot vao menu, dong menu de ban
    const sellLoot = async (baseline, looted, stillOk) => {
      const cur = countByName();
      const budget = {};
      Object.keys(looted).forEach((n) => { const g = (cur[n] || 0) - (baseline[n] || 0); if (g > 0) budget[n] = g; });
      if (!Object.keys(budget).length) return { sold: 0 };
      const cmd = (cfg.sell && cfg.sell.command) || '/sell';
      const win = await waitWindow(5000, () => bot.chat(cmd));
      if (!win) return { sold: 0, problem: 'lệnh ' + cmd + ' không mở được menu bán' };
      let moved = 0;
      try {
        await pause(700);
        const start = Number.isInteger(win.inventoryStart) ? win.inventoryStart : 27;
        for (let i = start; i < win.slots.length; i++) {
          if (!stillOk()) break;
          const it = win.slots[i];
          if (!it || isAfkKeyItem(it) || !budget[it.name] || budget[it.name] < it.count) continue;
          const n = it.count;
          try { await withTimeout(bot.clickWindow(i, 0, 1), 4000); } catch (_) {}
          await pause(120);
          if (win.slots[i] && win.slots[i].name === it.name && win.slots[i].count === n) break; // menu ban day
          budget[it.name] -= n;
          moved += n;
        }
        await pause(600);
      } finally {
        if (bot.currentWindow) bot.closeWindow(bot.currentWindow);
      }
      await pause(800);
      return { sold: moved };
    };

    s.sellLoot = async () => {
      if (s.stage !== 'AFK' || s.trade) return { ok: false, error: 'Acc phải đang treo và không giao key' };
      if (s.selling) return { ok: false, error: 'Đang chạy rồi' };
      if (bot.currentWindow) return { ok: false, error: 'Bot đang mở một menu khác' };
      s.selling = true;
      const stillOk = () => s.alive && s.stage === 'AFK' && !s.trade;
      const lootSlot = cfg.sell && cfg.sell.lootSlot;
      let found = 0;
      let done = 0;
      let taken = 0;
      let sells = 0;
      let soldItems = 0;
      let problem = '';
      let abort = false;
      let baseline = countByName();
      let looted = {};
      const gainLeft = () => {
        const cur = countByName();
        return Object.keys(looted).some((k) => (cur[k] || 0) > (baseline[k] || 0));
      };
      const doSell = async () => {
        // menu /sell co so o co han: lap lai cho den khi het do vua loot
        for (let pass = 0; pass < 8; pass++) {
          const r = await sellLoot(baseline, looted, stillOk);
          sells += 1;
          soldItems += r.sold;
          if (r.problem) { problem = r.problem; abort = true; break; }
          if (!r.sold || !stillOk() || !gainLeft()) break;
        }
        baseline = countByName();
        looted = {};
      };
      try {
        const spots = bot.findBlocks({ matching: (b) => Boolean(b) && b.name === 'spawner', maxDistance: SELL_REACH, count: 16 });
        found = spots.length;
        if (!found) problem = 'không thấy lồng trong tầm ' + SELL_REACH + ' block';
        else {
          // cam o trong de chuot phai khong kich hoat vat pham dang cam
          const empty = [0, 1, 2, 3, 4, 5, 6, 7, 8].find((i) => !bot.inventory.slots[36 + i]);
          if (empty !== undefined) bot.setQuickBarSlot(empty);
          try { bot.clearControlStates(); } catch (_) {}
        }
        for (const pos of spots) {
          if (abort || !stillOk()) break;
          let rounds = 0;
          while (stillOk() && !abort && rounds++ < 40) {
            // bot.activateBlock tu quay dau nhin vao long truoc khi chuot phai
            const win = await openByRightClick(bot.blockAt(pos));
            if (!win) { problem = 'chuột phải nhưng không mở được menu'; break; }
            let res = null;
            try {
              await pause(700);
              const slot = findLootSlot(win, lootSlot);
              if (slot === -1) { problem = 'menu lồng không có nút rương loot (xem sell.lootSlot trong config)'; abort = true; break; }
              const lw = await waitWindow(3500, () => bot.clickWindow(slot, 0, 0));
              if (!lw || lw === win) { problem = 'bấm rương nhưng không mở được kho loot'; abort = true; break; }
              await pause(600);
              res = await takeAll(lw, stillOk);
            } finally {
              if (bot.currentWindow) bot.closeWindow(bot.currentWindow);
            }
            Object.assign(looted, res.names);
            taken += res.count;
            if (res.full) {
              await pause(400);
              const before = freeSlots();
              await doSell();
              if (!abort && freeSlots() <= before) { problem = 'túi đầy nhưng bán không được thêm'; abort = true; }
            } else if (res.count === 0) {
              break; // long het do
            }
            await pause(500);
          }
          done += 1;
        }
        // het mot luot: ban not so do con lai
        if (!abort && stillOk() && Object.keys(looted).length) await doSell();
      } catch (e) {
        problem = e.message;
      } finally {
        s.selling = false;
        s.lastSellAt = Date.now(); // delay tinh tu luc xong luot
      }
      s.sellInfo = new Date().toLocaleTimeString('vi-VN') + ': ' + done + '/' + found + ' lồng · lấy ' + taken + ' vật phẩm · /sell ' + sells + ' lần (' + soldItems + ' vật phẩm)' + (problem ? ' · ' + problem : '');
      ui.log(username, 'Tự bán: ' + s.sellInfo);
      if (problem) addChat('[Tự bán] ' + problem, false);
      return !problem || soldItems ? { ok: true, message: s.sellInfo } : { ok: false, error: s.sellInfo };
    };
    // Do tien dinh ky (khi dang treo) de tinh doanh thu
    let moneyRe = null;
    try { moneyRe = new RegExp((cfg.sell && cfg.sell.moneyRegex) || 'ti[ềe]n[^0-9]{0,6}([0-9][0-9.,]*)', 'i'); } catch (_) { moneyRe = /ti[ềe]n[^0-9]{0,6}([0-9][0-9.,]*)/i; }
    const moneyTimer = setInterval(() => {
      if (!s.alive || stopping || s.stage !== 'AFK') return;
      const v = readMoney(bot, moneyRe);
      if (v == null) { s.moneyMiss = (s.moneyMiss || 0) + 1; return; }
      s.moneyMiss = 0;
      moneyLog.push({ t: Date.now(), v: v });
      while (moneyLog.length > 1 && Date.now() - moneyLog[0].t > 3660000) moneyLog.shift();
    }, Math.max(2, Number(cfg.sell && cfg.sell.moneyPollSec) || 30) * 1000);
    s.timers.add(moneyTimer);
    s.sellButton = async () => {
      if (s.stage !== 'AFK' || s.trade) return { ok: false, error: 'Acc phải đang treo và không giao key' };
      if (s.selling) return { ok: false, error: 'Đang bán rồi' };
      if (bot.currentWindow) return { ok: false, error: 'Bot đang mở một menu khác' };
      s.selling = true;
      s.lastSellAt = Date.now();
      const stillOk = () => s.alive && s.stage === 'AFK' && !s.trade;
      let found = 0;
      let sold = 0;
      let problem = '';
      try {
        const spots = bot.findBlocks({ matching: (b) => Boolean(b) && b.name === 'spawner', maxDistance: SELL_REACH, count: 16 });
        found = spots.length;
        if (!found) problem = 'không thấy lồng trong tầm ' + SELL_REACH + ' block';
        else {
          // cam o trong de chuot phai khong kich hoat vat pham dang cam
          const empty = [0, 1, 2, 3, 4, 5, 6, 7, 8].find((i) => !bot.inventory.slots[36 + i]);
          if (empty !== undefined) bot.setQuickBarSlot(empty);
          try { bot.clearControlStates(); } catch (_) {}
        }
        for (const pos of spots) {
          if (!stillOk()) break;
          const win = await openByRightClick(bot.blockAt(pos));
          if (!win) { problem = 'chuột phải nhưng không mở được menu'; continue; }
          try {
            await pause(700);
            const slot = findSellSlot(win);
            if (slot === -1) {
              problem = 'menu không có nút Bán tất cả (' + win.slots.slice(0, win.inventoryStart).filter(Boolean).map((i) => i.name).join(', ') + ')';
            } else if (stillOk()) {
              await withTimeout(bot.clickWindow(slot, 0, 0), 5000);
              sold += 1;
              await pause(700);
            }
          } finally {
            if (bot.currentWindow) bot.closeWindow(bot.currentWindow);
          }
          await pause(500);
        }
      } catch (e) {
        problem = e.message;
      } finally {
        s.selling = false;
      }
      s.sellInfo = new Date().toLocaleTimeString('vi-VN') + ': nhấn bán ở ' + sold + '/' + found + ' lồng' + (problem ? ' · ' + problem : '');
      ui.log(username, 'Tự bán: ' + s.sellInfo);
      if (problem) addChat('[Tự bán] ' + problem, false);
      return sold ? { ok: true, message: s.sellInfo } : { ok: false, error: s.sellInfo };
    };
    // Cach ban: 'button' = bam nut BAN TAT CA (logic cu, mac dinh), 'loot' = loot ruong giua + /sell
    s.sellNow = () => {
      const base = baseMode();
      const mode = (base && base.sellMode) || (cfg.sell && cfg.sell.mode) || 'button';
      return mode === 'loot' ? s.sellLoot() : s.sellButton();
    };
    const sellTimer = setInterval(() => {
      const base = baseMode();
      if (!base || !base.sell || !s.alive || stopping || s.stage !== 'AFK' || s.trade || s.selling || bot.currentWindow) return;
      const now = Date.now();
      if (now - s.afkSince < 10000) return; // doi chunk tai xong sau khi ve base
      if (now - s.lastSellAt < Math.max(SELL_MIN_SEC, Number(base.sellSec) || (cfg.sell && cfg.sell.cycleSec) || 300) * 1000) return;
      s.sellNow().catch((e) => ui.warn(username, 'Tự bán lỗi: ' + e.message));
    }, 1000);
    s.timers.add(sellTimer);

    s.applyMode = () => {
      try { if (typeof bot.setSettings === 'function') bot.setSettings({ viewDistance: viewChunks() }); } catch (_) {}
      if (s.stage !== 'AFK' || s.trade) return; // dang o buoc khac: lan warp toi se dung che do moi
      lastKeyGainAt = Date.now();
      setStage('WARP');
      s.warpTries = 0;
      s.warpPending = false;
      scheduleWarp();
    };
    bot.on('spawn', worldChanged);
    bot.on('respawn', worldChanged);
    bot.on('forcedMove', () => { if (s.stage === 'WARP') confirmWarp(); });
    bot.on('windowClose', () => { if (s.stage === 'CLICK') confirmClick(); });
    bot.on('playerCollect', () => queueScan('collect'));
    // bot.inventory chi co sau khi plugin duoc nap, nen gan listener luc login
    bot.once('login', () => {
      if (bot.inventory) bot.inventory.on('updateSlot', () => queueScan('slot'));
    });

    bot.on('messagestr', (msg, position) => {
      if (!msg) return;
      const clean = msg.replace(/§./g, '').replace(/\s+/g, ' ').trim();
      if (!clean) return;
      if ((s.stage === 'AUTH' || s.stage === 'AUTH_WAIT') && cfg.re.wrongPassword && cfg.re.wrongPassword.test(clean)) {
        return stop('wrong password');
      }
      const zoneMatch = /(?:khu|zone|cụm|server|warp|sảnh|lobby|smp|afk)[^a-zA-Z0-9À-ỹ]*([a-zA-Z0-9_\- ]{2,24})/i.exec(clean);
      if (position !== 'chat' && zoneMatch && /đang ở|bạn đã vào|chào mừng|khu vực|cụm/i.test(clean)) {
        setZone(zoneMatch[1].trim());
      }
      if (/đã dịch chuyển|đang dịch chuyển|warped|teleported|vào warp/i.test(clean)) {
        ui.log(username, 'Vào warp: ' + clean.slice(0, 80));
      }
      const n = extractKeyAmount(cfg.re.key, clean);
      if (n > 0) {
        state.keys += n;
        markKeyProgress(state.keys, 'chat');
        saveState(statePath, state);
      }
    });

    bot.on('kicked', (r) => {
      const txt = typeof r === 'string' ? r : JSON.stringify(r);
      s.kickText = txt;
      ui.err(username, 'kicked: ' + txt);
      if (cfg.re.ban && cfg.re.ban.test(txt)) stop('banned');
    });
    bot.on('error', (e) => onNetError(e));

    function onSessionEnd(reason) {
      if (s.ended) return;
      s.ended = true;
      if (s.discarded || current !== s) return;
      const why = s.closeReason || String(reason || '');
      state.lastOutAt = Date.now();
      state.lastDisconnectReason = s.kickText ? ('kicked: ' + s.kickText).slice(0, 200) : why;
      saveState(statePath, state);
      s.teardown();
      waitStage = stopping ? 'STOPPED' : 'DISCONNECTED';
      ui.warn(username, 'end: ' + why);
      const afkFor = s.reachedAfk ? fmtDur(Date.now() - s.afkSince) : 'chua vao AFK';
      const record = (next) => writeDisconnectLog([
        username, 'stage ' + s.stage, 'AFK ' + afkFor, 'ly do: ' + why,
        'kick: ' + (s.kickText || '-'), 'loi: ' + (s.errorText || '-'), next,
      ]);
      if (stopping) {
        record('dung: ' + stopReason);
        return;
      }
      const gap = Number.isInteger(cfg.multi.staggerMs) && cfg.multi.staggerMs >= 0 ? cfg.multi.staggerMs : 5000;
      if (why === 'relog_no_key_45m') {
        failures = 0;
        record('vao lai (45 phut khong co key)');
        ui.log(username, 'Đang vào lại sau 45 phút không + key...');
        scheduleStart(reserveJoinDelay(2000, gap));
        return;
      }
      const stable = s.reachedAfk && Date.now() - s.afkSince >= cfg.reconnect.stableMs;
      if (stable) {
        failures = 0;
      } else {
        failures += 1;
      }
      const maxFailures = cfg.reconnect.maxFailures;
      if (maxFailures > 0 && failures >= maxFailures) {
        record('dung han sau ' + maxFailures + ' lan that bai');
        sendDiscordNotify('[' + username + '] Dừng hẳn sau ' + maxFailures + ' lần reconnect thất bại (' + why + ')', cfg, ui);
        stop('reconnect failed ' + maxFailures + ' times -> quit');
        return;
      }
      let delay = backoffMs(stable ? 0 : failures - 1, cfg.reconnect.baseMs, cfg.reconnect.maxMs);
      if (THROTTLE_KICK_RE.test(s.kickText)) delay = Math.max(delay, cfg.reconnect.throttleMs);
      delay = reserveJoinDelay(delay, gap);
      record('reconnect lan ' + failures + ' sau ' + Math.round(delay / 1000) + 's');
      ui.warn(username, 'Reconnect lần ' + failures + '/' + (maxFailures > 0 ? maxFailures : '∞') + ' sau ' + Math.round(delay / 1000) + 's');
      scheduleStart(delay);
    }

    bot.once('end', onSessionEnd);
  }

  return {
    username: username,
    start() {
      startReal();
    },
    restart() {
      startReal();
    },
    relog() {
      relogNow();
    },
    startWithDelay(delayMs) {
      stopping = false;
      if (current && current.alive && !current.ended) return; // dang chay thi khong dang nhap lan 2
      failures = 0;
      clearPending();
      if (delayMs <= 0) {
        startSession();
      } else {
        discardCurrent('restart');
        waitStage = 'WAIT_STAGGER';
        ui.log(username, 'chờ ' + Math.round(delayMs / 1000) + 's');
        scheduleStart(delayMs);
      }
    },
    trade(action, data) {
      const s = current;
      if (!s || !s.alive || s.ended || !s.teleport) return { ok: false, error: 'Acc chưa online' };
      if (action === 'trade_tp') return s.teleport(data.player, data.mode);
      if (action === 'trade_throw') return s.throwKeys(data.amount);
      return s.finishTrade();
    },
    sellNow() {
      if (!current || !current.alive || current.ended || !current.sellNow) return { ok: false, error: 'Acc chưa online' };
      return current.sellNow();
    },
    getSellInfo() {
      return current ? current.sellInfo || '' : '';
    },
    applyMode() {
      if (current && current.alive && !current.ended && current.applyMode) current.applyMode();
    },
    getChat() {
      return chatLog;
    },
    getPlayers() {
      return current && current.alive && !current.ended && current.listPlayers ? current.listPlayers() : null;
    },
    getBot() {
      return current && current.alive && !current.ended ? current.bot : null;
    },
    sendChat(txt) {
      if (current && current.bot && current.alive) {
        current.bot.chat(txt);
        addChat(txt, true);
        ui.log(username, 'sent: ' + (chatLog.length ? chatLog[chatLog.length - 1].m : ''));
      } else {
        ui.warn(username, 'offline');
      }
    },
    stop: stop,
    getStats() {
      const b = current && current.bot ? current.bot : null;
      const p = b && b.entity ? b.entity.position : null;
      const pingVal = b && b.player && typeof b.player.ping === 'number' ? b.player.ping : 0;
      const liveKeys = current && typeof current.afkKeyCount === 'number' ? current.afkKeyCount : (state.afkKeys || state.keys || 0);
      return {
        username: username,
        version: cfg.server.version || '1.21.11',
        zone: current && current.zone ? current.zone : 'Lobby',
        stage: current && current.alive ? current.stage : waitStage,
        afkSince: current && current.reachedAfk ? current.afkSince : 0,
        connectedSince: current && current.alive ? current.connectedAt : 0,
        lastJoinAt: state.lastJoinAt || (current && current.alive ? current.connectedAt : null),
        lastOutAt: state.lastOutAt || null,
        lastDisconnectReason: state.lastDisconnectReason || '',
        keysPerHour: calcKeysPerHour(state),
        pos: p ? { x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z) } : null,
        health: b && typeof b.health === 'number' ? b.health : 20,
        food: b && typeof b.food === 'number' ? b.food : 20,
        ping: pingVal,
        keys: Math.max(state.keys || 0, liveKeys),
        afkKeys: liveKeys,
        afkKeyLabel: (current && current.afkKeyLabel) ? current.afkKeyLabel : (state.afkKeyLabel || 'Chìa Rương AFK'),
        failures: failures,
        trade: current && current.alive && current.tradeInfo ? current.tradeInfo() : null,
        money: moneyLog.length ? moneyLog[moneyLog.length - 1].v : null,
        revenueHour: (() => {
          if (moneyLog.length < 2) return null;
          const f = moneyLog[0];
          const l = moneyLog[moneyLog.length - 1];
          const span = (l.t - f.t) / 1000;
          return span < 60 ? null : Math.round(((l.v - f.v) / span) * 3600);
        })(),
        revenueMin: moneyLog.length > 1 ? Math.round((moneyLog[moneyLog.length - 1].t - moneyLog[0].t) / 60000) : 0,
        moneyNote: !moneyLog.length && current && current.alive && (current.moneyMiss || 0) >= 3 ? 'Không đọc được dòng Tiền trên bảng điểm' : '',
      };
    },
  };
}

function buildWebAccountsList(workers, rawCfg, cfg) {
  const seen = new Set();
  const list = [];
  for (const w of workers) {
    if (!w || !w.username) continue;
    seen.add(String(w.username).toLowerCase());
    list.push(w.getStats());
  }
  const saved = rawCfg && Array.isArray(rawCfg.accounts) ? rawCfg.accounts : [];
  for (const acc of saved) {
    if (!acc || !acc.username) continue;
    const key = String(acc.username).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let st = { keys: 0, afkKeys: 0, afkKeyLabel: 'Chìa Rương AFK', lastJoinAt: null, lastOutAt: null, keyHistory: [] };
    try { st = loadState(getStatePath(acc.username)); } catch (_) {}
    list.push({
      username: acc.username,
      version: (cfg && cfg.server && cfg.server.version) ? cfg.server.version : '1.21.11',
      zone: 'Lobby',
      stage: 'STOPPED',
      afkSince: 0,
      connectedSince: 0,
      lastJoinAt: st.lastJoinAt || null,
      lastOutAt: st.lastOutAt || null,
      lastDisconnectReason: st.lastDisconnectReason || '',
      keysPerHour: calcKeysPerHour(st),
      pos: null,
      health: 20,
      food: 20,
      ping: 0,
      keys: st.keys || 0,
      afkKeys: st.afkKeys || 0,
      afkKeyLabel: st.afkKeyLabel || 'Chìa Rương AFK',
      failures: 0,
      inventory: { slots: [], hotbar: [], nonEmptyCount: 0, updatedAt: null },
    });
  }
  return list;
}

function runAccountsBatch(list, workers, cfg, rawCfg, ui, staggerMs) {
  const arr = Array.isArray(list) ? list : [];
  const step = Number.isInteger(staggerMs) && staggerMs >= 0 ? staggerMs : 5000;
  arr.forEach((acc, idx) => {
    if (!acc || !acc.username) return;
    const uname = String(acc.username).trim();
    if (!uname) return;
    let w = workers.find((item) => item && String(item.username).toLowerCase() === uname.toLowerCase());
    if (!w) {
      w = createWorker(acc, cfg, rawCfg, ui);
      workers.push(w);
    }
    w.startWithDelay(idx * step);
  });
}

// Xac thuc key ban quyen: co key hop le thi di tiep, khong thi mo trang nhap key tren web (hoac hoi o terminal)
async function currentLicense() {
  let r = license.check();
  if (r.ok && await license.isRevoked(r.info.id)) r = { ok: false, reason: 'Key đã bị thu hồi' };
  return r;
}

async function acquireLicense(cfg, headless) {
  const ai = process.argv.indexOf('--key');
  if (ai > 0 && process.argv[ai + 1]) { try { license.saveKey(process.argv[ai + 1]); } catch (_) {} }
  const r = await currentLicense();
  if (r.ok) return r.info;
  console.log('\n[KEY] ' + r.reason);
  console.log('[KEY] Mã máy của bạn: ' + license.machineId());
  if (headless) {
    console.log('[KEY] Mở http://localhost:' + cfg.web.port + ' để nhập key. Chưa acc nào được đăng nhập.\n');
    return license.gate(cfg.web.port, createAuth(cfg.web), r.reason);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((res) => rl.question(q, res));
  try {
    for (let i = 0; i < 5; i++) {
      const key = await ask('Nhập key: ');
      const v = license.verifyKey(key);
      if (v.ok && !(await license.isRevoked(v.info.id))) { license.saveKey(key); return v.info; }
      console.log('Key không dùng được: ' + (v.ok ? 'đã bị thu hồi' : v.reason));
    }
  } finally { rl.close(); }
  console.log('Sai quá nhiều lần.');
  process.exit(0);
}

async function main() {
__pixelBanner.showRunBanner('LIEMVN MULTI-AFK', 'DANG CHAY');
  const rawCfg = loadRawConfig();
  const newPassword = ensureWebPassword(rawCfg, process.env);
  // Mac dinh dieu khien hoan toan tren web. MENU=1 (hoac tat web) de dung menu terminal nhu cu
  const headless = process.env.MENU !== '1' && rawCfg.web.enabled !== false;
  const selected = headless ? accountsWithoutMenu(rawCfg, process.env) : await selectAccountsCLI(rawCfg);
  const enabled = new Set(selected.map((a) => a.username));
  const saveEnabled = () => {
    try { fs.writeFileSync(LAST_ACCOUNTS, JSON.stringify(Array.from(enabled))); } catch (_) {}
  };
  saveEnabled();
  const cfg = buildConfig(rawCfg, process.env);
  if (cfg.web.enabled !== false && await portIsBusy(cfg.web.port)) {
    console.log('\nCổng ' + cfg.web.port + ' đang bị chiếm: có thể còn một bot khác đang chạy.');
    console.log('Hãy tắt bot cũ rồi chạy lại. Chưa acc nào được đăng nhập.\n');
    process.exit(0);
  }
  const licInfo = await acquireLicense(cfg, headless);
  const maxAcc = licInfo.max > 0 ? licInfo.max : Infinity;
  if (selected.length > maxAcc) selected.splice(maxAcc);
  const staggerMs = Number.isInteger(cfg.multi.staggerMs) && cfg.multi.staggerMs >= 0 ? cfg.multi.staggerMs : 5000;
  const workers = [];
  globalThis.__BOT_WORKERS = workers;
  const ui = createMultiUI(workers, (cmd, targetIdx) => {
    if (cmd === '__QUIT__') {
      workers.forEach((w) => w.stop('quit'));
      setTimeout(() => process.exit(0), 500);
      return;
    }
    if (cmd === '/stats') {
      const rows = workers.map((w) => {
        const st = w.getStats ? w.getStats() : {};
        const k = st.afkKeys != null ? st.afkKeys : (st.keys || 0);
        const kph = st.keysPerHour != null ? st.keysPerHour : 0;
        return (st.username || w.username) + ' | ' + (st.zone || st.stage || '-') + ' | Key: ' + k + ' (' + kph + '/h)';
      });
      ui.log('STATS', rows.length ? rows.join(' ; ') : 'Chưa có worker');
      return;
    }
    if (cmd.startsWith('/relog')) {
      const arg = cmd.replace(/^\/relog\s*/i, '').trim().toLowerCase();
      workers.forEach((w, idx) => {
        const match = (!arg && idx === targetIdx) || arg === 'all' || (arg && String(w.username || '').toLowerCase() === arg);
        if (match && w && typeof w.relog === 'function') w.relog();
      });
      ui.log('RELOG', 'Đã gửi lệnh relog: ' + (arg || (workers[targetIdx] && workers[targetIdx].username) || 'all'));
      return;
    }
    if (targetIdx === -1) workers.forEach((w) => w.sendChat(cmd));
    else if (workers[targetIdx]) workers[targetIdx].sendChat(cmd);
  }, headless);

  const findWorker = (name) => workers.find((x) => x.username.toLowerCase() === String(name).toLowerCase());
  const findAccount = (name) => (rawCfg.accounts || []).find((x) => x.username.toLowerCase() === String(name).toLowerCase());
  const isRunning = (w) => w.getStats().stage !== 'STOPPED';
  const dropWorker = (name, why) => {
    const idx = workers.findIndex((x) => x.username.toLowerCase() === String(name).toLowerCase());
    if (idx !== -1) {
      workers[idx].stop(why);
      workers.splice(idx, 1);
    }
  };
  const startOne = (acc) => {
    let w = findWorker(acc.username);
    if (!w && workers.length >= maxAcc) return false;
    if (!w) {
      w = createWorker(acc, cfg, rawCfg, ui);
      workers.push(w);
    }
    if (!isRunning(w)) w.startWithDelay(reserveJoinDelay(0, staggerMs));
    enabled.add(acc.username);
  };

  function runControl(cmd) {
    const action = cmd && cmd.action;
    if (action === 'start_all') {
      const allowed = (rawCfg.accounts || []).slice(0, maxAcc);
      runAccountsBatch(allowed, workers, cfg, rawCfg, ui, staggerMs);
      allowed.forEach((a) => enabled.add(a.username));
      return { ok: true };
    }
    if (action === 'stop_all') {
      workers.forEach((w) => w.stop('web stop_all'));
      enabled.clear();
      return { ok: true };
    }
    if (action === 'relog_all') {
      workers.filter(isRunning).forEach((w, i) => setTimeout(() => w.relog(), i * staggerMs));
      return { ok: true };
    }
    if (action === 'chat_all') {
      const text = String(cmd.text || '').trim().slice(0, 256);
      if (!text) return { ok: false, error: 'Nội dung rỗng' };
      workers.filter((w) => w.getBot()).forEach((w) => w.sendChat(text));
      return { ok: true };
    }
    const name = String((cmd && cmd.username) || '').trim();
    if (action === 'add') {
      const password = String(cmd.password || '').trim();
      if (!/^[A-Za-z0-9_.-]{1,32}$/.test(name) || !password) return { ok: false, error: 'Tên hoặc mật khẩu không hợp lệ' };
      const entry = { username: name, password: password, register: cmd.register === true };
      const p = cmd.proxy;
      if (p && p.host) {
        const port = Number(p.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, error: 'Port proxy không hợp lệ' };
        entry.proxy = { type: ['socks4', 'socks5', 'http'].includes(p.type) ? p.type : 'socks5', host: String(p.host).trim(), port: port };
        if (p.username) entry.proxy.username = String(p.username);
        if (p.password) entry.proxy.password = String(p.password);
      }
      const old = findAccount(name);
      if (!old && (rawCfg.accounts || []).length >= maxAcc) return { ok: false, error: 'Key của bạn chỉ cho tối đa ' + maxAcc + ' acc' };
      if (old) {
        if (old.base) entry.base = old.base;
        dropWorker(name, 'cap nhat acc');
        enabled.delete(old.username);
        rawCfg.accounts[rawCfg.accounts.indexOf(old)] = entry;
      } else {
        rawCfg.accounts.push(entry);
      }
      saveRawConfig(rawCfg);
      startOne(entry);
      return { ok: true };
    }
    const acc = findAccount(name);
    if (!acc) return { ok: false, error: 'Không tìm thấy acc' };
    const w = findWorker(name);
    if (action === 'trade_tp' || action === 'trade_throw' || action === 'trade_end') {
      if (!w) return { ok: false, error: 'Acc chưa chạy' };
      const data = {};
      if (action === 'trade_tp') {
        data.player = String(cmd.player || '').trim();
        data.mode = cmd.mode;
        // khong cho khoang trang de ten khong chen them lenh
        if (!/^[A-Za-z0-9_.*]{1,32}$/.test(data.player)) return { ok: false, error: 'Tên người nhận không hợp lệ' };
      }
      if (action === 'trade_throw') {
        data.amount = cmd.amount === 'all' ? 'all' : Number(cmd.amount);
        if (data.amount !== 'all' && !(Number.isInteger(data.amount) && data.amount > 0)) return { ok: false, error: 'Số key không hợp lệ' };
      }
      return w.trade(action, data);
    }
    if (action === 'base') {
      const command = String(cmd.command || '').trim();
      if (cmd.on && !/^\/[^\r\n]{1,100}$/.test(command)) return { ok: false, error: 'Lệnh về base phải bắt đầu bằng /' };
      acc.base = Object.assign({}, acc.base, {
        on: Boolean(cmd.on),
        command: command || (acc.base && acc.base.command) || '/home base',
        move: Boolean(cmd.move),
      });
      saveRawConfig(rawCfg);
      if (w) w.applyMode();
      return { ok: true };
    }
    if (action === 'sell') {
      const sec = Number(cmd.seconds);
      if (!Number.isInteger(sec) || sec < SELL_MIN_SEC || sec > 86400) return { ok: false, error: 'Delay bán từ ' + SELL_MIN_SEC + ' đến 86400 giây' };
      // chi doi cai dat ban, khong warp lai
      const mode = cmd.mode === 'loot' ? 'loot' : 'button';
      acc.base = Object.assign({ on: false, command: '/home base', move: false }, acc.base, { sell: Boolean(cmd.sell), sellSec: sec, sellMode: mode });
      saveRawConfig(rawCfg);
      return { ok: true };
    }
    if (action === 'sell_now') {
      return w ? w.sellNow() : { ok: false, error: 'Acc chưa chạy' };
    }
    if (action === 'start') {
      if (startOne(acc) === false) return { ok: false, error: 'Key của bạn chỉ cho tối đa ' + maxAcc + ' acc' };
    } else if (action === 'stop') {
      if (w) w.stop('web stop');
      enabled.delete(acc.username);
    } else if (action === 'relog') {
      if (!w || !isRunning(w)) return { ok: false, error: 'Acc chưa chạy' };
      w.relog();
    } else if (action === 'toggle_register') {
      acc.register = !acc.register;
      saveRawConfig(rawCfg);
    } else if (action === 'remove') {
      dropWorker(name, 'removed');
      enabled.delete(acc.username);
      rawCfg.accounts.splice(rawCfg.accounts.indexOf(acc), 1);
      // xoa ca ban sao o muc "account" de lan sau khong tu them lai
      if (rawCfg.account && String(rawCfg.account.username).toLowerCase() === name.toLowerCase()) {
        rawCfg.account.username = '';
        rawCfg.account.password = '';
        delete rawCfg.account.proxy;
      }
      saveRawConfig(rawCfg);
    } else {
      return { ok: false, error: 'Lệnh không hợp lệ' };
    }
    return { ok: true };
  }

  const BULK_ACTIONS = new Set(['start', 'stop', 'relog', 'base', 'sell', 'sell_now', 'trade_tp', 'trade_throw', 'trade_end', 'chat']);
  const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Mot lenh cho nhieu acc, lan luot co khoang nghi de khong bi server coi la spam
  async function runBulk(cmd) {
    const names = Array.from(new Set((Array.isArray(cmd.usernames) ? cmd.usernames : []).map((x) => String(x).trim()).filter(Boolean))).slice(0, 200);
    if (!names.length) return { ok: false, error: 'Chưa chọn acc nào' };
    if (!BULK_ACTIONS.has(cmd.action)) return { ok: false, error: 'Lệnh này không dùng cho nhiều acc' };
    const gap = cmd.action === 'trade_tp' ? 2000 : cmd.action === 'chat' ? 1200 : 150;
    let okN = 0;
    const errs = [];
    try {
      for (let i = 0; i < names.length; i++) {
        const n = names[i];
        let r;
        try {
          if (cmd.action === 'chat') {
            const text = String(cmd.text || '').trim().slice(0, 256);
            const w = findWorker(n);
            if (!text) r = { ok: false, error: 'nội dung rỗng' };
            else if (!w || !w.getBot()) r = { ok: false, error: 'chưa online' };
            else { w.sendChat(text); r = { ok: true }; }
          } else {
            const p = runControl(Object.assign({}, cmd, { username: n, usernames: undefined }));
            // bán cả lượt mất nhiều phút: coi là đã bắt đầu nếu sau 1,5s chưa có lỗi
            r = cmd.action === 'sell_now' ? await Promise.race([Promise.resolve(p), sleepMs(1500).then(() => ({ ok: true }))]) : await p;
          }
        } catch (e) { r = { ok: false, error: e.message }; }
        if (r && r.ok) okN += 1; else errs.push(n + ': ' + ((r && r.error) || 'lỗi'));
        if (i < names.length - 1) await sleepMs(gap);
      }
    } finally { saveEnabled(); }
    return { ok: okN > 0, message: 'Thành công ' + okN + '/' + names.length, error: errs.length ? 'Thành công ' + okN + '/' + names.length + ' · ' + errs.slice(0, 4).join(' | ') : undefined };
  }

  const webHandlers = {
    cfg: cfg,
    getLicense: () => ({ tier: licInfo.tier, name: licInfo.name, exp: licInfo.exp, max: licInfo.max }),
    getAllAccounts() {
      return buildWebAccountsList(workers, rawCfg, cfg).map((st) => {
        const acc = findAccount(st.username);
        return Object.assign({}, st, { register: Boolean(acc && acc.register), base: (acc && acc.base) || null, sellInfo: findWorker(st.username) ? findWorker(st.username).getSellInfo() : '' });
      });
    },
    getLogs: () => ui.getLogs(),
    onControl(cmd) {
      if (cmd && Array.isArray(cmd.usernames)) return runBulk(cmd);
      const result = runControl(cmd);
      saveEnabled();
      return result;
    },
  };

  const discordSummaryTimer = setInterval(() => {
    if (!Array.isArray(workers) || !workers.length) return;
    const lines = workers.map((w) => {
      const st = w.getStats ? w.getStats() : {};
      const k = st.afkKeys != null ? st.afkKeys : (st.keys || 0);
      return '- ' + (st.username || w.username) + ': ' + k + ' key (' + (st.zone || st.stage || 'OFF') + ')';
    });
    sendDiscordNotify('Tổng kết AFK (' + new Date().toLocaleTimeString('vi-VN') + '):\n' + lines.join('\n'), cfg, ui);
  }, DISCORD_SUMMARY_INTERVAL_MS);
  if (discordSummaryTimer.unref) discordSummaryTimer.unref();

  const webServer = cfg.web && cfg.web.enabled !== false ? startInventoryWebServer(cfg.web.port, workers, ui, webHandlers) : null;
  const overviewServer = cfg.web && cfg.web.enabled !== false ? startMobileOverviewEndpoint(cfg.web.port, workers, ui, createAuth(cfg.web)) : null;

  runAccountsBatch(selected, workers, cfg, rawCfg, ui, staggerMs);
  if (headless) {
    console.log('\nĐiều khiển trên web: http://localhost:' + cfg.web.port);
    console.log('Đăng nhập: ' + (cfg.web.username || 'admin') + ' / ' + cfg.web.password);
    console.log('Terminal chỉ hiện cảnh báo và lỗi. Nhấn Ctrl+C để tắt bot.\n');
  } else if (newPassword) {
    ui.log('WEB', 'Đã tạo mật khẩu web, xem trong config.json (web.password)');
  }

  const exitAll = () => {
    workers.forEach((w) => w.stop('exit'));
    if (webServer) { try { webServer.close(); } catch (_) {} }
    if (overviewServer) { try { overviewServer.close(); } catch (_) {} }
    setTimeout(() => process.exit(0), 500);
  };
  process.on('SIGINT', exitAll);
  process.on('SIGTERM', exitAll);
  watchLag(ui);
  // Kiem tra lai key: het han (moi phut, offline) va bi thu hoi (moi 30 phut)
  let licTick = 0;
  const licTimer = setInterval(async () => {
    licTick++;
    const r = licTick % 30 === 0 ? await currentLicense() : license.check();
    if (r.ok) return;
    console.log('\n[KEY] ' + r.reason + '. Bot dừng. Chạy lại để nhập key mới.');
    workers.forEach((w) => w.stop('license'));
    setTimeout(() => process.exit(0), 1500);
  }, 60000);
  if (licTimer.unref) licTimer.unref();
  ui.render();
}

const guardSeen = new Map();
process.on('uncaughtException', (err) => {
  const text = String(err && err.message ? err.message : err);
  if (Date.now() - (guardSeen.get(text) || 0) < 30000) return;
  if (guardSeen.size > 100) guardSeen.clear();
  guardSeen.set(text, Date.now());
  console.error('[NET_GUARD]', text);
});

// Cong web dang bi chiem = rat co the con 1 bot cu dang chay -> khong dang nhap trung acc
function portIsBusy(port) {
  return new Promise((resolve) => {
    const probe = require('net').createServer();
    probe.once('error', (e) => resolve(e.code === 'EADDRINUSE'));
    probe.listen(port, '0.0.0.0', () => probe.close(() => resolve(false)));
  });
}

// Do do tre cua bot: tre cao nghia la CPU qua tai, de gay rot mang va web cham
function watchLag(ui) {
  let last = Date.now();
  let warnedAt = 0;
  const timer = setInterval(() => {
    const now = Date.now();
    const lag = now - last - 1000;
    last = now;
    if (lag > 2000 && now - warnedAt > 60000) {
      warnedAt = now;
      const heap = Math.round(process.memoryUsage().heapUsed / 1048576);
      ui.warn('SYS', 'Bot bị treo ' + (lag / 1000).toFixed(1) + 's (heap ' + heap + ' MB)');
      writeDisconnectLog(['SYS', 'bot bi tre ' + lag + 'ms', 'heap ' + heap + 'MB']);
    }
  }, 1000);
  timer.unref();
}
process.on('unhandledRejection', (err) => {
  console.error('[PROMISE_GUARD]', err && err.message ? err.message : err);
});

if (require.main === module) main();


// Tu dong ghi so RAM tieu thu ra ram-status.json (khong can sua web-viewer.js)
try {
  const { getRamStats } = require('./ram-stats');
  const __ramJsonPath = require('path').join(__dirname, 'ram-status.json');
  const __ramTmpPath = __ramJsonPath + '.tmp';
  const __writeRamStatus = () => {
    try {
      const count = Array.isArray(globalThis.__BOT_WORKERS) ? globalThis.__BOT_WORKERS.length : null;
      require('fs').writeFileSync(__ramTmpPath, JSON.stringify(getRamStats(count)), 'utf8');
      require('fs').renameSync(__ramTmpPath, __ramJsonPath);
    } catch (_) {}
  };
  __writeRamStatus();
  const __ramTimer = setInterval(__writeRamStatus, 2000);
  if (typeof __ramTimer.unref === 'function') __ramTimer.unref();
} catch (_) {}