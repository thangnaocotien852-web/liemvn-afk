(function () {
  let activeUser = null;
  let selectedSlot = null;
  let pollTimer = null;

  const style = document.createElement('style');
  style.textContent = `
    #acc-inv-modal {
      position: fixed; inset: 0; background: rgba(0,0,0,.68);
      display: none; align-items: center; justify-content: center; z-index: 9999;
      font-family: system-ui, -apple-system, sans-serif;
    }
    #acc-inv-modal.open { display: flex; }
    .inv-box {
      width: min(520px, 94vw); background: #141821; color: #eef2f7;
      border: 1px solid #2a3242; border-radius: 12px; padding: 16px;
      box-shadow: 0 16px 40px rgba(0,0,0,.5);
    }
    .inv-head {
      display: flex; justify-content: space-between; align-items: center;
      border-bottom: 1px solid #252d3d; padding-bottom: 10px; margin-bottom: 12px;
    }
    .inv-title { font-weight: 700; font-size: 16px; }
    .inv-close {
      background: #242b3a; color: #fff; border: none; border-radius: 8px;
      padding: 6px 10px; cursor: pointer;
    }
    .inv-grid {
      display: grid; grid-template-columns: repeat(9, 1fr); gap: 6px;
      background: #0d1017; padding: 10px; border-radius: 10px; border: 1px solid #222938;
      max-height: 260px; overflow-y: auto;
    }
    .inv-slot {
      aspect-ratio: 1 / 1; background: #1a202c; border: 1px solid #2d3748;
      border-radius: 6px; position: relative; display: flex; flex-direction: column;
      align-items: center; justify-content: center; cursor: pointer; padding: 3px;
      text-align: center; user-select: none;
    }
    .inv-slot.selected { border-color: #38bdf8; box-shadow: 0 0 0 2px rgba(56,189,248,.35); }
    .inv-slot.empty { opacity: .45; }
    .inv-item-name { font-size: 9px; line-height: 1.15; word-break: break-word; color: #e2e8f0; }
    .inv-item-cnt {
      position: absolute; right: 3px; bottom: 2px; font-size: 10px;
      font-weight: 700; color: #fbbf24; text-shadow: 0 1px 2px #000;
    }
    .inv-actions {
      display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; align-items: center;
    }
    .btn {
      border: none; border-radius: 8px; padding: 8px 12px; font-weight: 600;
      cursor: pointer; font-size: 13px;
    }
    .btn-drop { background: #ef4444; color: #fff; }
    .btn-drop-all { background: #b91c1c; color: #fff; }
    .btn-refresh { background: #334155; color: #fff; }
    .btn-send { background: #2563eb; color: #fff; }
    .chat-row {
      display: flex; gap: 8px; margin-top: 12px;
    }
    .chat-input {
      flex: 1; background: #0d1017; color: #fff; border: 1px solid #2d3748;
      border-radius: 8px; padding: 8px 10px; font-size: 13px;
    }
    .inv-status {
      margin-top: 8px; font-size: 12px; color: #94a3b8; min-height: 18px;
    }
  `;
  document.head.appendChild(style);

  const modal = document.createElement('div');
  modal.id = 'acc-inv-modal';
  modal.innerHTML = `
    <div class="inv-box">
      <div class="inv-head">
        <div class="inv-title" id="inv-modal-title">Inventory</div>
        <button class="inv-close" id="inv-close-btn">Đóng</button>
      </div>
      <div class="inv-grid" id="inv-grid"></div>
      <div class="inv-actions">
        <button class="btn btn-drop" id="btn-drop-one">Vứt 1</button>
        <button class="btn btn-drop-all" id="btn-drop-all">Vứt hết ô này</button>
        <button class="btn btn-refresh" id="btn-refresh-inv">Tải lại</button>
        <span id="inv-selected-label" style="font-size:12px;color:#cbd5e1;">Chưa chọn ô</span>
      </div>
      <div class="chat-row">
        <input class="chat-input" id="acc-chat-input" type="text" placeholder="Nhập tin nhắn hoặc lệnh (VD: /warp afk)..." />
        <button class="btn btn-send" id="btn-send-chat">Gửi</button>
      </div>
      <div class="inv-status" id="inv-status"></div>
    </div>
  `;
  document.body.appendChild(modal);

  const titleEl = document.getElementById('inv-modal-title');
  const gridEl = document.getElementById('inv-grid');
  const statusEl = document.getElementById('inv-status');
  const selectedLabelEl = document.getElementById('inv-selected-label');
  const chatInputEl = document.getElementById('acc-chat-input');

  function setStatus(msg, isErr = false) {
    statusEl.textContent = msg;
    statusEl.style.color = isErr ? '#f87171' : '#94a3b8';
  }

  function renderInv(inv) {
    gridEl.innerHTML = '';
    const slots = (inv && Array.isArray(inv.slots)) ? inv.slots : [];

    slots.forEach((item, idx) => {
      const cell = document.createElement('div');
      cell.className = 'inv-slot' + (item ? '' : ' empty') + (selectedSlot === idx ? ' selected' : '');
      cell.dataset.slot = String(idx);

      if (item) {
        const shortName = String(item.displayName || item.name || '').replaceAll('_', ' ');
        cell.innerHTML = `
          <div class="inv-item-name">${shortName}</div>
          <div class="inv-item-cnt">${item.count > 1 ? item.count : ''}</div>
        `;
      } else {
        cell.innerHTML = `<div class="inv-item-name">#${idx}</div>`;
      }

      cell.addEventListener('click', () => {
        selectedSlot = idx;
        renderInv(inv);
        selectedLabelEl.textContent = item
          ? `Ô #${idx}: ${item.displayName || item.name} (x${item.count})`
          : `Ô #${idx}: Trống`;
      });

      gridEl.appendChild(cell);
    });
  }

  async function fetchInv() {
    if (!activeUser) return;
    try {
      const res = await fetch(`/api/acc/${encodeURIComponent(activeUser)}/inv`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatus(data.error || 'Không lấy được inventory', true);
        return;
      }
      renderInv(data.inv);
      setStatus(`Đã đồng bộ túi đồ của ${activeUser}`);
    } catch (err) {
      setStatus('Lỗi kết nối tới server: ' + err.message, true);
    }
  }

  async function dropSelected(dropAll) {
    if (!activeUser) return;
    if (selectedSlot === null) {
      setStatus('Hãy bấm chọn một ô vật phẩm trước khi vứt', true);
      return;
    }
    try {
      const res = await fetch(`/api/acc/${encodeURIComponent(activeUser)}/drop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot: selectedSlot, all: dropAll }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatus(data.error || 'Vứt thất bại', true);
        return;
      }
      if (data.inv) renderInv(data.inv);
      else await fetchInv();
      setStatus(dropAll ? `Đã vứt hết ô #${selectedSlot}` : `Đã vứt 1 món ở ô #${selectedSlot}`);
    } catch (err) {
      setStatus('Lỗi khi vứt đồ: ' + err.message, true);
    }
  }

  async function sendChat() {
    if (!activeUser) return;
    const message = chatInputEl.value.trim();
    if (!message) return;
    try {
      const res = await fetch(`/api/acc/${encodeURIComponent(activeUser)}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatus(data.error || 'Gửi chat thất bại', true);
        return;
      }
      chatInputEl.value = '';
      setStatus(`Đã gửi từ ${activeUser}: ${message}`);
    } catch (err) {
      setStatus('Lỗi gửi chat: ' + err.message, true);
    }
  }

  window.openAccModal = function (username) {
    activeUser = username;
    selectedSlot = null;
    selectedLabelEl.textContent = 'Chưa chọn ô';
    titleEl.textContent = `Túi đồ & Chat — ${username}`;
    modal.classList.add('open');
    fetchInv();
    clearInterval(pollTimer);
    pollTimer = setInterval(fetchInv, 2500);
  };

  function closeModal() {
    modal.classList.remove('open');
    clearInterval(pollTimer);
    pollTimer = null;
    activeUser = null;
  }

  document.getElementById('inv-close-btn').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  document.getElementById('btn-refresh-inv').addEventListener('click', fetchInv);
  document.getElementById('btn-drop-one').addEventListener('click', () => dropSelected(false));
  document.getElementById('btn-drop-all').addEventListener('click', () => dropSelected(true));
  document.getElementById('btn-send-chat').addEventListener('click', sendChat);
  chatInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChat();
  });

  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-acc]');
    if (target && target.dataset.acc) {
      window.openAccModal(target.dataset.acc);
    }
  });
})();


(function initRamMonitor() {
  function ensureBox() {
    if (document.getElementById('ram-monitor-box')) return document.getElementById('ram-monitor-box');
    const box = document.createElement('div');
    box.id = 'ram-monitor-box';
    box.style.cssText = 'position:fixed;top:8px;right:10px;z-index:9999;background:rgba(15,23,42,0.92);color:#e2e8f0;padding:6px 10px;border-radius:6px;font-size:12px;border:1px solid #334155;';
    box.textContent = 'RAM: dang tai...';
    (document.body || document.documentElement).appendChild(box);
    return box;
  }

  async function refreshRam() {
    try {
      const res = await fetch('/api/ram');
      if (!res.ok) return;
      const d = await res.json();
      const box = ensureBox();
      box.innerHTML =
        '<b>Bot:</b> ' + d.botProcess.rssMB + ' MB (' + d.botProcess.percentOfSystem + '%)' +
        ' | ' +
        '<b>May:</b> ' + d.system.usedMB + '/' + d.system.totalMB + ' MB (' + d.system.usedPercent + '%)';
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { ensureBox(); refreshRam(); });
  } else {
    ensureBox();
    refreshRam();
  }
  setInterval(refreshRam, 2000);
})();
