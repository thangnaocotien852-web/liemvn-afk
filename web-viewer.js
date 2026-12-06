'use strict';
const http = require('http');
const os = require('os');
const crypto = require('crypto');

// Dang nhap HTTP Basic; sai 10 lan thi khoa dia chi do 60 giay
function createAuth(web) {
  var password = web && web.password ? String(web.password) : "";
  if (!password) return function() { return true; };
  var digest = function(v) { return crypto.createHash("sha256").update(v).digest(); };
  var expected = digest(String(web.username || "admin") + ":" + password);
  var failed = new Map();
  return function(req, res) {
    var ip = req.socket.remoteAddress || "?";
    var now = Date.now();
    var rec = failed.get(ip);
    if (rec && rec.until > now) {
      res.writeHead(429, { "content-type": "text/plain; charset=utf-8", "retry-after": "60" });
      res.end("Sai mat khau qua nhieu lan, thu lai sau 1 phut");
      return false;
    }
    var m = /^Basic\s+(.+)$/i.exec(req.headers.authorization || "");
    if (m) {
      if (crypto.timingSafeEqual(digest(Buffer.from(m[1], "base64").toString("utf8")), expected)) {
        failed.delete(ip);
        return true;
      }
      var n = (rec ? rec.n : 0) + 1;
      if (failed.size > 1000) failed.clear();
      failed.set(ip, n >= 10 ? { n: 0, until: now + 60000 } : { n: n, until: 0 });
    }
    res.writeHead(401, { "www-authenticate": 'Basic realm="AFK", charset="UTF-8"', "content-type": "text/plain; charset=utf-8" });
    res.end("Can dang nhap");
    return false;
  };
}

const HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>AFK Info</title>
<style>
  :root { --bg:#0b1020; --card:#141b2f; --card2:#1b2440; --line:#273252; --text:#eef2ff; --mut:#8d9abc;
          --key:#fbbf24; --acc:#60a5fa; --ok:#34d399; --warn:#fbbf24; --err:#f87171; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; font-size:13px; }
  .wrap { max-width:980px; margin:0 auto; padding:16px; }
  header { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px; }
  h1 { margin:0; font-size:18px; }
  .live { font-size:11px; color:var(--mut); white-space:nowrap; }
  .stats { display:grid; grid-template-columns:repeat(5,1fr); gap:10px; margin-bottom:12px; }
  .stat { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px; min-width:0; }
  .stat-lbl { color:var(--mut); font-size:11px; margin-bottom:4px; }
  .stat-val { font-size:22px; font-weight:750; font-variant-numeric:tabular-nums; }
  .stat-sub { color:var(--mut); font-size:11px; margin-top:4px; }
  .c-key { color:var(--key); } .c-acc { color:var(--acc); }
  .bar { height:6px; background:var(--card2); border-radius:99px; overflow:hidden; margin-top:8px; }
  .bar i { display:block; height:100%; width:0; background:var(--ok); border-radius:99px; transition:width .4s; }
  .ram { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:12px; }
  .ram-head { display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; color:var(--mut); font-size:11px; margin-bottom:6px; }
  #ramChart { display:block; width:100%; height:56px; }
  .alert-box { display:none; background:#3b0d16; border:1px solid var(--err); color:#fecaca; border-radius:10px; padding:10px 12px; margin-bottom:12px; font-weight:600; }
  .table-card { background:var(--card); border:1px solid var(--line); border-radius:12px; overflow:hidden; }
  table { width:100%; border-collapse:collapse; }
  th, td { padding:11px 10px; border-bottom:1px solid var(--line); text-align:left; }
  tr:last-child td { border-bottom:none; }
  th { color:var(--mut); font-size:11px; font-weight:600; background:var(--card2); }
  td { font-variant-numeric:tabular-nums; }
  tr.acc-row { cursor:pointer; }
  tr.acc-row:hover { background:var(--card2); }
  .dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:7px; vertical-align:middle; }
  .dot-ok { background:var(--ok); box-shadow:0 0 8px var(--ok); }
  .dot-warn { background:var(--warn); }
  .dot-err { background:var(--err); }
  .stage { display:block; color:var(--mut); font-size:10px; margin:2px 0 0 15px; }
  .key { color:var(--key); font-weight:700; }
  .rate { color:var(--acc); font-weight:600; }
  .empty { padding:22px; color:var(--mut); text-align:center; }
  #invModal { display:none; position:fixed; inset:0; background:rgba(3,6,18,.8); align-items:center; justify-content:center; z-index:999; padding:10px; }
  #invModal.open { display:flex; }
  .modal-card { width:min(560px,100%); max-height:92vh; overflow-y:auto; background:var(--card); border:1px solid var(--line); border-radius:14px; padding:14px; box-shadow:0 20px 45px rgba(0,0,0,.6); }
  .modal-top { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; }
  .modal-title { font-weight:700; font-size:14px; }
  .inv-grid { display:grid; grid-template-columns:repeat(9,minmax(0,1fr)); gap:4px; background:var(--bg); border:1px solid var(--line); border-radius:10px; padding:6px; }
  .slot-cell { aspect-ratio:1/1; background:var(--card2); border:1px solid var(--line); border-radius:6px; position:relative; display:flex; align-items:center; justify-content:center; padding:2px; text-align:center; cursor:pointer; user-select:none; overflow:hidden; }
  .slot-cell.empty { opacity:.4; padding:2px; }
  .slot-cell.selected { border-color:var(--acc); box-shadow:0 0 0 2px rgba(96,165,250,.5); opacity:1; }
  .slot-lbl { font-size:9px; line-height:1.1; word-break:break-word; max-height:3.3em; overflow:hidden; }
  .slot-cnt:not(:empty) { background:rgba(2,6,23,.85); border-radius:4px; padding:0 3px; }
  .slot-cnt { position:absolute; right:1px; bottom:1px; font-size:10px; font-weight:700; color:var(--key); text-shadow:0 1px 2px #000; }
  .action-bar, .chat-box { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-top:10px; }
  .btn { border:none; border-radius:8px; padding:8px 12px; font-size:12px; font-weight:600; cursor:pointer; color:#fff; background:#3a4568; }
  .btn:hover { filter:brightness(1.12); }
  .btn:disabled { opacity:.4; cursor:default; }
  .btn-drop1 { background:#dc2626; } .btn-dropAll { background:#991b1b; } .btn-send { background:#2563eb; }
  .sel-info { font-size:11px; color:var(--mut); }
  .chat-inp { flex:1; min-width:0; background:var(--bg); color:var(--text); border:1px solid var(--line); border-radius:8px; padding:8px 10px; font-size:13px; }
  .modal-msg { margin-top:8px; font-size:11px; color:var(--mut); min-height:16px; }
  .trade { border:1px solid var(--line); border-radius:10px; padding:8px 10px; margin-bottom:10px; }
  .trade-title { font-weight:700; font-size:12px; color:var(--key); }
  .trade .action-bar { margin-top:6px; } .trade .chat-inp { flex:1 1 130px; } .trade .tp-mode { flex:0 1 auto; }
  .pl-head { display:flex; justify-content:space-between; align-items:center; margin-top:8px; font-size:11px; color:var(--mut); }
  .pl-list { display:flex; flex-wrap:wrap; gap:5px; max-height:132px; overflow-y:auto; margin-top:5px; }
  .pl { background:var(--card2); color:var(--text); border:1px solid var(--line); border-radius:99px; padding:5px 10px; font-size:12px; cursor:pointer; }
  .pl.on { border-color:var(--acc); background:#1d3a6e; }
  .pl small { color:var(--mut); margin-left:5px; }
  [hidden] { display:none !important; }
  .top-btns { display:flex; gap:6px; align-items:center; }
  .icon-btn { font-size:20px; line-height:1; padding:6px 10px; }
  .icon-btn.on { background:#1d4ed8; box-shadow:0 0 0 2px rgba(96,165,250,.6); }
  .modal-card { display:flex; flex-direction:column; }
  .modal-card > * { flex-shrink:0; }
  .chat-log { height:52vh; overflow-y:auto; background:var(--bg); border:1px solid var(--line); border-radius:10px; padding:8px 10px; font:12px/1.55 ui-monospace,monospace; white-space:pre-wrap; word-break:break-word; }
  .chat-log .mine { color:var(--acc); }
  .chat-log time { color:var(--mut); margin-right:6px; font-size:10px; }
  #tradePanel:not([hidden]) ~ .chat-log, #basePanel:not([hidden]) ~ .chat-log { height:26vh; }
  .bulk { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:12px; }
  .bulk .chat-inp { flex:1 1 130px; } .bulk .tp-mode { flex:0 1 auto; }
  .bulk-top { display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:13px; }
  .rowsel { width:16px; height:16px; margin-right:8px; vertical-align:middle; cursor:pointer; }
  .sell-title { margin-top:10px; border-top:1px solid var(--line); padding-top:8px; }
  #sellSec { flex:0 1 90px; }
  .check { display:block; margin-top:8px; font-size:12px; }
  #invPanel .slot-lbl { font-size:10px; }
  .toolbar { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px; }
  .toolbar .chat-inp { flex:1 1 180px; }
  .btn-go { background:#047857; } .btn-sm { padding:5px 9px; font-size:11px; margin:0 4px 0 0; }
  #ctlMsg { min-height:16px; font-size:12px; color:var(--mut); margin-bottom:8px; }
  #addModal { display:none; position:fixed; inset:0; background:rgba(3,6,18,.8); align-items:center; justify-content:center; z-index:999; padding:10px; }
  #addModal.open { display:flex; }
  .form { display:grid; gap:8px; } .form .chat-inp { width:100%; flex:none; }
  .logs { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:10px 12px; margin-top:12px; font:11px/1.6 ui-monospace,monospace; max-height:240px; overflow:auto; white-space:pre-wrap; word-break:break-word; }
  @media (max-width:640px) {
    tr.acc-row td.ctl { grid-column:1/-1; }
    .wrap { padding:12px; }
    .stats { grid-template-columns:repeat(2,1fr); }
    thead { display:none; }
    table, tbody, tr, td { display:block; }
    tr.acc-row { display:grid; grid-template-columns:1fr 1fr; border-bottom:1px solid var(--line); padding:6px 2px; }
    tr.acc-row td { border:none; padding:5px 10px; }
    tr.acc-row td::before { content:attr(data-l); display:block; color:var(--mut); font-size:10px; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>Trang xem thông tin AFK</h1>
    <span class="live" id="licInfo" style="margin-left:auto"></span>
    <span class="live" id="liveState"><span class="dot dot-warn"></span>Đang kết nối</span>
  </header>

  <div class="stats">
    <div class="stat"><div class="stat-lbl">Tổng số key</div><div class="stat-val c-key" id="totalKeysTop">0</div><div class="stat-sub" id="totalRateTop">(0 key/giờ)</div></div>
    <div class="stat"><div class="stat-lbl">Acc đang AFK</div><div class="stat-val c-acc" id="afkCount">0/0</div><div class="stat-sub" id="onlineSub">0 bot đang kết nối</div></div>
    <div class="stat"><div class="stat-lbl">Doanh thu/giờ (base)</div><div class="stat-val c-ok" id="revTotal">-</div><div class="stat-sub" id="revSub">chưa đo</div></div>
    <div class="stat"><div class="stat-lbl">RAM bot tiêu thụ</div><div class="stat-val" id="ramUsed">-</div><div class="stat-sub" id="ramPct">-</div><div class="bar"><i id="ramBar"></i></div></div>
    <div class="stat"><div class="stat-lbl">RAM toàn máy</div><div class="stat-val" id="sysPct">-</div><div class="stat-sub" id="sysUsed">-</div><div class="bar"><i id="sysBar"></i></div></div>
  </div>

  <div class="ram">
    <div class="ram-head"><span id="ramDetail">Đang đọc RAM...</span><span id="ramPeak"></span></div>
    <svg id="ramChart" viewBox="0 0 300 56" preserveAspectRatio="none"><polyline id="ramLine" fill="none" stroke="#60a5fa" stroke-width="2" vector-effect="non-scaling-stroke" points=""/></svg>
  </div>

  <div class="alert-box" id="alertBox"></div>

  <div class="toolbar">
    <button class="btn btn-go" data-all="start_all">Chạy tất cả</button>
    <button class="btn btn-drop1" data-all="stop_all">Dừng tất cả</button>
    <button class="btn" data-all="relog_all">Relog tất cả</button>
    <button class="btn btn-send" id="btnOpenAdd">+ Thêm acc</button>
    <input class="chat-inp" id="allInput" type="text" placeholder="Chat / lệnh cho tất cả acc..." />
    <button class="btn" id="btnSendAll">Gửi tất cả</button>
    <label class="check"><input type="checkbox" id="selAll" /> Chọn tất cả</label>
  </div>
  <div class="bulk" id="bulkPanel" hidden>
    <div class="bulk-top"><span>Đã chọn <b id="bulkCount">0</b> acc: mọi lệnh dưới đây áp dụng cho các acc này</span><button class="btn btn-sm" id="bulkClear">Bỏ chọn</button></div>
    <div class="action-bar">
      <button class="btn btn-go" data-bulk="start">Chạy</button>
      <button class="btn btn-drop1" data-bulk="stop">Dừng</button>
      <button class="btn" data-bulk="relog">Relog</button>
    </div>
    <div class="action-bar">
      <input class="chat-inp" id="bulkChat" type="text" placeholder="Chat / lệnh cho các acc đã chọn..." autocomplete="off" />
      <button class="btn btn-send" id="bulkChatBtn">Gửi</button>
    </div>
    <div class="trade-title sell-title">Treo base</div>
    <div class="action-bar">
      <input class="chat-inp" id="bulkBaseCmd" type="text" placeholder="Lệnh về base, VD: /home base" autocomplete="off" />
    </div>
    <label class="check"><input type="checkbox" id="bulkMove" /> Vẫn đi lại, nhảy chống AFK</label>
    <div class="action-bar">
      <button class="btn btn-go" id="bulkBaseOn">Treo ở base</button>
      <button class="btn" id="bulkBaseOff">Về khu AFK key</button>
    </div>
    <div class="trade-title sell-title">Tự bán đồ trong lồng</div>
    <label class="check"><input type="checkbox" id="bulkSellOn" checked /> Bật tự bán khi treo base</label>
    <div class="action-bar">
      <select class="chat-inp tp-mode" id="bulkSellMode"><option value="button">Bấm nút BÁN TẤT CẢ (cũ)</option><option value="loot">Loot rương giữa + /sell</option></select>
      <span class="sel-info">Nghỉ (giây)</span>
      <input class="chat-inp" id="bulkSellSec" type="number" min="10" value="300" style="flex:0 1 90px" />
      <button class="btn btn-send" id="bulkSellSave">Lưu</button>
      <button class="btn btn-go" id="bulkSellNow">Bán ngay</button>
    </div>
    <div class="trade-title sell-title">Giao key</div>
    <div class="action-bar">
      <input class="chat-inp" id="bulkTpName" type="text" placeholder="Tên người nhận" autocomplete="off" />
      <select class="chat-inp tp-mode" id="bulkTpMode"><option value="tpa">Bot tới họ (/tpa)</option><option value="tpahere">Kéo họ tới (/tpahere)</option></select>
      <button class="btn btn-send" id="bulkTp">Gửi TP</button>
    </div>
    <div class="action-bar">
      <button class="btn btn-dropAll" id="bulkThrowAll">Ném hết key</button>
      <button class="btn btn-go" id="bulkTradeEnd">Xong, về AFK</button>
    </div>
    <div class="modal-msg" id="bulkMsg"></div>
  </div>
  <div id="ctlMsg"></div>

  <div class="table-card">
    <table>
      <thead><tr><th>Tên</th><th>Đang đứng ở đâu</th><th>Số key</th><th>Key/giờ</th><th>Doanh thu/giờ</th><th>Vào gần nhất</th><th>Out gần nhất</th><th>Điều khiển</th></tr></thead>
      <tbody id="rows"><tr><td colspan="8" class="empty">Đang tải...</td></tr></tbody>
    </table>
  </div>
  <div class="logs" id="logBox">Chưa có log</div>
</div>

<div id="addModal">
  <div class="modal-card">
    <div class="modal-top"><div class="modal-title">Thêm / cập nhật acc</div><button class="btn" id="btnCloseAdd">Đóng</button></div>
    <div class="form">
      <input class="chat-inp" id="addName" placeholder="Username" autocomplete="off" />
      <input class="chat-inp" id="addPass" type="password" placeholder="Password" autocomplete="new-password" />
      <label><input type="checkbox" id="addReg" /> Acc chưa đăng ký (register)</label>
      <select class="chat-inp" id="addPType"><option value="socks5">socks5</option><option value="socks4">socks4</option><option value="http">http</option></select>
      <input class="chat-inp" id="addPAddr" placeholder="Proxy IP:Port (bỏ trống nếu không dùng)" autocomplete="off" />
      <input class="chat-inp" id="addPUser" placeholder="Username proxy (nếu có)" autocomplete="off" />
      <input class="chat-inp" id="addPPass" type="password" placeholder="Password proxy (nếu có)" autocomplete="new-password" />
      <button class="btn btn-go" id="btnAdd">Lưu và chạy</button>
      <div class="modal-msg" id="addMsg"></div>
    </div>
  </div>
</div>

<div id="invModal">
  <div class="modal-card">
    <div class="modal-top">
      <div class="modal-title" id="modalTitle">Chat</div>
      <div class="top-btns">
        <button class="btn icon-btn" id="btnBag" title="Túi đồ" aria-label="Túi đồ">&#127890;</button>
        <button class="btn icon-btn" id="btnBase" title="AFK base" aria-label="AFK base">&#127968;</button>
        <button class="btn icon-btn" id="btnKey" title="Giao key" aria-label="Giao key">&#128273;</button>
        <button class="btn" id="btnCloseModal">Đóng</button>
      </div>
    </div>
    <div class="trade" id="basePanel" hidden>
      <div class="trade-title">AFK base (giữ chunk, treo vật phẩm)</div>
      <div class="action-bar">
        <input class="chat-inp" id="baseCmd" type="text" placeholder="Lệnh về base, VD: /home base" autocomplete="off" />
      </div>
      <label class="check"><input type="checkbox" id="baseMove" /> Vẫn đi lại, nhảy chống AFK</label>
      <div class="action-bar">
        <button class="btn btn-go" id="btnBaseOn">Treo ở base</button>
        <button class="btn" id="btnBaseOff">Về khu AFK key</button>
      </div>
      <div class="modal-msg" id="baseState"></div>
      <div class="modal-msg" id="revState"></div>
      <div class="trade-title sell-title">Tự loot lồng và bán (/sell)</div>
      <label class="check"><input type="checkbox" id="sellOn" /> Bật tự bán khi treo base</label>
      <div class="action-bar">
        <select class="chat-inp tp-mode" id="sellMode"><option value="button">Bấm nút BÁN TẤT CẢ (cũ)</option><option value="loot">Loot rương giữa + /sell</option></select>
        <span class="sel-info">Nghỉ (giây)</span>
        <input class="chat-inp" id="sellSec" type="number" min="10" value="300" />
        <button class="btn btn-send" id="btnSellSave">Lưu</button>
        <button class="btn btn-go" id="btnSellNow">Bán ngay</button>
      </div>
      <div class="modal-msg" id="sellState"></div>
    </div>
    <div class="trade" id="tradePanel" hidden>
      <div class="trade-title">Giao key</div>
      <div class="action-bar">
        <input class="chat-inp" id="tpName" type="text" placeholder="Tìm hoặc nhập tên người nhận" autocomplete="off" />
        <select class="chat-inp tp-mode" id="tpMode"><option value="tpa">Bot tới họ (/tpa)</option><option value="tpahere">Kéo họ tới (/tpahere)</option></select>
        <button class="btn btn-send" id="btnTp">Gửi TP</button>
      </div>
      <div class="pl-head"><span id="plCount">Đang tải danh sách...</span><button class="btn btn-sm" id="btnPlayers">Làm mới</button></div>
      <div class="pl-list" id="plList"></div>
      <div class="action-bar">
        <input class="chat-inp" id="keyAmount" type="number" min="1" placeholder="Số key muốn ném" />
        <button class="btn btn-drop1" id="btnThrow">Ném số này</button>
        <button class="btn btn-dropAll" id="btnThrowAll">Ném hết key</button>
        <button class="btn btn-go" id="btnTradeEnd">Xong, về AFK</button>
      </div>
      <div class="modal-msg" id="tradeState"></div>
    </div>
    <div id="invPanel" hidden>
      <div class="inv-grid" id="invGrid"></div>
      <div class="action-bar">
        <button class="btn btn-drop1" id="btnDropOne">Vứt 1</button>
        <button class="btn btn-dropAll" id="btnDropAll">Vứt hết ô</button>
        <button class="btn" id="btnReloadInv">Tải lại</button>
        <span class="sel-info" id="selInfo">Chưa chọn ô</span>
      </div>
    </div>
    <div class="chat-log" id="chatLog"></div>
    <div class="chat-box">
      <input class="chat-inp" id="chatInput" type="text" placeholder="Gửi chat hoặc lệnh (VD: /warp afk)..." />
      <button class="btn btn-send" id="btnSendChat">Gửi</button>
    </div>
    <div class="modal-msg" id="modalMsg"></div>
    <div class="action-bar">
      <button class="btn btn-sm" id="btnToggleReg">Đổi REG/LOG</button>
      <button class="btn btn-sm btn-dropAll" id="btnRemove">Xóa acc</button>
    </div>
  </div>
</div>

<script>
var HISTORY_KEY = "afk_web_history_v1";
var lastSeenState = {};
var latestAccounts = [];
var activeAccName = null;
var selectedSlot = null;
var ramHistory = [];
var ramPeakMB = 0;
var loading = false;
var lastRowsHtml = "";
var lastGridSig = "";

try {
  var saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "{}");
  if (saved && typeof saved === "object") lastSeenState = saved;
} catch (_) {}

function persistHistory() {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(lastSeenState)); } catch (_) {}
}
function byId(id) { return document.getElementById(id); }
function setText(id, t) { byId(id).textContent = t; }
function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function fmtTime(val) {
  if (!val) return "-";
  var d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function(n) { return String(n).padStart(2, "0"); }).join(":");
}

function trackJoinOutAndRate(a, keys) {
  var name = a.username || "";
  if (!name) return { joinAt: null, outAt: null, rate: 0, statusClass: "dot-warn", stopped: false };
  if (!lastSeenState[name]) {
    lastSeenState[name] = {
      wasOnline: false,
      joinAt: a.lastJoinAt || a.connectedSince || a.afkSince || null,
      outAt: a.lastOutAt || a.disconnectedAt || null,
      samples: []
    };
  }
  var rec = lastSeenState[name];
  var stageUpper = String(a.stage || "").toUpperCase();
  var isStopped = stageUpper === "STOPPED" || stageUpper === "QUIT";
  var isDisconnected = stageUpper === "DISCONNECTED";
  var isOffline = isStopped || isDisconnected;
  var isOnline = !isOffline && Boolean(a.stage);

  var joinCandidate = a.lastJoinAt || a.connectedSince || a.afkSince || null;
  if (joinCandidate && !rec.joinAt) rec.joinAt = joinCandidate;
  if (isOnline && !rec.wasOnline) rec.joinAt = joinCandidate || Date.now();
  var outCandidate = a.lastOutAt || a.disconnectedAt || null;
  if (outCandidate) rec.outAt = outCandidate;
  if (isOffline && rec.wasOnline) rec.outAt = outCandidate || Date.now();
  rec.wasOnline = isOnline;

  var now = Date.now();
  if (!Array.isArray(rec.samples)) rec.samples = [];
  var lastSample = rec.samples.length ? rec.samples[rec.samples.length - 1] : null;
  if (!lastSample || lastSample.k !== keys || now - lastSample.t >= 30000) {
    rec.samples.push({ t: now, k: keys });
    rec.samples = rec.samples.filter(function(s) { return now - s.t <= 3600000; });
  }
  var rate = typeof a.keysPerHour === "number" ? a.keysPerHour : 0;
  if (!rate && rec.samples.length >= 2) {
    var first = rec.samples[0];
    var last = rec.samples[rec.samples.length - 1];
    var dk = Math.max(0, last.k - first.k);
    var dt = Math.max(10000, last.t - first.t);
    rate = Math.round((dk * 3600000) / dt);
  }
  var statusClass = "dot-warn";
  if (isStopped || isDisconnected) statusClass = "dot-err";
  else if (stageUpper === "AFK") statusClass = "dot-ok";
  return { joinAt: a.lastJoinAt || rec.joinAt, outAt: a.lastOutAt || rec.outAt, rate: rate, statusClass: statusClass, stopped: isStopped };
}

function fmtPos(a) {
  var zone = a.zone || a.stage || "Lobby";
  if (a.pos && a.pos.x != null) return zone + " (" + a.pos.x + ", " + a.pos.y + ", " + a.pos.z + ")";
  return zone;
}

function fmtMB(v) { return v >= 1024 ? (v / 1024).toFixed(2) + " GB" : Math.round(v) + " MB"; }
function setBar(id, pct) {
  var el = byId(id);
  el.style.width = Math.min(100, Math.max(0, pct)) + "%";
  el.style.background = pct >= 85 ? "var(--err)" : (pct >= 65 ? "var(--warn)" : "var(--ok)");
}
function showLic(l) {
  var e = byId("licInfo");
  if (!e) return;
  e.textContent = l ? (l.tier ? "[" + l.tier + "] " : "Key") + (l.name ? " " + l.name : "") + " · " + (l.exp ? "hết hạn " + new Date(l.exp * 1000).toLocaleDateString("vi-VN") : "vĩnh viễn") + (l.max ? " · tối đa " + l.max + " acc" : "") : "";
}

function renderRam(r) {
  if (!r) return;
  setText("ramUsed", fmtMB(r.rssMB));
  setText("ramPct", r.processPercent + "% của " + fmtMB(r.limitMB));
  setBar("ramBar", r.processPercent);
  setText("sysPct", r.systemPercent + "%");
  setText("sysUsed", fmtMB(r.systemUsedMB) + " / " + fmtMB(r.systemTotalMB));
  setBar("sysBar", r.systemPercent);
  setText("ramDetail", "Heap " + fmtMB(r.heapUsedMB) + " / " + fmtMB(r.heapTotalMB) + (r.perBotMB != null ? " · trung bình " + fmtMB(r.perBotMB) + "/bot" : ""));
  setText("onlineSub", r.onlineBots + " bot đang kết nối");
  ramHistory.push(r.rssMB);
  if (ramHistory.length > 150) ramHistory.shift();
  ramPeakMB = Math.max(ramPeakMB, r.rssMB);
  setText("ramPeak", "5 phút gần nhất · đỉnh từ lúc mở trang " + fmtMB(ramPeakMB));
  var lo = Math.min.apply(null, ramHistory);
  var hi = Math.max.apply(null, ramHistory);
  var span = Math.max(20, hi - lo);
  byId("ramLine").setAttribute("points", ramHistory.map(function(v, i) {
    return (i * 300 / 149).toFixed(1) + "," + (50 - ((v - lo) / span) * 44).toFixed(1);
  }).join(" "));
}

function setModalMsg(msg, isErr) {
  var el = byId("modalMsg");
  el.textContent = msg || "";
  el.style.color = isErr ? "var(--err)" : "var(--mut)";
}
function findAccByName(name) {
  return latestAccounts.find(function(x) { return x && x.username === name; }) || null;
}

function renderModalGrid(inv) {
  var grid = byId("invGrid");
  var selInfo = byId("selInfo");
  var slots = (inv && Array.isArray(inv.slots)) ? inv.slots : [];
  var sig = JSON.stringify(slots) + "|" + selectedSlot;
  if (sig === lastGridSig) return;
  lastGridSig = sig;
  grid.innerHTML = "";
  if (!slots.length) {
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:var(--mut);padding:12px;">Không có dữ liệu túi đồ</div>';
    selInfo.textContent = "Chưa chọn ô";
    return;
  }
  var selectedItem = null;
  slots.forEach(function(item, idx) {
    var div = document.createElement("div");
    var isSel = selectedSlot === idx;
    div.className = "slot-cell" + (item ? "" : " empty") + (isSel ? " selected" : "");
    if (isSel) selectedItem = item;
    if (item) {
      var lbl = String(item.label || item.name || "").replace(/_/g, " ");
      div.title = lbl;
      div.innerHTML = '<div class="slot-lbl">' + esc(lbl) + '</div><div class="slot-cnt">' + (item.count > 1 ? esc(item.count) : "") + '</div>';
    } else {
      div.innerHTML = '<div class="slot-lbl">#' + idx + '</div>';
    }
    div.addEventListener("click", function(ev) {
      ev.stopPropagation();
      selectedSlot = idx;
      var curAcc = findAccByName(activeAccName);
      renderModalGrid(curAcc && curAcc.inventory ? curAcc.inventory : inv);
    });
    grid.appendChild(div);
  });
  if (selectedSlot === null) selInfo.textContent = "Chưa chọn ô";
  else if (selectedItem) selInfo.textContent = "Ô #" + selectedSlot + ": " + (selectedItem.label || selectedItem.name) + " (x" + selectedItem.count + ")";
  else selInfo.textContent = "Ô #" + selectedSlot + ": Trống";
}

var savedTpName = "";
var players = [];
var playersNote = "";
function renderPlayers() {
  var typed = byId("tpName").value.trim().toLowerCase();
  // Neu o nhap trung dung 1 ten thi van hien ca danh sach de doi nguoi khac
  var exact = players.some(function(p) { return p.name.toLowerCase() === typed; });
  var shown = players.filter(function(p) { return exact || p.name.toLowerCase().indexOf(typed) !== -1; });
  setText("plCount", playersNote || ("Người chơi: " + players.length + (shown.length !== players.length ? " · khớp " + shown.length : "")));
  var html = shown.map(function(p) {
    return '<button class="pl' + (p.name.toLowerCase() === typed ? " on" : "") + '" data-name="' + esc(p.name) + '">' + esc(p.name) +
      (p.distance == null ? "" : "<small>" + esc(p.distance) + " block</small>") + "</button>";
  }).join("");
  var box = byId("plList");
  if (box.innerHTML !== html) box.innerHTML = html;
}
function loadPlayers() {
  var name = activeAccName;
  if (!name) return;
  fetch("/api/players?username=" + encodeURIComponent(name), { cache: "no-store" })
    .then(function(r) { return r.json(); })
    .then(function(res) {
      if (name !== activeAccName) return;
      players = res.players || [];
      playersNote = res.ok ? "" : "Acc chưa online, chưa có danh sách";
      renderPlayers();
    })
    .catch(function() { playersNote = "Không tải được danh sách"; renderPlayers(); });
}

function renderTrade() {
  var a = activeAccName ? findAccByName(activeAccName) : null;
  if (!a) return;
  var t = a.trade;
  var keys = "Đang có " + (a.afkKeys || 0) + " key. ";
  var text = keys + "Gửi TP để bắt đầu, bot chỉ ném khi bạn bấm nút.";
  if (t) {
    var where = t.distance == null ? "chưa thấy " + t.player + " ở gần" : t.player + " cách " + t.distance + " block";
    text = keys + "Bot đang đứng yên, " + where + ".";
  }
  setText("tradeState", text);
  byId("btnThrow").disabled = byId("btnThrowAll").disabled = byId("btnTradeEnd").disabled = !t;
}

var chatSig = "";
var PANELS = { bag: ["invPanel", "btnBag"], key: ["tradePanel", "btnKey"], base: ["basePanel", "btnBase"] };
function showPanel(which, on) {
  Object.keys(PANELS).forEach(function(k) {
    var show = k === which ? on : (on ? false : !byId(PANELS[k][0]).hidden);
    byId(PANELS[k][0]).hidden = !show;
    byId(PANELS[k][1]).classList.toggle("on", show);
  });
  // mo tui do thi tui do chiem cho cua khung chat
  var invOpen = !byId("invPanel").hidden;
  byId("chatLog").hidden = invOpen;
  if (!invOpen) byId("chatLog").scrollTop = byId("chatLog").scrollHeight;
}
function renderBaseState() {
  var a = activeAccName ? findAccByName(activeAccName) : null;
  if (!a) return;
  setText("sellState", a.sellInfo ? "Lần gần nhất " + a.sellInfo : "Chưa bán lần nào");
  var on = a.base && a.base.on;
  setText("revState", a.revenueHour != null
    ? "Doanh thu: " + fmtMoney(a.revenueHour) + " $/giờ (đo " + (a.revenueMin || 0) + " phút) · Tiền hiện tại: " + fmtMoney(a.money)
    : (a.moneyNote || (a.money != null ? "Tiền hiện tại: " + fmtMoney(a.money) + " · đang đo doanh thu..." : "Chưa đo doanh thu (cần acc đang treo)")));
  setText("baseState", on ? "Đang chọn treo base bằng " + a.base.command + ". Tạm tắt relog 45 phút." : "Đang chọn khu AFK key.");
}
function loadChat() {
  var name = activeAccName;
  if (!name) return;
  fetch("/api/chatlog?username=" + encodeURIComponent(name), { cache: "no-store" })
    .then(function(r) { return r.json(); })
    .then(function(res) {
      if (name !== activeAccName) return;
      var lines = res.lines || [];
      var last = lines[lines.length - 1];
      var sig = name + "|" + lines.length + "|" + (last ? last.t + last.m : "");
      if (sig === chatSig) return;
      var first = chatSig === "";
      chatSig = sig;
      var box = byId("chatLog");
      var atEnd = first || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      box.innerHTML = lines.length ? lines.map(function(l) {
        return '<div class="' + (l.mine ? "mine" : "") + '"><time>' + fmtTime(l.t) + "</time>" + (l.mine ? "&gt; " : "") + esc(l.m) + "</div>";
      }).join("") : "Chưa có tin nhắn nào";
      if (atEnd) box.scrollTop = box.scrollHeight;
    })
    .catch(function() {});
}

function openAccModal(username) {
  activeAccName = username;
  selectedSlot = null;
  lastGridSig = "";
  setText("modalTitle", "Chat — " + username);
  var openAcc = findAccByName(username);
  showPanel("bag", false);
  showPanel("base", false);
  byId("baseCmd").value = openAcc && openAcc.base ? openAcc.base.command : "/home base";
  byId("baseMove").checked = Boolean(openAcc && openAcc.base && openAcc.base.move);
  byId("sellOn").checked = Boolean(openAcc && openAcc.base && openAcc.base.sell);
  byId("sellSec").value = (openAcc && openAcc.base && openAcc.base.sellSec) || 300;
  byId("sellMode").value = (openAcc && openAcc.base && openAcc.base.sellMode) === "loot" ? "loot" : "button";
  renderBaseState();
  showPanel("key", Boolean(openAcc && openAcc.trade));
  chatSig = "";
  byId("chatLog").textContent = "Đang tải chat...";
  loadChat();
  byId("invModal").classList.add("open");
  byId("keyAmount").value = "";
  var tradeAcc = findAccByName(username);
  byId("tpName").value = tradeAcc && tradeAcc.trade ? tradeAcc.trade.player : "";
  players = [];
  playersNote = "Đang tải danh sách...";
  renderPlayers();
  loadPlayers();
  renderTrade();
  var acc = findAccByName(username);
  renderModalGrid(acc && acc.inventory ? acc.inventory : null);
  setModalMsg(acc && acc.inventory ? "Đã cập nhật túi đồ" : "Chờ dữ liệu túi đồ từ bot...");
}
function closeAccModal() {
  byId("invModal").classList.remove("open");
  activeAccName = null;
  selectedSlot = null;
}

function postJson(url, body) {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .then(function(r) { return r.json(); });
}
function dropItem(dropAll) {
  if (!activeAccName) return;
  if (selectedSlot === null) { setModalMsg("Hãy bấm chọn 1 ô vật phẩm trước khi vứt", true); return; }
  var slot = selectedSlot;
  setModalMsg("Đang gửi lệnh vứt đồ...");
  postJson("/api/drop", { username: activeAccName, slot: slot, all: Boolean(dropAll) })
    .then(function(res) {
      if (!res || !res.ok) { setModalMsg((res && res.error) || "Vứt thất bại", true); return; }
      setModalMsg(dropAll ? "Đã vứt hết vật phẩm ở ô #" + slot : "Đã vứt 1 vật phẩm ở ô #" + slot);
      loadInfo();
    })
    .catch(function(e) { setModalMsg("Lỗi kết nối: " + e.message, true); });
}
function sendAccChat() {
  if (!activeAccName) return;
  var inp = byId("chatInput");
  var text = (inp.value || "").trim();
  if (!text) return;
  postJson("/api/chat", { username: activeAccName, text: text })
    .then(function(res) {
      if (!res || !res.ok) { setModalMsg((res && res.error) || "Gửi thất bại", true); return; }
      inp.value = "";
      setModalMsg("Đã gửi");
      loadChat();
    })
    .catch(function(e) { setModalMsg("Lỗi gửi chat: " + e.message, true); });
}

function setLive(ok) {
  byId("liveState").innerHTML = '<span class="dot ' + (ok ? "dot-ok" : "dot-err") + '"></span>' + (ok ? "Cập nhật " + fmtTime(Date.now()) : "Mất kết nối tới bot");
}
function setRows(html) {
  if (html === lastRowsHtml) return;
  lastRowsHtml = html;
  byId("rows").innerHTML = html;
}

function loadInfo() {
  if (loading) return;
  loading = true;
  fetch("/api/inventories", { cache: "no-store" })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      var list = data && Array.isArray(data.accounts) ? data.accounts : [];
      latestAccounts = list;
      var totalKeys = 0, totalRate = 0, afk = 0, stoppedNames = [], revSum = 0, revN = 0;
      var html = list.map(function(a) {
        var keys = Number(a.afkKeys != null ? a.afkKeys : (a.keys != null ? a.keys : 0)) || 0;
        totalKeys += keys;
        var info = trackJoinOutAndRate(a, keys);
        totalRate += info.rate;
        if (String(a.stage).toUpperCase() === "AFK") afk++;
        if (info.stopped) stoppedNames.push(a.username || "?");
        if (a.revenueHour != null && a.base && a.base.on) { revSum += a.revenueHour; revN++; }
        return '<tr class="acc-row" data-acc="' + esc(a.username || "") + '" title="' + esc(a.lastDisconnectReason || "") + '">' +
          '<td data-l="Tên"><input type="checkbox" class="rowsel" data-sel="' + esc(a.username || "") + '"' + (selected[a.username] ? " checked" : "") + ' /><span class="dot ' + info.statusClass + '"></span><b>' + esc(a.username) + '</b><span class="stage">' + esc(a.stage || "-") + (a.base && a.base.on ? " · AFK base" : "") + (a.trade ? " · đang giao key cho " + esc(a.trade.player) : "") + '</span></td>' +
          '<td data-l="Đang đứng ở đâu">' + esc(fmtPos(a)) + '</td>' +
          '<td data-l="Số key" class="key">' + esc(keys) + '</td>' +
          '<td data-l="Key/giờ" class="rate">' + esc(info.rate) + '/h</td>' +
          '<td data-l="Doanh thu/giờ" class="rate">' + esc(fmtRev(a)) + '</td>' +
          '<td data-l="Vào gần nhất">' + esc(fmtTime(info.joinAt)) + '</td>' +
          '<td data-l="Out gần nhất">' + esc(fmtTime(info.outAt)) + '</td>' +
          '<td data-l="Điều khiển" class="ctl">' + (info.stopped
            ? '<button class="btn btn-sm btn-go" data-act="start">Chạy</button>'
            : '<button class="btn btn-sm btn-drop1" data-act="stop">Dừng</button><button class="btn btn-sm" data-act="relog">Relog</button>') +
          '</td></tr>';
      }).join("");
      persistHistory();
      setText("totalKeysTop", String(totalKeys));
      setText("totalRateTop", "(" + totalRate + " key/giờ)");
      setText("afkCount", afk + "/" + list.length);
      setText("revTotal", revN ? fmtMoney(revSum) + " $/giờ" : "-");
      setText("revSub", revN ? revN + " acc treo base đang đo" : "chưa đo được");
      pruneSelection(list);
      setRows(html || '<tr><td colspan="8" class="empty">Chưa có tài khoản, bấm + Thêm acc</td></tr>');
      var alertEl = byId("alertBox");
      alertEl.style.display = stoppedNames.length ? "block" : "none";
      alertEl.textContent = stoppedNames.length ? "Cảnh báo acc đã dừng/quit: " + stoppedNames.join(", ") : "";
      renderRam(data.ram);
      showLic(data.license);
      renderLogs(data.logs);
      renderTrade();
      renderBaseState();
      setLive(true);
      if (activeAccName) {
        var cur = findAccByName(activeAccName);
        if (cur && cur.inventory) renderModalGrid(cur.inventory);
      }
    })
    .catch(function() { setLive(false); })
    .then(function() { loading = false; });
}

byId("rows").addEventListener("click", function(e) {
  var row = e.target.closest("tr.acc-row");
  if (!row || !row.dataset.acc) return;
  var cb = e.target.closest("input.rowsel");
  if (cb) {
    if (cb.checked) selected[row.dataset.acc] = true; else delete selected[row.dataset.acc];
    updateBulk(latestAccounts.length);
    return;
  }
  var btn = e.target.closest("button[data-act]");
  if (btn) control({ action: btn.dataset.act, username: row.dataset.acc });
  else openAccModal(row.dataset.acc);
});
byId("btnCloseModal").addEventListener("click", closeAccModal);
byId("invModal").addEventListener("click", function(e) { if (e.target.id === "invModal") closeAccModal(); });
byId("btnDropOne").addEventListener("click", function() { dropItem(false); });
byId("btnDropAll").addEventListener("click", function() { dropItem(true); });
byId("btnReloadInv").addEventListener("click", function() { setModalMsg("Đang làm mới..."); lastGridSig = ""; loadInfo(); });
byId("btnSendChat").addEventListener("click", sendAccChat);
byId("chatInput").addEventListener("keydown", function(e) { if (e.key === "Enter") sendAccChat(); });
document.addEventListener("visibilitychange", function() { if (!document.hidden) loadInfo(); });

var selected = {};
function fmtMoney(n) {
  var v = Number(n) || 0;
  var sign = v < 0 ? "-" : "";
  var x = Math.abs(v);
  if (x >= 1e9) return sign + (x / 1e9).toFixed(2) + " tỷ";
  if (x >= 1e6) return sign + (x / 1e6).toFixed(2) + " triệu";
  return sign + Math.round(x).toLocaleString("vi-VN");
}
function fmtRev(a) {
  if (a.revenueHour == null) return a.moneyNote ? "không đọc được" : "-";
  return fmtMoney(a.revenueHour) + " $/giờ (đo " + (a.revenueMin || 0) + " phút)";
}
function selNames() { return Object.keys(selected).filter(function(k) { return selected[k]; }); }
function pruneSelection(list) {
  var have = {};
  list.forEach(function(a) { have[a.username] = true; });
  Object.keys(selected).forEach(function(k) { if (!have[k]) delete selected[k]; });
  updateBulk(list.length);
}
function updateBulk(total) {
  var n = selNames().length;
  byId("bulkPanel").hidden = n === 0;
  setText("bulkCount", String(n));
  var all = byId("selAll");
  all.checked = total > 0 && n === total;
}
function setBulkMsg(msg, isErr) {
  setText("bulkMsg", msg || "");
  byId("bulkMsg").style.color = isErr ? "var(--err)" : "var(--mut)";
}
function bulkCmd(body, confirmText) {
  var names = selNames();
  if (!names.length) { setBulkMsg("Chưa chọn acc nào", true); return; }
  if (confirmText && !confirm(confirmText.replace("{n}", names.length))) return;
  body.usernames = names;
  setBulkMsg("Đang gửi lệnh cho " + names.length + " acc...");
  postJson("/api/control", body)
    .then(function(res) { setBulkMsg(res.error || res.message || "Đã thực hiện", !res.ok); loadInfo(); })
    .catch(function(e) { setBulkMsg("Lỗi kết nối: " + e.message, true); });
}
byId("selAll").addEventListener("change", function() {
  var on = byId("selAll").checked;
  selected = {};
  if (on) latestAccounts.forEach(function(a) { selected[a.username] = true; });
  lastRowsHtml = "";
  loadInfo();
});
byId("bulkClear").addEventListener("click", function() { selected = {}; lastRowsHtml = ""; loadInfo(); });
Array.prototype.forEach.call(document.querySelectorAll("button[data-bulk]"), function(b) {
  b.addEventListener("click", function() {
    bulkCmd({ action: b.dataset.bulk }, b.dataset.bulk === "stop" ? "Dừng {n} acc đã chọn?" : "");
  });
});
function bulkChat() {
  var inp = byId("bulkChat");
  var t = inp.value.trim();
  if (!t) return;
  bulkCmd({ action: "chat", text: t });
  inp.value = "";
}
byId("bulkChatBtn").addEventListener("click", bulkChat);
byId("bulkChat").addEventListener("keydown", function(e) { if (e.key === "Enter") bulkChat(); });
function bulkBase(on) {
  var cmd = byId("bulkBaseCmd").value.trim();
  if (on && !cmd) { setBulkMsg("Nhập lệnh về base, VD: /home base", true); return; }
  bulkCmd({ action: "base", on: on, command: cmd, move: byId("bulkMove").checked });
}
byId("bulkBaseOn").addEventListener("click", function() { bulkBase(true); });
byId("bulkBaseOff").addEventListener("click", function() { bulkBase(false); });
byId("bulkSellSave").addEventListener("click", function() {
  bulkCmd({ action: "sell", sell: byId("bulkSellOn").checked, seconds: Number(byId("bulkSellSec").value), mode: byId("bulkSellMode").value });
});
byId("bulkSellNow").addEventListener("click", function() { bulkCmd({ action: "sell_now" }); });
byId("bulkTp").addEventListener("click", function() {
  var p = byId("bulkTpName").value.trim();
  if (!p) { setBulkMsg("Nhập tên người nhận", true); return; }
  bulkCmd({ action: "trade_tp", player: p, mode: byId("bulkTpMode").value }, "Gửi TP của {n} acc tới người này? Họ phải chấp nhận từng yêu cầu.");
});
byId("bulkThrowAll").addEventListener("click", function() { bulkCmd({ action: "trade_throw", amount: "all" }, "Ném HẾT key của {n} acc đã chọn?"); });
byId("bulkTradeEnd").addEventListener("click", function() { bulkCmd({ action: "trade_end" }); });

function ctlMsg(msg, isErr) {
  setText("ctlMsg", msg);
  byId("ctlMsg").style.color = isErr ? "var(--err)" : "var(--mut)";
}
function control(body) {
  ctlMsg("Đang gửi lệnh...");
  return postJson("/api/control", body)
    .then(function(res) {
      ctlMsg(res.ok ? "Đã thực hiện" : (res.error || "Thất bại"), !res.ok);
      loadInfo();
      return res;
    })
    .catch(function(e) { ctlMsg("Lỗi kết nối: " + e.message, true); return { ok: false, error: e.message }; });
}
function renderLogs(logs) {
  var box = byId("logBox");
  var text = (logs || []).join(String.fromCharCode(10)) || "Chưa có log";
  if (box.textContent === text) return;
  var atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
  box.textContent = text;
  if (atEnd) box.scrollTop = box.scrollHeight;
}
Array.prototype.forEach.call(document.querySelectorAll("button[data-all]"), function(b) {
  b.addEventListener("click", function() {
    if (b.dataset.all === "stop_all" && !confirm("Dừng tất cả acc?")) return;
    control({ action: b.dataset.all });
  });
});
function sendAll() {
  var inp = byId("allInput");
  if (!inp.value.trim()) return;
  control({ action: "chat_all", text: inp.value }).then(function(res) { if (res.ok) inp.value = ""; });
}
byId("btnSendAll").addEventListener("click", sendAll);
byId("allInput").addEventListener("keydown", function(e) { if (e.key === "Enter") sendAll(); });
byId("btnOpenAdd").addEventListener("click", function() { setText("addMsg", ""); byId("addModal").classList.add("open"); });
byId("btnCloseAdd").addEventListener("click", function() { byId("addModal").classList.remove("open"); });
byId("btnAdd").addEventListener("click", function() {
  var addr = byId("addPAddr").value.trim();
  var cut = addr.lastIndexOf(":");
  var body = { action: "add", username: byId("addName").value.trim(), password: byId("addPass").value, register: byId("addReg").checked };
  if (addr) body.proxy = { type: byId("addPType").value, host: cut > 0 ? addr.slice(0, cut) : addr, port: cut > 0 ? addr.slice(cut + 1) : "", username: byId("addPUser").value.trim(), password: byId("addPPass").value };
  control(body).then(function(res) {
    if (!res.ok) { setText("addMsg", res.error || "Thất bại"); return; }
    ["addName", "addPass", "addPAddr", "addPUser", "addPPass"].forEach(function(id) { byId(id).value = ""; });
    byId("addModal").classList.remove("open");
  });
});
byId("btnToggleReg").addEventListener("click", function() {
  var name = activeAccName;
  control({ action: "toggle_register", username: name }).then(function(res) {
    if (!res.ok) { setModalMsg(res.error, true); return; }
    var acc = findAccByName(name);
    setModalMsg("Chế độ mới: " + (acc && acc.register ? "LOG (đăng nhập)" : "REG (đăng ký)") + ", áp dụng ở lần vào sau");
  });
});
byId("btnRemove").addEventListener("click", function() {
  var name = activeAccName;
  if (!name || !confirm("Xóa acc " + name + " khỏi config?")) return;
  control({ action: "remove", username: name }).then(function(res) { if (res.ok) closeAccModal(); });
});

function tradeCmd(body, done) {
  var name = activeAccName;
  if (!name) return;
  body.username = name;
  setModalMsg("Đang gửi lệnh...");
  postJson("/api/control", body)
    .then(function(res) {
      setModalMsg(res.ok ? done(res) : (res.error || "Thất bại"), !res.ok);
      loadInfo();
    })
    .catch(function(e) { setModalMsg("Lỗi kết nối: " + e.message, true); });
}
byId("btnTp").addEventListener("click", function() {
  savedTpName = byId("tpName").value.trim();
  if (!savedTpName) { setModalMsg("Nhập tên người nhận", true); return; }
  tradeCmd({ action: "trade_tp", player: savedTpName, mode: byId("tpMode").value }, function() { return "Đã gửi TP, chờ người nhận chấp nhận"; });
});
function throwKeys(amount) {
  var a = findAccByName(activeAccName);
  if (!a || !a.trade) return;
  var label = amount === "all" ? "TẤT CẢ key" : amount + " key";
  if (!confirm("Ném " + label + " cho " + a.trade.player + "?")) return;
  tradeCmd({ action: "trade_throw", amount: amount }, function(res) { return "Đã ném " + res.thrown + " key"; });
}
byId("btnThrow").addEventListener("click", function() {
  var n = Number(byId("keyAmount").value);
  if (!(n > 0) || Math.floor(n) !== n) { setModalMsg("Nhập số key muốn ném", true); return; }
  throwKeys(n);
});
byId("btnThrowAll").addEventListener("click", function() { throwKeys("all"); });
byId("btnTradeEnd").addEventListener("click", function() {
  tradeCmd({ action: "trade_end" }, function() { return "Bot đang quay về khu AFK"; });
});

byId("plList").addEventListener("click", function(e) {
  var b = e.target.closest("button[data-name]");
  if (!b) return;
  byId("tpName").value = b.dataset.name;
  renderPlayers();
});
byId("tpName").addEventListener("input", renderPlayers);
byId("btnPlayers").addEventListener("click", loadPlayers);
setInterval(function() { if (activeAccName && !document.hidden) loadPlayers(); }, 5000);

function setBase(on) {
  tradeCmd({ action: "base", on: on, command: byId("baseCmd").value.trim(), move: byId("baseMove").checked },
    function() { return on ? "Đã chuyển sang AFK base" : "Đã chuyển về khu AFK key"; });
}
function saveSell() {
  tradeCmd({ action: "sell", sell: byId("sellOn").checked, seconds: Number(byId("sellSec").value), mode: byId("sellMode").value },
    function() { return "Đã lưu cài đặt tự bán"; });
}
byId("btnSellSave").addEventListener("click", saveSell);
function modeDefault(modeId, secId) {
  var v = byId(secId);
  if (v.value === "150" || v.value === "300") v.value = byId(modeId).value === "loot" ? "150" : "300";
}
byId("sellMode").addEventListener("change", function() { modeDefault("sellMode", "sellSec"); });
byId("bulkSellMode").addEventListener("change", function() { modeDefault("bulkSellMode", "bulkSellSec"); });
byId("sellOn").addEventListener("change", saveSell);
byId("btnSellNow").addEventListener("click", function() {
  tradeCmd({ action: "sell_now" }, function(res) { return res.message; });
});
byId("btnBaseOn").addEventListener("click", function() { setBase(true); });
byId("btnBaseOff").addEventListener("click", function() { setBase(false); });
byId("btnBase").addEventListener("click", function() { showPanel("base", byId("basePanel").hidden); });
byId("btnBag").addEventListener("click", function() { showPanel("bag", byId("invPanel").hidden); });
byId("btnKey").addEventListener("click", function() { showPanel("key", byId("tradePanel").hidden); });
setInterval(function() { if (activeAccName && !document.hidden) loadChat(); }, 1500);

loadInfo();
setInterval(function() { if (!document.hidden) loadInfo(); }, 2000);
</script>
</body>
</html>`;

const MB = 1024 * 1024;

// RAM cua tien trinh bot va cua ca may (co tinh gioi han container neu co)
function readRamStats(botCount) {
  var mem = process.memoryUsage();
  var total = os.totalmem();
  var limit = typeof process.constrainedMemory === 'function' ? Number(process.constrainedMemory()) || 0 : 0;
  var cap = limit > 0 && limit < total ? limit : total;
  var sysUsed = Math.max(0, total - os.freemem());
  var mb = function(n) { return Math.round((n / MB) * 10) / 10; };
  var pct = function(a, b) { return b > 0 ? Math.round((a / b) * 1000) / 10 : 0; };
  return {
    rssMB: mb(mem.rss),
    heapUsedMB: mb(mem.heapUsed),
    heapTotalMB: mb(mem.heapTotal),
    externalMB: mb(mem.external),
    limitMB: mb(cap),
    processPercent: pct(mem.rss, cap),
    systemUsedMB: mb(sysUsed),
    systemTotalMB: mb(total),
    systemPercent: pct(sysUsed, total),
    onlineBots: botCount,
    perBotMB: botCount > 0 ? mb(mem.rss / botCount) : null,
    uptimeSec: Math.round(process.uptime())
  };
}

function countOnline(workers) {
  return workers.filter(function(w) { return Boolean(getWorkerBot(w)); }).length;
}

function sendJson(res, code, data) {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

function extractInventorySnapshot(bot) {
  if (!bot || !bot.inventory || !Array.isArray(bot.inventory.slots)) {
    return { slots: [], hotbar: [], nonEmptyCount: 0, updatedAt: null };
  }
  var slots = bot.inventory.slots.map(function(it, idx) {
    if (!it) return null;
    var raw = it.displayName ? it.displayName : (it.name ? it.name : "");
    var clean = String(raw).replace(/§./g, "").trim();
    var isUnknown = !clean || clean === "unknown" || clean === "air" || clean === "cave_air" || clean === "void_air";
    return {
      slot: idx,
      name: it.name ? it.name : "unknown",
      count: it.count ? it.count : 1,
      label: isUnknown ? "?" : clean,
      rawTitle: clean || "unknown",
      unknown: isUnknown
    };
  });
  return { slots: slots, hotbar: [], nonEmptyCount: slots.filter(Boolean).length, updatedAt: new Date().toISOString() };
}

function getWorkerBot(worker) {
  if (!worker) return null;
  return worker.bot || worker.client || (typeof worker.getBot === "function" ? worker.getBot() : null) || null;
}

function startInventoryWebServer(port, workers, ui, handlers) {
  var listenPort = Number.isInteger(port) ? port : 3000;
  var h = handlers || {};
  var listWorkers = Array.isArray(workers) ? workers : [];

  var auth = createAuth(h.cfg && h.cfg.web);

  var server = http.createServer(function(req, res) {
    if (!auth(req, res)) return;
    var urlPath = (req.url || "/").split("?")[0];

    // Chan trang web khac gui lenh ho (CSRF): lenh bat buoc la JSON
    if (req.method === "POST" && !/^application\/json/i.test(req.headers["content-type"] || "")) {
      sendJson(res, 415, { ok: false, error: "Yeu cau khong hop le" });
      return;
    }

    if (req.method === "GET" && urlPath === "/api/inventories") {
      var list = typeof h.getAllAccounts === "function"
        ? h.getAllAccounts()
        : listWorkers.map(function(w) { return w.getStats ? w.getStats() : {}; });

      var enriched = list.map(function(acc) {
        var copy = Object.assign({}, acc || {});
        if (!copy.inventory) {
          var w = listWorkers.find(function(item) { return item && item.username === copy.username; });
          var b = getWorkerBot(w);
          if (b) copy.inventory = extractInventorySnapshot(b);
        }
        return copy;
      });

      sendJson(res, 200, { accounts: enriched, ram: readRamStats(countOnline(listWorkers)), license: h.getLicense ? h.getLicense() : null, logs: h.getLogs ? h.getLogs() : [] });
      return;
    }

    if (req.method === "GET" && urlPath === "/api/ram") {
      sendJson(res, 200, readRamStats(countOnline(listWorkers)));
      return;
    }

    if (req.method === "GET" && urlPath === "/api/chatlog") {
      var who = new URLSearchParams((req.url || "").split("?")[1] || "").get("username");
      var wk = listWorkers.find(function(w) { return w && w.username === who; });
      sendJson(res, 200, { ok: true, lines: wk && typeof wk.getChat === "function" ? wk.getChat() : [] });
      return;
    }

    if (req.method === "GET" && urlPath === "/api/players") {
      var name = new URLSearchParams((req.url || "").split("?")[1] || "").get("username");
      var worker = listWorkers.find(function(w) { return w && w.username === name; });
      var players = worker && typeof worker.getPlayers === "function" ? worker.getPlayers() : null;
      sendJson(res, 200, players ? { ok: true, players: players } : { ok: false, error: "Acc chua online", players: [] });
      return;
    }

    if (req.method === "POST" && urlPath === "/api/control") {
      var cBody = "";
      req.on("data", function(chunk) { cBody += chunk; if (cBody.length > 10000) req.destroy(); });
      req.on("end", function() {
        try {
          var cmd = JSON.parse(cBody || "{}");
          new Promise(function(resolve) {
            resolve(typeof h.onControl === "function" ? h.onControl(cmd) : { ok: false, error: "Khong ho tro" });
          }).then(function(result) {
            sendJson(res, result.ok ? 200 : 400, result);
          }).catch(function(e) {
            sendJson(res, 400, { ok: false, error: e.message });
          });
        } catch (e) {
          sendJson(res, 400, { ok: false, error: e.message });
        }
      });
      return;
    }

    if (req.method === "POST" && urlPath === "/api/chat") {
      var body = "";
      req.on("data", function(chunk) { body += chunk; if (body.length > 10000) req.destroy(); });
      req.on("end", function() {
        try {
          var parsed = JSON.parse(body || "{}");
          var target = listWorkers.find(function(w) { return w && w.username === parsed.username; });
          if (!target || typeof parsed.text !== "string" || !parsed.text.trim()) {
            sendJson(res, 400, { ok: false, error: "Acc chua chay hoac noi dung rong" });
            return;
          } else if (!getWorkerBot(target)) {
            sendJson(res, 400, { ok: false, error: "Bot dang offline" });
            return;
          } else {
            if (typeof target.sendChat === "function") {
              target.sendChat(parsed.text.trim());
            } else {
              var b = getWorkerBot(target);
              if (b && typeof b.chat === "function") b.chat(parsed.text.trim());
            }
          }
          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          res.end('{"ok":true}');
        } catch (e) {
          res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: e.message }));
        }
      });
      return;
    }

    if (req.method === "POST" && urlPath === "/api/drop") {
      var dBody = "";
      req.on("data", function(chunk) { dBody += chunk; if (dBody.length > 10000) req.destroy(); });
      req.on("end", async function() {
        try {
          var parsed = JSON.parse(dBody || "{}");
          var username = String(parsed.username || "");
          var slot = Number(parsed.slot);
          var dropAll = Boolean(parsed.all);

          if (typeof h.dropItem === "function") {
            await h.dropItem(username, slot, dropAll);
            res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
            res.end('{"ok":true}');
            return;
          }

          var target = listWorkers.find(function(w) { return w && w.username === username; });
          var b = getWorkerBot(target);
          if (!b || !b.inventory || !Number.isInteger(slot)) {
            res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "Bot chua san sang hoac slot khong hop le" }));
            return;
          }

          var item = b.inventory.slots[slot];
          if (!item) {
            res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "O khong co vat pham" }));
            return;
          }

          if (dropAll && typeof b.tossStack === "function") {
            await b.tossStack(item);
          } else if (typeof b.toss === "function") {
            await b.toss(item.type, item.metadata, 1);
          } else {
            res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "Bot khong ho tro lenh vut" }));
            return;
          }

          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          res.end('{"ok":true}');
        } catch (e) {
          res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: e.message }));
        }
      });
      return;
    }

    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(HTML);
  });

  server.on("error", function(e) {
    if (ui && ui.warn) ui.warn("WEB", "Lỗi cổng " + listenPort + ": " + e.message);
  });
  server.listen(listenPort, "0.0.0.0", function() {
    if (ui && ui.log) ui.log("WEB", "Xem thông tin tại http://localhost:" + listenPort);
  });
  return server;
}


module.exports = { extractInventorySnapshot, startInventoryWebServer, readRamStats, createAuth };
