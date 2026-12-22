/* ============================================================================
 * [2. SERVICES] DragManage 試算表同步、訊號字典服務、雲端方案與額外器材服務
 * ============================================================================ */
import { FirestoreBridge } from './firebase.js';
import { $, esc, escAttr, Utils, EventBus, Config, SignalRegistry, AppState } from './core.js';
import { DeviceSpecService, PlanManager } from './domain.js';
import { SidebarController, LayerController, UIController } from './ui.js';

export const DataService = {
  isSyncing: false,
  norm: v => String(v || '').replace(/\s+/g, ' ').trim(),
  sheetUrl(fmt = 'json', cb = '') {
    let u = `https://docs.google.com/spreadsheets/d/${Config.SHEET_ID}/gviz/tq?tqx=out:${fmt}${cb ? `;responseHandler:${cb}` : ''}`;
    if (Config.SHEET_GID) u += `&gid=${encodeURIComponent(Config.SHEET_GID)}`;
    else if (Config.SHEET_NAME) u += `&sheet=${encodeURIComponent(Config.SHEET_NAME)}`;
    return u;
  },
  async fetchText(url) {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), Config.TIMEOUT_MS);
    try { return await (await fetch(url, { signal: ctrl.signal })).text(); } finally { clearTimeout(t); }
  },
  mapRow(row, rowNumber) {
    const g = i => this.norm(row[i]), item = g(0), alias = g(5) || item, icon = g(6);
    if (!item && !alias) return null;
    return {
      rowNumber, item: item || alias, category: g(1) || '未分類', location: g(2) || '未指定',
      status: g(3) || '正常', note: g(4), alias,
      iconHtml: !icon ? '<span class="material-icons">devices</span>' : (icon.includes('<') ? icon : `<span class="material-icons">${esc(icon)}</span>`),
      model: g(7), manualUrl: g(8), extraInfo: g(9)
    };
  },
  parseGviz(table) {
    return (table?.rows || []).map((r, i) => this.mapRow((r.c || []).map(c => (c?.v != null ? String(c.v) : '')), i + 2))
      .filter(m => m && m.item !== '品項' && m.item !== '名稱');
  },
  parseCsv(text) {
    const rows = []; let cur = '', row = [], q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur.length || row.length) { row.push(cur); rows.push(row); }
    return rows.slice(1).map((cols, i) => this.mapRow(cols, i + 2)).filter(Boolean);
  },
  fetchJsonp() {
    return new Promise((resolve, reject) => {
      const cb = `__avGviz_${Date.now()}_${Math.floor(Math.random() * 1e4)}`, s = document.createElement('script');
      const done = () => { clearTimeout(t); delete window[cb]; s.remove(); };
      const t = setTimeout(() => { done(); reject(new Error('JSONP timeout')); }, Config.TIMEOUT_MS);
      window[cb] = resp => { done(); resp?.table ? resolve(this.parseGviz(resp.table)) : reject(new Error('Invalid JSONP')); };
      s.onerror = () => { done(); reject(new Error('JSONP error')); };
      s.src = this.sheetUrl('json', cb);
      document.head.appendChild(s);
    });
  },
  async fetchFromSheet() {
    try { const items = await this.fetchJsonp(); if (items.length) return { items, transport: 'JSONP' }; } catch {}
    try {
      const m = (await this.fetchText(this.sheetUrl('json'))).match(/google\.visualization\.Query\.setResponse\(([\s\S]*?)\);?\s*$/);
      const items = m ? this.parseGviz(JSON.parse(m[1]).table) : [];
      if (items.length) return { items, transport: 'GViz' };
    } catch {}
    const items = this.parseCsv(await this.fetchText(this.sheetUrl('csv')));
    if (items.length) return { items, transport: 'CSV' };
    throw new Error('試算表無有效資料');
  },
  async init(isManual = false) {
    const link = $('sourceCatalogLink'); if (link) link.href = Config.SOURCE_APP_URL;
    if (this.isSyncing) return;
    this.isSyncing = true;
    UIController.setUnifiedSyncStatus('loading', '同步中');
    try {
      const { items, transport } = await this.fetchFromSheet();
      AppState.catalog = items;
      UIController.setUnifiedSyncStatus('live', `已同步 (${items.length})`);
      UIController.setUnifiedSyncDetail(`已透過 ${transport} 同步 DragManage 試算表（共 ${items.length} 項，點擊重新同步）`);
      if (isManual && FirestoreBridge?.ready) {
        CloudService.fetchCustomEquipment(false); SignalService.load(false); DeviceSpecService.loadAll();
      }
      if (isManual) UIController.showToast(`已同步 ${items.length} 項器材與雲端字典`);
    } catch (err) {
      console.warn('DragManage 同步失敗，啟用內建範例：', err);
      if (!AppState.catalog.length) AppState.catalog = Config.FALLBACK_ITEMS.map(i => ({ ...i }));
      UIController.setUnifiedSyncStatus('offline', `範例 (${AppState.catalog.length})`);
      UIController.setUnifiedSyncDetail('目前無法連線至 DragManage 試算表，暫以內建範例顯示（點擊重試）');
      if (isManual) UIController.showToast('試算表連線失敗，維持目前清單');
    } finally {
      this.isSyncing = false;
      SidebarController.render(); LayerController.render();
    }
  },
  getAllCatalogItems: () => [...AppState.catalog, ...AppState.customCatalog],
  getSourceKey: item => item.customKey || `row_${item.rowNumber}`
};

export const SignalService = {
  COLLECTION: 'extensions', DOC_ID: 'signal_taxonomy', hasRemoteDoc: false,
  initSync() { CloudService.onFirestoreReady(() => this.load(false)); },
  async load(showToast = false) {
    if (!FirestoreBridge?.ready) return;
    try {
      const { db, doc, getDoc } = FirestoreBridge;
      const snap = await getDoc(doc(db, this.COLLECTION, this.DOC_ID));
      this.hasRemoteDoc = snap.exists();
      if (this.hasRemoteDoc) {
        SignalRegistry.hydrateFromRemote(snap.data());
        if (showToast) UIController.showToast('已同步雲端訊號字典');
      } else EventBus.emit('signals:updated');
    } catch (err) { console.error('[SignalService] 讀取失敗：', err); }
  },
  async persist(patch) {
    if (!FirestoreBridge?.ready) return false;
    const { db, doc, setDoc, updateDoc } = FirestoreBridge;
    const ref = doc(db, this.COLLECTION, this.DOC_ID);
    try {
      if (this.hasRemoteDoc) await updateDoc(ref, patch);
      else { await setDoc(ref, structuredClone(SignalRegistry.data)); this.hasRemoteDoc = true; }
      return true;
    } catch {
      try { await setDoc(ref, structuredClone(SignalRegistry.data)); this.hasRemoteDoc = true; return true; }
      catch (err2) { console.error('[SignalService] 寫入失敗：', err2); UIController.showToast('雲端字典寫入失敗，請檢查 Firestore 規則'); return false; }
    }
  },
  async addRoot({ label, color, dash = '' }) {
    const clean = String(label || '').trim();
    if (!clean) throw new Error('請輸入訊號名稱');
    const dup = SignalRegistry.findRootByLabel(clean);
    if (dup) return { key: dup, duplicated: true };
    let key = SignalRegistry.normalizeKey(clean, 'r');
    while (SignalRegistry.data.roots[key]) key = `${key}_${Math.random().toString(36).slice(2, 4)}`;
    const maxOrder = Math.max(0, ...Object.values(SignalRegistry.data.roots).map(r => r.order || 0));
    const obj = { label: clean, color: color || SignalRegistry.pickNextColor(), dash, order: maxOrder + 10, active: true, branches: {} };
    const now = new Date().toISOString();
    SignalRegistry.data.roots[key] = obj; SignalRegistry.data.updatedAt = now;
    EventBus.emit('signals:updated');
    await this.persist({ [`roots.${key}`]: obj, updatedAt: now });
    return { key, duplicated: false };
  },
  async addBranch(rk, { label }) {
    const root = SignalRegistry.getRoot(rk);
    if (!root) throw new Error('找不到上層訊號');
    const clean = String(label || '').trim();
    if (!clean) throw new Error('請輸入格式名稱');
    const dup = SignalRegistry.findBranchByLabel(rk, clean);
    if (dup) return { key: dup, duplicated: true };
    const branches = root.branches || (root.branches = {});
    let key = SignalRegistry.normalizeKey(clean, 'b');
    while (branches[key]) key = `${key}_${Math.random().toString(36).slice(2, 4)}`;
    const maxOrder = Math.max(0, ...Object.values(branches).map(b => b.order || 0));
    const obj = { label: clean, order: maxOrder + 10, active: true };
    const now = new Date().toISOString();
    branches[key] = obj; SignalRegistry.data.updatedAt = now;
    EventBus.emit('signals:updated');
    await this.persist({ [`roots.${rk}.branches.${key}`]: obj, updatedAt: now });
    return { key, duplicated: false };
  }
};

export const CloudService = {
  CUSTOM_COLLECTION: 'custom_equipment', HOLD_DELETE_MS: 3000,
  cloudPlansCache: [], selectedCloudIds: [], pendingConflict: null,
  sortField: 'updatedAt', sortDir: 'desc',
  holdDeleteTimer: null, holdDeleteRaf: null, holdDeleteStart: 0,

  sanitizeDocId(name) {
    const id = String(name || '').trim().replace(/\//g, '／');
    return (!id || id === '.' || id === '..') ? `未命名方案_${Date.now()}` : id.slice(0, 100);
  },
  sanitizePlanPayload(plan) {
    return {
      name: String(plan.name || '未命名方案').trim().slice(0, 100), author: String(plan.author || ''),
      schemaVersion: Number(plan.schemaVersion) || 2, revision: Number(plan.revision) || 1,
      isLocked: Boolean(plan.isLocked), updatedAt: new Date().toISOString(),
      nodes: (plan.nodes || []).map(n => ({
        id: String(n.id), sourceKey: n.sourceKey ? String(n.sourceKey) : null,
        isCustom: Boolean(n.isCustom || String(n.sourceKey || '').startsWith('custom_')),
        alias: String(n.alias || ''), item: String(n.item || ''), category: String(n.category || '未分類'),
        location: String(n.location || ''), status: String(n.status || '正常'),
        model: String(n.model || ''), manualUrl: String(n.manualUrl || ''), note: String(n.note || ''),
        iconHtml: String(n.iconHtml || '<span class="material-icons">devices</span>'),
        x: Math.round(+n.x || 0), y: Math.round(+n.y || 0)
      })),
      cables: (plan.cables || []).map(c => ({
        id: String(c.id), from: String(c.from), to: String(c.to),
        root: String(c.root || 'audio'), branch: c.branch ? String(c.branch) : null, note: String(c.note || ''),
        startAngle: typeof c.startAngle === 'number' ? +c.startAngle.toFixed(4) : null,
        endAngle: typeof c.endAngle === 'number' ? +c.endAngle.toFixed(4) : null,
        isBi: Boolean(c.isBi), compatStatus: c.compatStatus === 'warn' ? 'warn' : 'ok',
        waypoints: Utils.sanitizeWaypoints(c.waypoints)
      })),
      zones: (plan.zones || []).map(z => ({ id: String(z.id), label: String(z.label || '場地區域'), x: Math.round(+z.x || 0), y: Math.round(+z.y || 0), w: Math.round(+z.w || 240), h: Math.round(+z.h || 160) })),
      notes: (plan.notes || []).map(nt => ({ id: String(nt.id), title: String(nt.title ?? '討論便利貼'), text: String(nt.text || ''), collapsed: Boolean(nt.collapsed), x: Math.round(+nt.x || 0), y: Math.round(+nt.y || 0) }))
    };
  },
  ensureReady() {
    if (FirestoreBridge?.ready) return true;
    UIController.showToast('Firebase 尚在初始化或連線失敗，請稍候再試');
    return false;
  },
  onFirestoreReady(fn) {
    if (FirestoreBridge?.ready) fn();
    else window.addEventListener('firestore-ready', () => { if (FirestoreBridge?.ready) fn(); }, { once: true });
  },
  async openCloudModal() {
    UIController.closeAllDropdowns();
    this.selectedCloudIds = []; this.cancelHoldDelete();
    UIController.openModal('cloudPlansModal'); this.renderSortBar(); this.updateCloudFooter();
    await this.fetchCloudPlans(false);
  },
  async fetchCloudPlans(showToast = false) {
    const listEl = $('cloudPlansList');
    if (!this.ensureReady()) { if (listEl) listEl.innerHTML = '<div class="py-10 text-center text-rose-500">無法連線至 Firestore (av-sandobx)</div>'; return; }
    if (listEl) listEl.innerHTML = '<div class="py-10 text-center text-slate-400">正在讀取雲端方案庫...</div>';
    try {
      const { db, collection, getDocs } = FirestoreBridge;
      const items = [];
      (await getDocs(collection(db, 'plans'))).forEach(s => items.push({ cloudId: s.id, ...s.data() }));
      items.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      this.cloudPlansCache = items;
      const validIds = new Set(items.map(i => i.cloudId));
      this.selectedCloudIds = this.selectedCloudIds.filter(id => validIds.has(id));
      this.renderCloudList(); this.updateCloudFooter();
      if (showToast) UIController.showToast(`已更新雲端清單（共 ${items.length} 份方案）`);
    } catch (err) {
      console.error('讀取雲端方案失敗：', err);
      if (listEl) listEl.innerHTML = `<div class="p-4 rounded-xl bg-rose-50 text-rose-700 leading-relaxed">讀取雲端方案失敗（${esc(err.message || '權限或網路異常')}）。請確認 Firestore 安全規則已允許讀取 <code>plans</code> 集合。</div>`;
    }
  },
  toggleSelectCloudPlan(cloudId, event) {
    event?.stopPropagation();
    const i = this.selectedCloudIds.indexOf(cloudId);
    i >= 0 ? this.selectedCloudIds.splice(i, 1) : this.selectedCloudIds.push(cloudId);
    this.renderCloudList(); this.updateCloudFooter();
  },
  updateCloudFooter() {
    const n = this.selectedCloudIds.length;
    const delBtn = $('cloudDeleteHoldBtn'), delLbl = $('cloudDeleteHoldLabel');
    const loadBtn = $('cloudLoadSelectedBtn'), loadLbl = $('cloudLoadSelectedLabel');
    if (delBtn) delBtn.disabled = n === 0;
    if (delLbl && !this.holdDeleteTimer) delLbl.textContent = n ? `按住刪除 (${n})` : '按住刪除';
    if (loadBtn) loadBtn.disabled = n === 0;
    if (loadLbl) loadLbl.textContent = n ? `載入 (${n})` : '載入';
  },
  setSort(field) {
    if (this.sortField === field) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDir = (field === 'updatedAt' || field === 'nodesCount') ? 'desc' : 'asc';
    }
    this.renderSortBar();
    this.renderCloudList();
  },
  renderSortBar() {
    const bar = $('cloudSortBar'); if (!bar) return;
    const labels = { updatedAt: '編輯時間', name: '方案檔名', nodesCount: '器材量', author: '提案人' };
    bar.querySelectorAll('button[data-sort]').forEach(btn => {
      const f = btn.dataset.sort, act = f === this.sortField;
      btn.className = `inline-flex items-center gap-0.5 px-2.5 py-1 rounded-lg transition-colors cursor-pointer shrink-0 ${act ? 'bg-slate-900 text-white font-semibold' : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 font-medium'}`;
      btn.innerHTML = `<span>${labels[f]}</span>${act ? `<span class="material-icons icon-xs">${this.sortDir === 'asc' ? 'arrow_upward' : 'arrow_downward'}</span>` : ''}`;
    });
  },
  renderCloudList() {
    const listEl = $('cloudPlansList'); if (!listEl) return;
    const kw = ($('cloudSearchInput')?.value || '').trim().toLowerCase();
    const filtered = this.cloudPlansCache.filter(it => !kw || String(it.name || it.cloudId).toLowerCase().includes(kw) || String(it.author || '').toLowerCase().includes(kw));
    const mul = this.sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      if (this.sortField === 'updatedAt') return String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')) * mul;
      if (this.sortField === 'nodesCount') return (((a.nodes || []).length) - ((b.nodes || []).length)) * mul;
      if (this.sortField === 'author') return String(a.author || '').localeCompare(String(b.author || ''), 'zh-Hant') * mul;
      return String(a.name || a.cloudId || '').localeCompare(String(b.name || b.cloudId || ''), 'zh-Hant') * mul;
    });
    if (!filtered.length) {
      listEl.innerHTML = `<div class="py-12 text-center text-slate-400">${this.cloudPlansCache.length ? '找不到符合關鍵字的雲端方案' : '雲端方案庫目前為空，可透過「儲存方案 → 存入雲端」上傳第一份提案'}</div>`;
      return;
    }
    listEl.innerHTML = filtered.map(it => {
      const sel = this.selectedCloudIds.includes(it.cloudId), opened = AppState.plans.some(p => p.cloudId === it.cloudId);
      const time = it.updatedAt ? new Date(it.updatedAt).toLocaleString('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      const meta = [`v${it.revision || 1}`, it.author ? `提案人：${it.author}` : '', `器材 ${(it.nodes || []).length} · 連線 ${(it.cables || []).length}`, time, opened ? '已開啟' : ''].filter(Boolean).join(' · ');
      return `
        <div data-cloud-id="${escAttr(it.cloudId)}" onclick="CloudService.loadCloudPlanIntoNewTab(this.dataset.cloudId)" title="點擊直接載入此方案"
          class="rounded-xl overflow-hidden flex items-stretch border transition-colors cursor-pointer ${sel ? 'bg-indigo-50/90 border-indigo-200 hover:bg-indigo-100/80' : 'bg-slate-50/90 border-slate-200/70 hover:bg-slate-100'}">
          <div class="min-w-0 flex-1 px-3.5 py-2.5">
            <div class="flex items-center gap-1.5">
              ${it.isLocked ? '<span class="material-icons icon-sm text-amber-500 shrink-0" title="已鎖定定案">lock</span>' : ''}
              <span class="font-bold text-slate-800 truncate">${esc(it.name || it.cloudId)}</span>
            </div>
            <div class="text-[11px] text-slate-500 mt-1 truncate">${esc(meta)}</div>
          </div>
          <label onclick="event.stopPropagation()" title="勾選以批次載入或刪除" class="w-12 shrink-0 flex items-center justify-center hover:bg-black/5 transition-colors cursor-pointer">
            <input type="checkbox" ${sel ? 'checked' : ''} data-cloud-id="${escAttr(it.cloudId)}" onchange="CloudService.toggleSelectCloudPlan(this.dataset.cloudId, event)" class="w-4 h-4 rounded accent-indigo-600 cursor-pointer">
          </label>
        </div>`;
    }).join('');
  },
  async fetchAndNormalizePlan(cloudId) {
    const { db, doc, getDoc } = FirestoreBridge;
    const snap = await getDoc(doc(db, 'plans', cloudId));
    return snap.exists() ? PlanManager.normalizePlan({ ...snap.data(), id: Utils.uid('plan'), cloudId: snap.id }) : null;
  },
  async loadSelectedCloudPlans() {
    if (!this.selectedCloudIds.length || !this.ensureReady()) return;
    const openMap = new Map(AppState.plans.filter(p => p.cloudId).map(p => [p.cloudId, p]));
    const alreadyOpen = [], fresh = [];
    this.selectedCloudIds.forEach(cid => (openMap.has(cid) ? alreadyOpen : fresh).push(cid));
    const slots = Math.max(0, Config.MAX_PLANS - AppState.plans.length);
    const allowed = fresh.slice(0, slots), deducted = fresh.slice(slots);
    if (deducted.length) {
      const drop = new Set(deducted);
      this.selectedCloudIds = this.selectedCloudIds.filter(id => !drop.has(id));
    }
    if (!allowed.length && !alreadyOpen.length) {
      this.renderCloudList(); this.updateCloudFooter();
      return UIController.showToast(`同時開啟方案已達上限 (${Config.MAX_PLANS} 個)，已倒扣 ${deducted.length} 份勾選項目`);
    }
    let lastId = null, loaded = 0;
    for (const cid of allowed) {
      try { const p = await this.fetchAndNormalizePlan(cid); if (p) { AppState.plans.push(p); lastId = p.id; loaded++; } }
      catch (err) { console.error(`載入雲端方案 ${cid} 失敗：`, err); }
    }
    if (!lastId && alreadyOpen.length) lastId = openMap.get(alreadyOpen.at(-1))?.id || null;
    this.selectedCloudIds = []; UIController.closeModal('cloudPlansModal');
    if (lastId) PlanManager.switchPlan(lastId, { fitView: true, resetLayers: true });
    else PlanManager.refreshWorkspace({ tabs: true, canvas: true, sidebar: true, layers: true, save: true, skipCloud: true });
    UIController.showToast(
      deducted.length ? `已載入 ${loaded} 份新方案（受上限 ${Config.MAX_PLANS} 分頁限制，倒扣 ${deducted.length} 份）`
      : loaded ? `已於新分頁載入 ${loaded} 份雲端方案`
      : '所選方案均已開啟，已切換至對應分頁'
    );
  },
  startHoldDelete(event) {
    event?.preventDefault();
    if (!this.selectedCloudIds.length || this.holdDeleteTimer) return;
    this.holdDeleteStart = performance.now();
    const bar = $('cloudDeleteHoldProgress'), lbl = $('cloudDeleteHoldLabel');
    const tick = now => {
      const el = now - this.holdDeleteStart, r = Math.min(1, el / this.HOLD_DELETE_MS);
      if (bar) bar.style.width = `${r * 100}%`;
      if (lbl) lbl.textContent = `持續按住 (${Math.max(.1, (this.HOLD_DELETE_MS - el) / 1000).toFixed(1)}s)`;
      if (r < 1) this.holdDeleteRaf = requestAnimationFrame(tick);
    };
    this.holdDeleteRaf = requestAnimationFrame(tick);
    this.holdDeleteTimer = setTimeout(() => { this.cancelHoldDelete(); this.deleteSelectedCloudPlans(); }, this.HOLD_DELETE_MS);
  },
  cancelHoldDelete() {
    clearTimeout(this.holdDeleteTimer); this.holdDeleteTimer = null;
    cancelAnimationFrame(this.holdDeleteRaf); this.holdDeleteRaf = null;
    const bar = $('cloudDeleteHoldProgress'); if (bar) bar.style.width = '0%';
    this.updateCloudFooter();
  },
  async deleteSelectedCloudPlans() {
    if (!this.selectedCloudIds.length || !this.ensureReady()) return;
    const { db, doc, deleteDoc } = FirestoreBridge;
    const cacheMap = new Map(this.cloudPlansCache.map(p => [p.cloudId, p]));
    let del = 0, locked = 0; const removed = new Set();
    for (const cid of [...this.selectedCloudIds]) {
      if (cacheMap.get(cid)?.isLocked) { locked++; continue; }
      try { await deleteDoc(doc(db, 'plans', cid)); removed.add(cid); del++; }
      catch (err) { console.error(`刪除雲端方案 ${cid} 失敗：`, err); }
    }
    if (removed.size) {
      this.cloudPlansCache = this.cloudPlansCache.filter(p => !removed.has(p.cloudId));
      this.selectedCloudIds = this.selectedCloudIds.filter(id => !removed.has(id));
      AppState.plans.forEach(p => { if (removed.has(p.cloudId)) p.cloudId = null; });
      PlanManager.renderPlanTabs();
    }
    this.renderCloudList(); this.updateCloudFooter();
    UIController.showToast(
      del && locked ? `已刪除 ${del} 份雲端方案（略過 ${locked} 份已鎖定定案）`
      : del ? `已從雲端刪除 ${del} 份方案`
      : locked ? '勾選的方案均已鎖定定案，無法刪除'
      : '刪除失敗，請確認連線或權限'
    );
  },
  async loadCloudPlanIntoNewTab(cloudId) {
    if (!cloudId) return;
    const existing = AppState.plans.find(p => p.cloudId === cloudId);
    if (existing) {
      if (!existing.nodes.length && !existing.zones.length && !existing.notes.length && FirestoreBridge?.ready) {
        try { const ref = await this.fetchAndNormalizePlan(cloudId); if (ref) Object.assign(existing, ref, { id: existing.id }); } catch {}
      }
      UIController.closeModal('cloudPlansModal');
      PlanManager.switchPlan(existing.id, { fitView: true, resetLayers: true });
      return UIController.showToast(`已切換至開啟中的分頁：${existing.name}`);
    }
    if (!PlanManager.canOpenMorePlans() || !this.ensureReady()) return;
    try {
      const p = await this.fetchAndNormalizePlan(cloudId);
      if (!p) return UIController.showToast('找不到該雲端方案（可能已被移除）');
      AppState.plans.push(p); UIController.closeModal('cloudPlansModal');
      PlanManager.switchPlan(p.id, { fitView: true, resetLayers: true });
      UIController.showToast(`已於新分頁載入雲端方案：${p.name}`);
    } catch (err) { console.error('載入雲端方案失敗：', err); UIController.showToast('載入雲端方案失敗'); }
  },
  async saveCurrentPlanToCloud(forceOverwrite = false) {
    if (!this.ensureReady()) return;
    const plan = PlanManager.getCurrentPlan();
    if (!plan) return;
    if (plan.isLocked) return UIController.showToast('此方案已鎖定定案，不可覆蓋');
    const targetId = this.sanitizeDocId(plan.name), oldId = plan.cloudId;
    const { db, doc, getDoc, setDoc, deleteDoc } = FirestoreBridge;
    try {
      PlanManager.setAutoSaveIndicator('雲端儲存中...', true);
      const ref = doc(db, 'plans', targetId), snap = await getDoc(ref);
      if (snap.exists() && !forceOverwrite) {
        const remote = snap.data();
        if (remote.isLocked) { PlanManager.setAutoSaveIndicator('本機已自動儲存', false); return UIController.showToast(`雲端同名方案「${targetId}」已鎖定定案，請更換名稱儲存`); }
        const diffDoc = oldId !== targetId;
        if (diffDoc || Number(remote.revision || 0) > Number(plan.revision || 0)) {
          this.pendingConflict = { planId: plan.id, targetDocId: targetId, remoteRev: remote.revision || 1 };
          $('cloudConflictMessage').textContent = diffDoc
            ? `雲端已存在同名檔案「${targetId}」（v${remote.revision || 1}）。您要另存為新名稱，還是直接覆蓋？`
            : `雲端檔案「${targetId}」已被更新至 v${remote.revision || 1}（目前本機為 v${plan.revision || 0}）。直接儲存會覆蓋夥伴修改。`;
          PlanManager.setAutoSaveIndicator('待確認衝突', false);
          return UIController.openModal('cloudConflictModal');
        }
      }
      plan.revision = (snap.exists() ? Number(snap.data().revision || 0) : Number(plan.revision || 0)) + 1;
      await setDoc(ref, this.sanitizePlanPayload(plan));
      if (oldId && oldId !== targetId) { try { await deleteDoc(doc(db, 'plans', oldId)); } catch {} }
      plan.cloudId = targetId;
      PlanManager.renderPlanTabs(); PlanManager.saveToStorage(true);
      PlanManager.setAutoSaveIndicator('雲端已自動儲存', false);
      UIController.showToast(`已存入雲端：${targetId} (v${plan.revision})`);
    } catch (err) {
      console.error('雲端存檔失敗：', err);
      PlanManager.setAutoSaveIndicator('雲端存檔失敗', false);
      UIController.showToast(`雲端存檔失敗：${err.message || '請檢查 Firestore 規則'}`);
    }
  },
  async resolveConflict(action) {
    UIController.closeModal('cloudConflictModal');
    const info = this.pendingConflict; this.pendingConflict = null;
    const plan = info && AppState.plans.find(p => p.id === info.planId);
    if (!plan) return;
    if (action === 'overwrite') return this.saveCurrentPlanToCloud(true);
    if (action === 'saveAsNew') {
      let n = 1, name = `${plan.name} (副本)`;
      const ids = new Set(this.cloudPlansCache.map(c => c.cloudId));
      while (ids.has(this.sanitizeDocId(name))) name = `${plan.name} (副本 ${++n})`;
      Object.assign(plan, { name, cloudId: null, revision: 0 });
      PlanManager.renderPlanTabs();
      await this.saveCurrentPlanToCloud(true);
    }
  },
  async autoSavePlan(plan) {
    if (!this.ensureReady() || !plan?.cloudId || plan.isLocked) return;
    try {
      const { db, doc, setDoc } = FirestoreBridge;
      plan.revision = (Number(plan.revision) || 0) + 1;
      await setDoc(doc(db, 'plans', plan.cloudId), this.sanitizePlanPayload(plan));
      PlanManager.saveToStorage(true); PlanManager.setAutoSaveIndicator('雲端已自動儲存', false);
    } catch (err) {
      console.warn('背景自動儲存至雲端失敗：', err);
      PlanManager.setAutoSaveIndicator('本機已存 (雲端待同步)', false);
    }
  },
  checkUrlPlanParam() {
    const id = new URLSearchParams(window.location.search).get('plan');
    if (id) this.onFirestoreReady(() => this.loadCloudPlanIntoNewTab(id));
  },
  initCustomEquipmentSync() { this.onFirestoreReady(() => this.fetchCustomEquipment(false)); },
  normalizeCustomEquip(id, d = {}) {
    return {
      customKey: id, rowNumber: null, isCustom: true,
      item: String(d.item || d.alias || '額外器材'), alias: String(d.alias || d.item || '額外器材'),
      category: String(d.category || '音控'), location: String(d.location || '規劃新增'),
      status: String(d.status || '儲備'), note: String(d.note || '自訂規劃器材'),
      iconHtml: String(d.iconHtml || '<span class="material-icons">devices</span>'),
      model: String(d.model || ''), manualUrl: String(d.manualUrl || ''), extraInfo: String(d.extraInfo || ''),
      createdAt: String(d.createdAt || '')
    };
  },
  async fetchCustomEquipment(showToast = false) {
    if (!FirestoreBridge?.ready) { if (showToast) UIController.showToast('Firebase 尚在初始化或連線失敗，暫顯示本機快取'); return; }
    try {
      const { db, collection, getDocs } = FirestoreBridge, items = [];
      (await getDocs(collection(db, this.CUSTOM_COLLECTION))).forEach(s => items.push(this.normalizeCustomEquip(s.id, s.data())));
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      AppState.customCatalog = items; PlanManager.saveToStorage(true);
      SidebarController.render(); LayerController.render();
      if (showToast) UIController.showToast(`已同步雲端額外器材口袋（共 ${items.length} 項）`);
    } catch (err) { console.error('讀取雲端額外器材失敗：', err); if (showToast) UIController.showToast('讀取雲端額外器材失敗，維持本機快取'); }
  },
  async saveCustomEquipment(item) {
    if (!FirestoreBridge?.ready) return false;
    try {
      const { db, doc, setDoc } = FirestoreBridge;
      const base = this.normalizeCustomEquip(String(item.customKey), item);
      await setDoc(doc(db, this.CUSTOM_COLLECTION, base.customKey), { ...base, createdAt: base.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() });
      return true;
    } catch (err) { console.error('儲存額外器材失敗：', err); return false; }
  },
  async deleteCustomEquipment(customKey) {
    if (!this.ensureReady() || !customKey) return false;
    try { await FirestoreBridge.deleteDoc(FirestoreBridge.doc(FirestoreBridge.db, this.CUSTOM_COLLECTION, customKey)); return true; }
    catch (err) { console.error('註銷雲端額外器材失敗：', err); UIController.showToast(`雲端註銷失敗：${err.message || '請檢查 Firestore 規則'}`); return false; }
  }
};
