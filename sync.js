/* 同期（2026-09-10 追加）: VPS の同期APIと全件を入れ替える単純同期。最後に保存した端末が勝ち。
   - 同期コード（localStorage.syncCode）が入っている端末だけ同期する
   - 起動時・画面に戻った時・オンライン復帰時に pull、保存のたびに push
   - URL に #sync=コード を付けて開くとコードを取り込む（Macでの初回設定用） */
const Sync = (() => {
  const API_BASE = 'https://133-117-77-97.sslip.io/api/subs/';
  const K_CODE = 'syncCode', K_UPDATED = 'syncUpdatedAt', K_DIRTY = 'syncDirty';
  let onRemoteChange = null, statusEl = null, busy = false;

  const code = () => localStorage.getItem(K_CODE) || '';
  const url = () => API_BASE + encodeURIComponent(code());
  const localUpdated = () => Number(localStorage.getItem(K_UPDATED) || 0);
  function setStatus(text, cls) {
    if (!statusEl) return;
    statusEl.textContent = text; statusEl.className = 'sync-status ' + (cls || '');
  }
  function setCode(c) {
    c = (c || '').trim();
    if (c) localStorage.setItem(K_CODE, c); else localStorage.removeItem(K_CODE);
    setStatus(c ? '同期: 確認中…' : '同期: 未設定');
  }
  /* ローカルを変更したら呼ぶ（保存の直前でも直後でもよい） */
  function markDirty() {
    localStorage.setItem(K_UPDATED, String(Date.now()));
    localStorage.setItem(K_DIRTY, '1');
  }
  async function applyRemote(remote) {
    await DB.replaceAll(Array.isArray(remote.subs) ? remote.subs : []);
    localStorage.setItem(K_UPDATED, String(remote.updatedAt || 0));
    localStorage.removeItem(K_DIRTY);
    if (onRemoteChange) await onRemoteChange();
  }
  async function push(subs) {
    if (!code()) return;
    try {
      const r = await fetch(url(), { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updatedAt: localUpdated(), subs }) });
      if (r.status === 409) { await applyRemote(await r.json()); setStatus('同期: 他の端末の内容を取り込みました', 'ok'); return; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      localStorage.removeItem(K_DIRTY);
      setStatus('同期: 保存済み ' + new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }), 'ok');
    } catch (e) {
      setStatus('同期: 未送信（オフライン）。次回接続時に送ります', 'warn');
    }
  }
  async function pull() {
    if (!code() || busy) return;
    busy = true;
    try {
      const r = await fetch(url(), { cache: 'no-store' });
      if (r.status === 404) { setStatus('同期: コードが違います', 'warn'); return; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const remote = await r.json();
      if ((remote.updatedAt || 0) > localUpdated()) {
        await applyRemote(remote);
        setStatus('同期: 最新を取り込みました', 'ok');
      } else if (localStorage.getItem(K_DIRTY)) {
        await push(await DB.getAll());
      } else {
        setStatus('同期: 最新です', 'ok');
      }
    } catch (e) {
      setStatus('同期: 接続できません（オフライン）', 'warn');
    } finally { busy = false; }
  }
  function init(opts) {
    onRemoteChange = opts.onRemoteChange; statusEl = opts.statusEl;
    const m = /[#&]sync=([A-Za-z0-9_-]+)/.exec(location.hash || '');
    if (m) { setCode(m[1]); history.replaceState(null, '', location.pathname + location.search); }
    setStatus(code() ? '同期: 確認中…' : '同期: 未設定（右上の「同期」から）');
    window.addEventListener('online', () => pull());
  }
  return { init, pull, push, markDirty, setCode, code };
})();
