/* サブスク管理 アプリ本体 */
(() => {
  'use strict';

  const RESET_GRACE_DAYS = 15; // 次回請求日を15日過ぎたら支払い済みを自動でOFFに戻す

  let subs = [];
  let sortKey = 'date';

  /* ---------- 日付ユーティリティ（ローカル日付・YYYY-MM-DD） ---------- */
  function todayMidnight() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }
  function parseDate(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function formatDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  function addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  }
  // 月末をまたぐ場合は日付をクランプ（例：1/31 + 1ヶ月 → 2/28）
  function addCycle(date, cycle) {
    const d = new Date(date);
    const day = d.getDate();
    if (cycle === 'yearly') d.setFullYear(d.getFullYear() + 1);
    else if (cycle === 'quarterly') d.setMonth(d.getMonth() + 3);
    else d.setMonth(d.getMonth() + 1);
    if (d.getDate() < day) d.setDate(0); // オーバーフローしたら前月末へ
    return d;
  }
  function diffDays(a, b) {
    return Math.round((a - b) / 86400000);
  }

  /* ---------- 自動リセット（+ 次回請求日の繰り越し） ---------- */
  // 支払い済みの項目が「今日 > 次回請求日 + 15日」になったら、
  // paid を false に戻し、次回請求日を未来まで次サイクルへ繰り越す。
  async function applyAutoReset() {
    const today = todayMidnight();
    const updated = [];
    for (const s of subs) {
      if (!s.paid) continue;
      const cutoff = addDays(parseDate(s.nextBillingDate), RESET_GRACE_DAYS);
      if (today > cutoff) {
        let next = parseDate(s.nextBillingDate);
        // 未来（今日以降）になるまで次サイクルへ進める
        let guard = 0;
        while (next <= today && guard < 1000) { next = addCycle(next, s.cycle); guard++; }
        s.nextBillingDate = formatDate(next);
        s.paid = false;
        updated.push(s);
      }
    }
    if (updated.length) { await DB.bulkPut(updated); Sync.markDirty(); Sync.push(subs); }
  }

  /* ---------- サマリー計算 ---------- */
  // 月額換算（年額は/12、3か月ごとは/3）
  function monthlyOf(s) {
    const amt = Number(s.amount) || 0;
    return s.cycle === 'yearly' ? amt / 12 : s.cycle === 'quarterly' ? amt / 3 : amt;
  }
  function computeTotals() {
    let monthly = 0;
    for (const s of subs) monthly += monthlyOf(s);
    return { monthly: Math.round(monthly), yearly: Math.round(monthly * 12) };
  }
  function yen(n) {
    return '¥' + Math.round(n).toLocaleString('ja-JP');
  }

  /* ---------- 並び替え ---------- */
  function sortedSubs() {
    const arr = subs.slice();
    if (sortKey === 'amount') {
      // 月額換算で比較（高い順）
      arr.sort((a, b) => monthlyOf(b) - monthlyOf(a));
    } else {
      arr.sort((a, b) => a.nextBillingDate.localeCompare(b.nextBillingDate));
    }
    return arr;
  }

  /* ---------- 描画 ---------- */
  const listEl = document.getElementById('sub-list');
  const emptyEl = document.getElementById('empty-state');

  function render() {
    const totals = computeTotals();
    document.getElementById('monthly-total').textContent = yen(totals.monthly);
    document.getElementById('yearly-total').textContent = yen(totals.yearly);

    listEl.innerHTML = '';
    const arr = sortedSubs();
    emptyEl.hidden = arr.length > 0;

    const today = todayMidnight();
    for (const s of arr) {
      const li = document.createElement('li');
      li.className = 'sub-item' + (s.paid ? ' paid' : '');

      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'sub-check';
      check.checked = !!s.paid;
      check.setAttribute('aria-label', '支払い済み');
      check.addEventListener('change', () => togglePaid(s.id, check.checked));

      const body = document.createElement('div');
      body.className = 'sub-body';
      const name = document.createElement('div');
      name.className = 'sub-name';
      name.textContent = s.name;

      const meta = document.createElement('div');
      meta.className = 'sub-meta';
      const dateSpan = document.createElement('span');
      const billing = parseDate(s.nextBillingDate);
      const dleft = diffDays(billing, today);
      let dateText = `次回 ${s.nextBillingDate.replace(/-/g, '/')}`;
      if (!s.paid && dleft < 0) { dateSpan.className = 'overdue'; dateText += `（${-dleft}日経過）`; }
      else if (!s.paid && dleft === 0) dateText += '（今日）';
      else if (!s.paid && dleft <= 7) dateText += `（あと${dleft}日）`;
      dateSpan.textContent = dateText;
      meta.appendChild(dateSpan);
      if (s.paymentMethod) {
        const pm = document.createElement('span');
        pm.textContent = s.paymentMethod;
        meta.appendChild(pm);
      }
      body.append(name, meta);
      body.addEventListener('click', () => openForm(s));

      const amount = document.createElement('div');
      amount.className = 'sub-amount';
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = yen(s.amount);
      const cyc = document.createElement('span');
      cyc.className = 'cycle';
      cyc.textContent = s.cycle === 'yearly' ? '年額' : s.cycle === 'quarterly' ? '3か月ごと' : '月額';
      amount.append(num, cyc);

      li.append(check, body, amount);
      listEl.appendChild(li);
    }
  }

  async function togglePaid(id, paid) {
    const s = subs.find(x => x.id === id);
    if (!s) return;
    s.paid = paid;
    await DB.put(s);
    render();
    Sync.markDirty(); Sync.push(subs);
  }

  /* ---------- フォーム ---------- */
  const backdrop = document.getElementById('modal-backdrop');
  const form = document.getElementById('sub-form');
  const f = {
    id: document.getElementById('field-id'),
    name: document.getElementById('field-name'),
    amount: document.getElementById('field-amount'),
    cycle: document.getElementById('field-cycle'),
    date: document.getElementById('field-date'),
    method: document.getElementById('field-method'),
    memo: document.getElementById('field-memo'),
  };
  const deleteBtn = document.getElementById('delete-btn');

  function openForm(sub) {
    document.getElementById('modal-title').textContent = sub ? 'サブスクを編集' : 'サブスクを追加';
    f.id.value = sub ? sub.id : '';
    f.name.value = sub ? sub.name : '';
    f.amount.value = sub ? sub.amount : '';
    f.cycle.value = sub ? sub.cycle : 'monthly';
    f.date.value = sub ? sub.nextBillingDate : formatDate(todayMidnight());
    f.method.value = sub && sub.paymentMethod ? sub.paymentMethod : '';
    f.memo.value = sub && sub.memo ? sub.memo : '';
    deleteBtn.hidden = !sub;
    backdrop.hidden = false;
  }
  function closeForm() { backdrop.hidden = true; form.reset(); }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = f.id.value || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
    const existing = subs.find(x => x.id === id);
    const sub = {
      id,
      name: f.name.value.trim(),
      amount: Math.max(0, Math.round(Number(f.amount.value) || 0)),
      cycle: f.cycle.value,
      nextBillingDate: f.date.value,
      paymentMethod: f.method.value.trim(),
      memo: f.memo.value.trim(),
      paid: existing ? existing.paid : false,
    };
    await DB.put(sub);
    if (existing) Object.assign(existing, sub);
    else subs.push(sub);
    closeForm();
    render();
    Sync.markDirty(); Sync.push(subs);
  });

  deleteBtn.addEventListener('click', async () => {
    const id = f.id.value;
    if (!id) return;
    if (!confirm('このサブスクを削除しますか？')) return;
    await DB.remove(id);
    subs = subs.filter(x => x.id !== id);
    closeForm();
    render();
    Sync.markDirty(); Sync.push(subs);
  });

  document.getElementById('cancel-btn').addEventListener('click', closeForm);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeForm(); });

  /* ---------- CSV書き出し（バックアップ） ---------- */
  function exportCSV() {
    const headers = ['name', 'amount', 'cycle', 'nextBillingDate', 'paymentMethod', 'memo', 'paid'];
    const esc = v => {
      const s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const rows = [headers.join(',')];
    for (const s of subs) rows.push(headers.map(h => esc(s[h])).join(','));
    const csv = '﻿' + rows.join('\r\n'); // BOM付きでExcel文字化け回避
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `subscriptions-${formatDate(todayMidnight())}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- 起動 ---------- */
  document.getElementById('add-btn').addEventListener('click', () => openForm(null));
  document.getElementById('export-btn').addEventListener('click', exportCSV);
  document.getElementById('sort-select').addEventListener('change', (e) => {
    sortKey = e.target.value;
    render();
  });

  async function init() {
    Sync.init({
      statusEl: document.getElementById('sync-status'),
      onRemoteChange: async () => { subs = await DB.getAll(); render(); },
    });
    subs = await DB.getAll();
    await applyAutoReset();           // 起動時に自動リセット判定
    subs = await DB.getAll();         // リセット結果を反映
    render();
    await Sync.pull();                // 他の端末の変更を取り込む
  }
  init();

  /* 同期コードの設定（右上の「同期」ボタン） */
  document.getElementById('sync-btn').addEventListener('click', async () => {
    const cur = Sync.code();
    const c = prompt('同期コード（Macの画面に表示されている16文字）を入力。空にすると同期を止めます', cur);
    if (c === null) return;
    Sync.setCode(c);
    if (c.trim()) await Sync.pull();
  });

  // 復帰時（バックグラウンドから戻った時）にも再判定
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') {
      await applyAutoReset();
      subs = await DB.getAll();
      render();
      await Sync.pull();
    }
  });

  /* ---------- Service Worker 登録（新版を検知したら自動リロード） ---------- */
  if ('serviceWorker' in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      location.reload(); // 新しいSWが有効化されたら最新アセットで読み直す
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then(reg => {
        reg.update(); // 起動のたびに更新チェック
      }).catch(() => {});
    });
  }
})();
