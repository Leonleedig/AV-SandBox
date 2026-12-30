/* ============================================================================
 * [3. DOMAIN] 三維接端引擎、器材接端建檔服務與多方案管理／匯出
 * ============================================================================ */
import { FirestoreBridge } from './firebase.js';
import { $, esc, escAttr, Utils, EventBus, Config, SignalRegistry, AppState } from './core.js';
import { SignalService, CloudService } from './services.js';
import { CanvasController } from './canvas.js';
import { SidebarController, LayerController, InspectorController, UIController } from './ui.js';
import { HistoryManager } from './history.js';

export const PortEngine = {
  getNodePortStates(node, cables = []) {
    const spec = DeviceSpecService.getNodeSpec(node);
    if (!spec?.ports?.length) return { hasSpec: false, ports: [] };
    const list = spec.ports.map((p, idx) => ({ ...p, idx, used: 0, remaining: p.count === null ? Infinity : Math.max(0, Number(p.count) || 0) }));
    for (const c of cables) {
      const isFrom = c.from === node.id, isTo = c.to === node.id;
      if (!isFrom && !isTo) continue;
      const dirs = isFrom ? ['out', 'bi'] : ['in', 'bi'];
      const cands = list.filter(p => p.root === c.root && dirs.includes(p.dir) && p.count !== 0 && p.remaining > 0);
      const m = cands.find(p => p.branch === c.branch) || cands.find(p => p.branch === null) || cands[0];
      if (m) { m.used++; if (m.count !== null) m.remaining = Math.max(0, m.count - m.used); }
    }
    return { hasSpec: true, ports: list };
  },
  getAvailableSourceOptions(node, cables = []) {
    const st = this.getNodePortStates(node, cables);
    if (!st.hasSpec) {
      return {
        hasSpec: false,
        groups: SignalRegistry.getActiveRoots().map(([rk, r]) => ({
          rootKey: rk, label: r.label, color: r.color, order: r.order ?? 99,
          branches: [{ branchKey: '', label: '通用', remaining: Infinity }, ...SignalRegistry.getActiveBranches(rk).map(([bk, b]) => ({ branchKey: bk, label: b.label, remaining: Infinity }))]
        }))
      };
    }
    const rootMap = new Map();
    for (const p of st.ports) {
      if (p.count === 0 || (p.dir !== 'out' && p.dir !== 'bi')) continue;
      const r = SignalRegistry.getRoot(p.root), vis = SignalRegistry.resolveVisual(p.root, null);
      let g = rootMap.get(p.root);
      if (!g) { g = { rootKey: p.root, label: vis.rootLabel, color: vis.color, order: r ? (r.order ?? 99) : 999, branchMap: new Map() }; rootMap.set(p.root, g); }
      const bk = p.branch || '', b = p.branch ? SignalRegistry.getBranch(p.root, p.branch) : null;
      const e = g.branchMap.get(bk) || { branchKey: bk, label: b ? b.label : (p.branch || '通用'), order: b ? (b.order ?? 99) : -1, remaining: 0 };
      e.remaining = (e.remaining === Infinity || p.remaining === Infinity) ? Infinity : e.remaining + p.remaining;
      g.branchMap.set(bk, e);
    }
    return {
      hasSpec: true,
      groups: [...rootMap.values()].sort((a, b) => a.order - b.order)
        .map(g => ({ rootKey: g.rootKey, label: g.label, color: g.color, branches: [...g.branchMap.values()].filter(b => b.remaining > 0).sort((a, b) => a.order - b.order) }))
        .filter(g => g.branches.length > 0)
    };
  },
  evaluateTarget(fromNode, targetNode, rk, srcBk, cables = []) {
    if (!targetNode || fromNode?.id === targetNode.id) return { status: 'block', isFull: false, adapterNote: '', isBi: false };
    const fromSt = fromNode ? this.getNodePortStates(fromNode, cables) : { hasSpec: false, ports: [] };
    const srcM = fromSt.hasSpec ? fromSt.ports.find(p => p.root === rk && (p.dir === 'out' || p.dir === 'bi') && p.count !== 0 && p.remaining > 0 && (!srcBk || !p.branch || p.branch === srcBk)) : null;
    const tgtSt = this.getNodePortStates(targetNode, cables);
    if (!tgtSt.hasSpec) return { status: 'ok', isFull: false, adapterNote: '', isBi: Boolean(srcM?.dir === 'bi') };
    const rx = tgtSt.ports.filter(p => p.root === rk && (p.dir === 'in' || p.dir === 'bi') && p.count !== 0);
    if (!rx.length) return { status: 'block', isFull: false, adapterNote: '', isBi: false };
    const avail = rx.filter(p => p.remaining > 0);
    if (!avail.length) return { status: 'block', isFull: true, adapterNote: '', isBi: false };
    const exact = avail.find(p => !srcBk || !p.branch || p.branch === srcBk);
    const pick = exact || avail[0];
    const isBi = Boolean((srcM?.dir === 'bi' && pick.dir === 'bi') || (!fromSt.hasSpec && pick.dir === 'bi'));
    if (exact) return { status: 'ok', isFull: false, adapterNote: '', isBi };
    const fL = SignalRegistry.getBranch(rk, srcBk)?.label || srcBk, tL = SignalRegistry.getBranch(rk, pick.branch)?.label || pick.branch;
    return { status: 'warn', isFull: false, adapterNote: `需轉接 (${fL} → ${tL})`, isBi };
  },
  isNodeRootInputFull(node, rk, cables = []) {
    if (!node || !rk) return false;
    const st = this.getNodePortStates(node, cables);
    if (!st.hasSpec) return false;
    const rx = st.ports.filter(p => p.root === rk && (p.dir === 'in' || p.dir === 'bi') && p.count !== 0);
    return rx.length > 0 && rx.every(p => p.remaining === 0);
  }
};

export const DeviceSpecService = {
  COLLECTION_NAME: 'device_specs', SCHEMA_VERSION: 1, ADD_NEW: '__ADD_NEW__', GENERIC: '__GENERIC__',
  DIR_TEXT: { in: '輸入', out: '輸出', bi: '雙向' },
  isEditing: false, activeNodeId: null, inlineAddMode: null, inlineColor: '#d97706',
  collapsedGroups: new Set(),
  draft: { dir: '', root: '', branch: '', qty: 1 },

  initSync() { CloudService.onFirestoreReady(() => this.loadAll()); },
  resolveSpecIdentity(node) {
    const rawModel = String(node?.model || '').trim(), rawItem = String(node?.item || node?.alias || '未命名器材').trim();
    const displayName = (rawModel || rawItem).slice(0, 120);
    const specKey = displayName.toUpperCase().replace(/[\/\\#?\[\]]+/g, '_').replace(/\s+/g, '_').replace(/^\.+|\.+$/g, '').slice(0, 120) || 'UNKNOWN_DEVICE';
    return { specKey, displayName, isByModel: Boolean(rawModel) };
  },
  getNodeSpec(node) { return node ? (AppState.deviceSpecsMap[this.resolveSpecIdentity(node).specKey] || null) : null; },
  normalizeStoredPort(p) {
    if (!p || typeof p !== 'object') return null;
    return {
      root: String(p.root || p.domain || 'audio'),
      branch: p.branch !== undefined ? (p.branch ? String(p.branch) : null) : SignalRegistry.migrateLegacyBranchKey(p.sub),
      dir: ['in', 'out', 'bi'].includes(p.dir) ? p.dir : 'in',
      count: (p.count === null || p.count === undefined) ? null : Math.max(0, Math.min(99, parseInt(p.count, 10) || 0))
    };
  },
  async loadAll() {
    if (!FirestoreBridge?.ready) return;
    try {
      const { db, collection, getDocs } = FirestoreBridge, next = {};
      (await getDocs(collection(db, this.COLLECTION_NAME))).forEach(s => {
        const d = s.data();
        if (Array.isArray(d?.ports)) {
          next[s.id] = {
            schemaVersion: Number(d.schemaVersion) || 1, specKey: s.id,
            displayName: String(d.displayName || d.model || s.id),
            ports: d.ports.map(p => this.normalizeStoredPort(p)).filter(Boolean),
            updatedAt: String(d.updatedAt || '')
          };
        }
      });
      AppState.deviceSpecsMap = next;
      EventBus.emit('specs:updated');
    } catch (err) { console.error('[DeviceSpecService] 讀取失敗：', err); }
  },
  async saveSpec(specKey, displayName, ports) {
    const key = String(specKey || '').trim().slice(0, 120) || 'UNKNOWN_DEVICE';
    const name = String(displayName || key).trim().slice(0, 120) || key;
    const payload = {
      schemaVersion: this.SCHEMA_VERSION, specKey: key, displayName: name,
      ports: (Array.isArray(ports) ? ports : []).slice(0, 50).map(p => ({
        root: String(p.root), branch: p.branch ? String(p.branch) : null, dir: String(p.dir),
        count: p.count === null ? null : Math.max(0, Math.min(99, parseInt(p.count, 10) || 0))
      })),
      updatedAt: new Date().toISOString()
    };
    AppState.deviceSpecsMap[key] = payload;
    EventBus.emit('specs:updated');
    if (!FirestoreBridge?.ready) return UIController.showToast('本機已暫存規格（尚未連線 Firestore）');
    try {
      await FirestoreBridge.setDoc(FirestoreBridge.doc(FirestoreBridge.db, this.COLLECTION_NAME, key), payload);
      UIController.showToast(`已儲存「${name}」接端規格至雲端`);
    } catch (err) {
      console.error('[DeviceSpecService] 寫入失敗：', err?.code || 'unknown', err, payload);
      const isPerm = err?.code === 'permission-denied' || String(err?.message || '').includes('Missing or insufficient permissions');
      UIController.showToast(isPerm ? '雲端權限遭拒：請確認 Firestore device_specs 安全規則已發布並允許寫入' : '雲端儲存規格失敗，請檢查網路與 Firestore 安全規則');
    }
  },
  resetEditorState(nodeId = null) {
    this.isEditing = false; this.inlineAddMode = null;
    this.draft = { dir: '', root: '', branch: '', qty: 1 }; this.activeNodeId = nodeId;
  },
  togglePortGroup(key) {
    this.collapsedGroups.has(key) ? this.collapsedGroups.delete(key) : this.collapsedGroups.add(key);
    this.refreshInspectorSection();
  },
  renderInspectorSection(node) {
    const plan = PlanManager.getCurrentPlan(), { specKey, displayName, isByModel } = this.resolveSpecIdentity(node);
    const st = PortEngine.getNodePortStates(node, plan?.cables || []), ports = st.ports;
    const safeKey = escAttr(specKey), safeName = escAttr(displayName);
    if (this.draft.root && !SignalRegistry.getRoot(this.draft.root)) { this.draft.root = ''; this.draft.branch = ''; }
    const roots = SignalRegistry.getActiveRoots(), branches = this.draft.root ? SignalRegistry.getActiveBranches(this.draft.root) : [];
    const qtyDisplay = this.draft.qty === null ? '∞' : String(this.draft.qty);

    const groups = [
      { key: 'port_in', label: '輸入', items: ports.filter(p => p.dir === 'in') },
      { key: 'port_out', label: '輸出', items: ports.filter(p => p.dir === 'out') },
      { key: 'port_bi', label: '雙向', items: ports.filter(p => p.dir === 'bi') }
    ].filter(g => g.items.length > 0);

    const listHtml = !ports.length
      ? `<div class="py-2 text-[11px] text-slate-400">尚未登記（假設全字典選項皆可用）</div>`
      : groups.map(g => {
          const collapsed = this.collapsedGroups.has(g.key);
          const rowsHtml = g.items.map(p => {
            const vis = SignalRegistry.resolveVisual(p.root, p.branch), isZero = p.count === 0, isFull = p.count !== null && p.count > 0 && p.remaining === 0;
            const cnt = p.count === null ? '∞' : (isZero ? '0（無此接端）' : `餘 ${p.remaining}/${p.count}`);
            return `<div style="background-color:${vis.color};"
              class="px-2.5 py-1.5 rounded-lg text-white flex items-center gap-1.5 text-[11px] shadow-2xs ${isZero ? 'opacity-50' : ''}">
              <span class="font-semibold text-white truncate">${esc(vis.rootLabel)}</span>
              <span class="text-white/60 shrink-0">·</span>
              <span class="text-white/90 truncate">${esc(vis.branchLabel || '通用')}</span>
              <span class="ml-auto font-mono shrink-0 ${isFull ? 'bg-black/25 px-1.5 py-0.5 rounded text-white font-bold' : 'text-white/90'}">${cnt}</span>
              ${this.isEditing ? `<button type="button" onclick="DeviceSpecService.removePort('${safeKey}','${safeName}',${p.idx})" title="移除此接端" class="w-5 h-5 rounded-md text-white/80 hover:bg-white/20 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"><span class="material-icons icon-xs">close</span></button>` : ''}
            </div>`;
          }).join('');
          return `<div class="space-y-1">
            <button type="button" onclick="DeviceSpecService.togglePortGroup('${g.key}')" class="w-full flex items-center gap-1 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">
              <span class="material-icons icon-sm transition-transform ${collapsed ? '-rotate-90' : ''}">expand_more</span>
              <span>${g.label}</span>
              <span class="text-[10px] font-mono text-slate-400">(${g.items.length})</span>
            </button>
            ${collapsed ? '' : `<div class="space-y-1.5">${rowsHtml}</div>`}
          </div>`;
        }).join('');

    let editorHtml = '';
    if (this.isEditing) {
      const isRootAdd = this.inlineAddMode === 'root', isBranchAdd = this.inlineAddMode === 'branch';
      const topControls = (isRootAdd || isBranchAdd) ? `
        <div class="flex items-center gap-1.5 p-1.5 rounded-xl bg-indigo-50 border border-indigo-300">
          ${isRootAdd ? `<input type="color" id="inlineRootColor" value="${this.inlineColor}" title="代表色" class="w-7 h-7 rounded-lg border border-slate-300 bg-white cursor-pointer shrink-0 p-0.5" />` : ''}
          <input type="text" id="${isRootAdd ? 'inlineRootInput' : 'inlineBranchInput'}" placeholder="${isRootAdd ? '輸入新訊號' : '輸入新格式'}"
            onkeydown="DeviceSpecService.handleInlineKeydown(event,'${this.inlineAddMode}')"
            class="flex-1 min-w-0 px-2 py-1 rounded-lg border border-indigo-200 bg-white text-xs text-slate-800 focus:outline-none" />
          <button type="button" onclick="DeviceSpecService.commitInline('${this.inlineAddMode}')" title="納入字典（不套用至本器材）" class="w-7 h-7 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shrink-0 cursor-pointer"><span class="material-icons icon-sm">check</span></button>
          <button type="button" onclick="DeviceSpecService.cancelInlineAdd()" title="取消" class="w-7 h-7 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-500 flex items-center justify-center shrink-0 cursor-pointer"><span class="material-icons icon-sm">close</span></button>
        </div>` : `
        <div class="grid grid-cols-3 gap-1.5">
          <select id="specSelDir" aria-label="方向" onchange="DeviceSpecService.onDirChange(this.value)" class="w-full px-1.5 py-1.5 rounded-xl border border-slate-300 bg-white text-[11px] font-medium focus:outline-none focus:border-slate-500 cursor-pointer ${this.draft.dir ? 'text-slate-800' : 'text-slate-400'}">
            <option value="">方向</option><option value="in" ${this.draft.dir === 'in' ? 'selected' : ''}>輸入</option><option value="out" ${this.draft.dir === 'out' ? 'selected' : ''}>輸出</option><option value="bi" ${this.draft.dir === 'bi' ? 'selected' : ''}>雙向</option>
          </select>
          <select id="specSelRoot" aria-label="訊號" onchange="DeviceSpecService.onRootChange(this.value)" class="w-full px-1.5 py-1.5 rounded-xl border border-slate-300 bg-white text-[11px] font-medium focus:outline-none focus:border-slate-500 cursor-pointer ${this.draft.root ? 'text-slate-800' : 'text-slate-400'}">
            <option value="">訊號</option>${roots.map(([k, r]) => `<option value="${escAttr(k)}" ${this.draft.root === k ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}<option value="${this.ADD_NEW}">＋ 新增...</option>
          </select>
          <select id="specSelBranch" aria-label="格式" ${!this.draft.root ? 'disabled' : ''} onchange="DeviceSpecService.onBranchChange(this.value)" class="w-full px-1.5 py-1.5 rounded-xl border border-slate-300 bg-white text-[11px] font-medium focus:outline-none focus:border-slate-500 cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 ${this.draft.branch ? 'text-slate-800' : 'text-slate-400'}">
            <option value="">格式</option>${this.draft.root ? `<option value="${this.GENERIC}" ${this.draft.branch === this.GENERIC ? 'selected' : ''}>通用</option>${branches.map(([k, b]) => `<option value="${escAttr(k)}" ${this.draft.branch === k ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}<option value="${this.ADD_NEW}">＋ 新增...</option>` : ''}
          </select>
        </div>`;
      editorHtml = `
        <div class="pt-3 mt-2 border-t border-dashed border-slate-200 space-y-2.5">
          <div class="text-[10px] text-slate-400 truncate" title="同機種共用此份雲端接端規格">共用鍵值：${isByModel ? '型號' : '本名'} · ${esc(displayName)}</div>
          ${topControls}
          <div class="flex items-center gap-2">
            <div class="inline-flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden shrink-0" title="最下為 ∞（不限），往上依序為 0（無此接端）、1、2...">
              <button type="button" onclick="DeviceSpecService.stepQty(-1)" ${this.draft.qty === null ? 'disabled' : ''} class="w-7 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"><span class="material-icons icon-sm">remove</span></button>
              <span id="specQtyDisplay" class="w-9 text-center text-xs font-mono font-bold text-slate-900 select-none">${qtyDisplay}</span>
              <button type="button" onclick="DeviceSpecService.stepQty(1)" class="w-7 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"><span class="material-icons icon-sm">add</span></button>
            </div>
            <button type="button" onclick="DeviceSpecService.commitAddPort('${safeKey}','${safeName}')" ${this.inlineAddMode ? 'disabled' : ''} class="flex-1 h-8 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"><span class="material-icons icon-sm">add</span><span>加入</span></button>
          </div>
        </div>`;
    }

    const btnCls = this.isEditing
      ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-medium transition-colors cursor-pointer shrink-0'
      : 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-600 transition-colors cursor-pointer shrink-0';

    return `
      <section id="inspectorPortSpecSection" class="${this.isEditing ? '' : 'pt-3 border-t border-slate-100 '}space-y-2">
        <header class="flex items-center gap-1.5">
          <span class="font-semibold text-slate-600 shrink-0">接端性能</span>
          <span class="mr-auto text-[11px] truncate ${st.hasSpec ? 'font-medium text-emerald-600' : 'text-slate-400'}">${st.hasSpec ? `${ports.length} 組設定` : '未建檔（自由）'}</span>
          <button type="button" onclick="DeviceSpecService.toggleEditor()" class="${btnCls}">
            <span class="material-icons" style="font-size:13px;">${this.isEditing ? 'check' : 'tune'}</span><span>${this.isEditing ? '完成' : '設定'}</span>
          </button>
        </header>
        <div class="space-y-2">${listHtml}</div>
        ${editorHtml}
      </section>`;
  },
  toggleEditor() {
    this.isEditing = !this.isEditing;
    this.inlineAddMode = null;
    InspectorController.syncSpecEditMode(this.isEditing);
    this.refreshInspectorSection();
  },
  onDirChange(v) { this.draft.dir = v; this.refreshInspectorSection(); },
  onRootChange(v) {
    if (v === this.ADD_NEW) { this.inlineAddMode = 'root'; this.inlineColor = SignalRegistry.pickNextColor(); this.refreshInspectorSection(); setTimeout(() => $('inlineRootInput')?.focus(), 20); return; }
    this.draft.root = v; this.draft.branch = ''; this.inlineAddMode = null; this.refreshInspectorSection();
  },
  onBranchChange(v) {
    if (v === this.ADD_NEW) { this.inlineAddMode = 'branch'; this.refreshInspectorSection(); setTimeout(() => $('inlineBranchInput')?.focus(), 20); return; }
    this.draft.branch = v; this.refreshInspectorSection();
  },
  handleInlineKeydown(e, mode) {
    if (e.key === 'Enter') { e.preventDefault(); this.commitInline(mode); }
    else if (e.key === 'Escape') { e.preventDefault(); this.cancelInlineAdd(); }
  },
  async commitInline(mode) {
    const isRoot = mode === 'root';
    const label = $(isRoot ? 'inlineRootInput' : 'inlineBranchInput')?.value;
    if (!String(label || '').trim()) return UIController.showToast(isRoot ? '請輸入新訊號名稱' : '請輸入新格式名稱');
    try {
      const res = isRoot
        ? await SignalService.addRoot({ label, color: $('inlineRootColor')?.value })
        : await SignalService.addBranch(this.draft.root, { label });
      if (isRoot) { this.draft.root = res.key; this.draft.branch = ''; } else this.draft.branch = res.key;
      this.inlineAddMode = null; this.refreshInspectorSection();
      UIController.showToast(res.duplicated ? `${isRoot ? '訊號' : '格式'}已存在，已自動選取` : '已納入雲端字典（未套用至本器材）');
    } catch (err) { UIController.showToast(err.message || '新增失敗'); }
  },
  cancelInlineAdd() { this.inlineAddMode = null; this.refreshInspectorSection(); },
  stepQty(d) {
    this.draft.qty = d < 0 ? (this.draft.qty === null ? null : (this.draft.qty === 0 ? null : this.draft.qty - 1)) : (this.draft.qty === null ? 0 : Math.min(99, this.draft.qty + 1));
    this.refreshInspectorSection();
  },
  async commitAddPort(specKey, displayName) {
    if (!this.draft.dir || !this.draft.root) return UIController.showToast('請先選擇「方向」與「訊號」');
    const branch = (!this.draft.branch || this.draft.branch === this.GENERIC) ? null : this.draft.branch, count = this.draft.qty;
    const ports = structuredClone(AppState.deviceSpecsMap[specKey]?.ports || []);
    const exist = ports.find(p => p.dir === this.draft.dir && p.root === this.draft.root && (p.branch || null) === branch);
    if (exist) exist.count = count === 0 ? 0 : ((exist.count === null || count === null) ? null : Math.min(99, exist.count + count));
    else { if (ports.length >= 50) return UIController.showToast('單一機種最多登記 50 組接端'); ports.push({ root: this.draft.root, branch, dir: this.draft.dir, count }); }
    await this.saveSpec(specKey, displayName, ports);
    this.refreshInspectorSection();
  },
  async removePort(specKey, displayName, index) {
    const ports = structuredClone(AppState.deviceSpecsMap[specKey]?.ports || []);
    ports.splice(index, 1);
    await this.saveSpec(specKey, displayName, ports);
    this.refreshInspectorSection();
  },
  refreshInspectorSection() {
    const node = PlanManager.getCurrentPlan()?.nodes.find(n => n.id === this.activeNodeId), el = $('inspectorPortSpecSection');
    if (node && el) el.outerHTML = this.renderInspectorSection(node);
  }
};

export const PlanManager = {
  cloudAutoSaveTimer: null,
  createEmptyPlanObj: (name = '新配置方案', author = '') => ({
    id: Utils.uid('plan'), name, author, schemaVersion: 2, cloudId: null, revision: 0, isLocked: false,
    updatedAt: new Date().toISOString(), nodes: [], cables: [], zones: [], notes: []
  }),
  getCurrentPlan: () => AppState.plans.find(p => p.id === AppState.currentPlanId) || AppState.plans[0],
  refreshWorkspace({ tabs = false, canvas = true, sidebar = true, layers = true, save = true, skipCloud = false } = {}) {
    if (tabs) this.renderPlanTabs();
    if (canvas) CanvasController.renderAll();
    if (sidebar) SidebarController.render();
    if (layers) LayerController.render();
    if (save) this.saveToStorage(skipCloud);
  },
  init() {
    try {
      const d = JSON.parse(localStorage.getItem(Config.STORAGE_KEY) || 'null');
      if (d?.plans?.length) {
        AppState.plans = d.plans.slice(0, Config.MAX_PLANS).map(p => this.normalizePlan(p));
        AppState.currentPlanId = AppState.plans.some(p => p.id === d.currentPlanId) ? d.currentPlanId : AppState.plans[0].id;
      }
      if (Array.isArray(d?.customCatalog)) AppState.customCatalog = d.customCatalog;
    } catch (e) { console.warn('讀取本機方案失敗：', e); }
    if (!AppState.plans.length) {
      const p = this.createEmptyPlanObj('方案 A：空白規劃畫布');
      AppState.plans = [p]; AppState.currentPlanId = p.id;
    }
    this.refreshWorkspace({ tabs: true, canvas: true, sidebar: true, layers: true, save: false });
    this.setAutoSaveIndicator(this.getCurrentPlan()?.cloudId ? '雲端已自動儲存' : '本機已自動儲存', false);
    HistoryManager.syncButtons();
  },
  normalizePlan(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const arr = v => Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []);
    const num = (v, fb) => (Number.isFinite(+v) ? Math.round(+v) : fb);
    return {
      id: s.id || Utils.uid('plan'), name: String(s.name || '未命名方案').trim() || '未命名方案',
      author: String(s.author || ''), schemaVersion: Number(s.schemaVersion) || 2,
      cloudId: s.cloudId || null, revision: Number(s.revision) || 0, isLocked: Boolean(s.isLocked),
      updatedAt: s.updatedAt || new Date().toISOString(),
      nodes: arr(s.nodes).filter(Boolean).map((n, i) => ({
        id: String(n.id || Utils.uid(`node_${i}`)), sourceKey: n.sourceKey != null ? String(n.sourceKey) : null,
        isCustom: Boolean(n.isCustom || String(n.sourceKey || '').startsWith('custom_')),
        alias: String(n.alias || n.item || '未命名器材'), item: String(n.item || n.alias || '未命名器材'),
        category: String(n.category || '未分類').trim() || '未分類', location: String(n.location || ''),
        status: String(n.status || '正常'), model: String(n.model || ''), manualUrl: String(n.manualUrl || ''),
        note: String(n.note || ''), iconHtml: String(n.iconHtml || '<span class="material-icons">devices</span>'),
        x: num(n.x, 240 + (i % 5) * 110), y: num(n.y, 180 + Math.floor(i / 5) * 110)
      })),
      cables: arr(s.cables).filter(c => c?.from && c?.to).map((c, i) => {
        const m = c.root ? { root: String(c.root), branch: c.branch ? String(c.branch) : null } : SignalRegistry.migrateLegacyCableType(c.type);
        return {
          id: String(c.id || Utils.uid(`cable_${i}`)), from: String(c.from), to: String(c.to),
          root: m.root, branch: m.branch, note: String(c.note || ''),
          startAngle: typeof c.startAngle === 'number' && Number.isFinite(c.startAngle) ? c.startAngle : null,
          endAngle: typeof c.endAngle === 'number' && Number.isFinite(c.endAngle) ? c.endAngle : null,
          isBi: Boolean(c.isBi), compatStatus: c.compatStatus === 'warn' ? 'warn' : 'ok',
          waypoints: Utils.sanitizeWaypoints(c.waypoints)
        };
      }),
      zones: arr(s.zones).filter(Boolean).map((z, i) => ({ id: String(z.id || Utils.uid(`zone_${i}`)), label: String(z.label || '場地區域'), x: num(z.x, 120 + i * 40), y: num(z.y, 120 + i * 40), w: Math.max(120, num(z.w, 240)), h: Math.max(90, num(z.h, 160)) })),
      notes: arr(s.notes).filter(Boolean).map((nt, i) => ({ id: String(nt.id || Utils.uid(`note_${i}`)), title: String(nt.title ?? '討論便利貼'), text: String(nt.text || ''), collapsed: Boolean(nt.collapsed), x: num(nt.x, 200 + i * 30), y: num(nt.y, 200 + i * 30) }))
    };
  },
  setAutoSaveIndicator: (text, pending = false) => UIController.setUnifiedSaveStatus(text, pending),
  saveToStorage(skipCloud = false) {
    const plan = this.getCurrentPlan();
    if (plan) plan.updatedAt = new Date().toISOString();
    try { localStorage.setItem(Config.STORAGE_KEY, JSON.stringify({ plans: AppState.plans, currentPlanId: AppState.currentPlanId, customCatalog: AppState.customCatalog })); }
    catch (e) { console.warn('寫入 localStorage 失敗：', e); }
    if (!skipCloud && plan?.cloudId && !plan.isLocked && FirestoreBridge?.ready) {
      this.setAutoSaveIndicator('雲端儲存中...', true);
      clearTimeout(this.cloudAutoSaveTimer);
      const pid = plan.id;
      this.cloudAutoSaveTimer = setTimeout(() => {
        const target = AppState.plans.find(p => p.id === pid);
        if (target?.cloudId && !target.isLocked) CloudService.autoSavePlan(target);
      }, 1500);
    } else this.setAutoSaveIndicator(plan?.cloudId ? (plan.isLocked ? '定案已鎖定' : '雲端已自動儲存') : '本機已自動儲存', false);
  },
  canOpenMorePlans() {
    if (AppState.plans.length < Config.MAX_PLANS) return true;
    UIController.showToast(`同時開啟方案已達上限 (${Config.MAX_PLANS} 個)，請先關閉舊分頁`);
    return false;
  },
  createNewPlan() {
    if (!this.canOpenMorePlans()) return;
    const used = new Set(AppState.plans.map(p => p.name)), tag = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[AppState.plans.length] || (AppState.plans.length + 1);
    let name = `方案 ${tag}：空白規劃畫布`, n = 1;
    while (used.has(name)) name = `方案 ${tag} (${++n})`;
    const p = this.createEmptyPlanObj(name);
    AppState.plans.push(p);
    this.switchPlan(p.id, { fitView: false });
    UIController.showToast(`已建立新分頁：${p.name}`);
  },
  duplicateCurrentPlan() {
    UIController.closeAllDropdowns();
    const cur = this.getCurrentPlan();
    if (!cur || !this.canOpenMorePlans()) return;
    const copy = { ...structuredClone(cur), id: Utils.uid('plan'), name: `${cur.name} (對照)`, cloudId: null, revision: 0, isLocked: false, updatedAt: new Date().toISOString() };
    AppState.plans.push(copy);
    this.switchPlan(copy.id);
    UIController.showToast(`已複製對照提案：${copy.name}`);
  },
  switchPlan(planId, { fitView = true, resetLayers = false } = {}) {
    if (!AppState.plans.some(p => p.id === planId)) return;
    HistoryManager.cancelDrag();
    HistoryManager.resetTyping();
    AppState.currentPlanId = planId;
    Object.assign(AppState.canvas, { selectedEntity: null, radialMenuNodeId: null, radialHoverRoot: null });
    if (resetLayers) {
      AppState.canvas.hiddenEquipmentCategories.clear();
      AppState.canvas.visibleCableRoots = new Set(LayerController.getAllCableRoots());
      AppState.canvas.showZones = AppState.canvas.showNotes = true;
    } else AppState.syncVisibleRoots((this.getCurrentPlan()?.cables || []).map(c => c.root));
    InspectorController.close(); UIController.closeAllDropdowns();
    this.refreshWorkspace({ tabs: true, canvas: true, sidebar: true, layers: true, save: true, skipCloud: true });
    HistoryManager.syncButtons();
    if (fitView) requestAnimationFrame(() => CanvasController.fitToContent());
  },
  closePlanTab(planId, event) {
    event?.stopPropagation();
    if (AppState.plans.length <= 1) return UIController.showToast('至少需保留 1 個方案分頁');
    const idx = AppState.plans.findIndex(p => p.id === planId);
    if (idx === -1) return;
    const [removed] = AppState.plans.splice(idx, 1);
    HistoryManager.clearPlan(planId);
    if (AppState.currentPlanId === planId) this.switchPlan(AppState.plans[Math.max(0, idx - 1)].id);
    else this.refreshWorkspace({ tabs: true, canvas: false, sidebar: false, layers: false, save: true, skipCloud: true });
    UIController.showToast(`已關閉分頁：${removed.name}`);
  },
  clearCurrentCanvas() {
    UIController.closeAllDropdowns();
    const plan = this.getCurrentPlan();
    if (!plan) return;
    if (plan.isLocked) return UIController.showToast('此方案已鎖定定案，無法清空');
    if (plan.nodes.length || plan.cables.length || plan.zones.length || plan.notes.length) {
      HistoryManager.record(plan);
    }
    plan.nodes = []; plan.cables = []; plan.zones = []; plan.notes = [];
    Object.assign(AppState.canvas, { selectedEntity: null, radialMenuNodeId: null, radialHoverRoot: null });
    InspectorController.close();
    this.refreshWorkspace({ canvas: true, sidebar: true, layers: true, save: true });
    UIController.showToast('已清空目前畫布並歸還全部器材');
  },
  renderPlanTabs() {
    const tabs = $('planTabsContainer'), drop = $('planDropdownWrapper'), add = $('addPlanBtn'), count = AppState.plans.length;
    if (add) { add.classList.toggle('opacity-40', count >= Config.MAX_PLANS); add.title = count >= Config.MAX_PLANS ? `已達上限 (${Config.MAX_PLANS} 個方案)` : `建立新配置方案（空白畫布，目前 ${count}/${Config.MAX_PLANS}）`; }
    const badge = (p, act) => p.isLocked ? `<span class="material-icons icon-xs shrink-0 ${act ? 'text-amber-400' : 'text-amber-500'}">lock</span>` : (p.cloudId ? `<span class="material-icons icon-xs shrink-0 ${act ? 'text-indigo-300' : 'text-indigo-500'}">cloud_done</span>` : '');
    if (count > Config.TAB_COLLAPSE_THRESHOLD) {
      tabs.classList.add('hidden'); drop.classList.remove('hidden');
      $('planSwitcherLabel').textContent = this.getCurrentPlan()?.name || '方案';
      $('planSwitcherCount').textContent = `${count}/${Config.MAX_PLANS}`;
      $('planSwitcherMenu').innerHTML = AppState.plans.map(p => {
        const act = p.id === AppState.currentPlanId;
        return `<div class="flex items-center justify-between gap-1 px-2.5 py-1 hover:bg-slate-50 ${act ? 'bg-slate-100/90 font-semibold text-slate-900' : 'text-slate-600'}">
          <button type="button" onclick="PlanManager.switchPlan('${p.id}')" class="flex-1 min-w-0 flex items-center gap-1.5 text-left py-1 pl-1 cursor-pointer">${badge(p, false)}<span class="truncate">${esc(p.name)}</span></button>
          <button type="button" onclick="PlanManager.closePlanTab('${p.id}',event)" title="關閉此分頁" class="w-5 h-5 rounded-md hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"><span class="material-icons icon-xs">close</span></button>
        </div>`;
      }).join('');
    } else {
      drop.classList.add('hidden'); tabs.classList.remove('hidden');
      tabs.innerHTML = AppState.plans.map(p => {
        const act = p.id === AppState.currentPlanId;
        return `<div title="${esc(p.name)}${p.author ? ' · ' + esc(p.author) : ''}${p.cloudId ? ' (已同步雲端)' : ''}"
          class="shrink-0 max-w-[240px] pl-3 pr-1.5 py-1 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-all ${act ? 'bg-slate-900 text-white shadow-sm' : 'bg-slate-100/90 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'}">
          <button type="button" onclick="PlanManager.switchPlan('${p.id}')" class="inline-flex items-center gap-1 min-w-0 cursor-pointer">${badge(p, act)}<span class="truncate">${esc(p.name)}</span></button>
          <button type="button" onclick="PlanManager.closePlanTab('${p.id}',event)" title="關閉此分頁" class="w-4 h-4 rounded-md inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${act ? 'text-slate-300 hover:text-white hover:bg-white/15' : 'text-slate-400 hover:text-slate-800 hover:bg-slate-300/60'}"><span class="material-icons icon-xs">close</span></button>
        </div>`;
      }).join('');
    }
  },
  openSaveModal() {
    UIController.closeAllDropdowns();
    const plan = this.getCurrentPlan(); if (!plan) return;
    $('savePlanNameInput').value = plan.name || '';
    $('savePlanAuthorInput').value = plan.author || '';
    $('savePlanCloudLabel').textContent = plan.cloudId ? '更新雲端' : '存入雲端';
    UIController.openModal('savePlanModal');
    setTimeout(() => $('savePlanNameInput')?.focus(), 50);
  },
  async commitSaveModal(target) {
    const plan = this.getCurrentPlan(), name = $('savePlanNameInput').value.trim();
    if (!plan) return;
    if (!name) return UIController.showToast('請輸入方案名稱');
    plan.name = name; plan.author = $('savePlanAuthorInput').value.trim();
    this.renderPlanTabs(); this.saveToStorage(true); UIController.closeModal('savePlanModal');
    if (target === 'json') this.exportJsonFile();
    else if (target === 'cloud') await CloudService.saveCurrentPlanToCloud();
  },
  getEntityLabel(plan, id) {
    const n = plan?.nodes.find(x => x.id === id);
    if (n) return n.alias || n.item || '?';
    const nt = plan?.notes.find(x => x.id === id);
    return nt ? `便利貼：${String(nt.title ?? '討論便利貼').trim() || '討論便利貼'}` : '?';
  },
  generateSummaryText() {
    const p = this.getCurrentPlan(); if (!p) return '';
    const lines = [
      `【AV 系統配置提案】${p.name}`, ...(p.author ? [`提案人：${p.author}`] : []),
      `更新時間：${new Date(p.updatedAt || Date.now()).toLocaleString('zh-TW')}`,
      `統計：器材 ${p.nodes.length} 項｜訊號線 ${p.cables.length} 條｜區域 ${p.zones.length} 個｜備註 ${p.notes.length} 則`,
      '', '--- 器材配置清單 ---',
      ...(p.nodes.length ? p.nodes.map((n, i) => `${i + 1}. ${n.alias}（${n.item}）${[n.category, n.model, n.location].filter(Boolean).length ? ' - ' + [n.category, n.model, n.location].filter(Boolean).join(' / ') : ''}`) : ['（尚未放置器材）']),
      '', '--- 訊號連線表 ---',
      ...(p.cables.length ? p.cables.map((c, i) => {
        const v = SignalRegistry.resolveVisual(c.root, c.branch);
        return `${i + 1}. [${v.branchLabel ? `${v.rootLabel} · ${v.branchLabel}` : v.rootLabel}] ${this.getEntityLabel(p, c.from)} ${c.isBi ? '↔' : '→'} ${this.getEntityLabel(p, c.to)}${c.note ? `（${c.note}）` : ''}`;
      }) : ['（尚未建立連線）'])
    ];
    if (p.notes.length) lines.push('', '--- 討論便利貼 ---', ...p.notes.map((nt, i) => `${i + 1}. 【${String(nt.title ?? '討論便利貼').trim() || '討論便利貼'}】${String(nt.text || '').replace(/\n/g, ' ').trim() || '（無內容）'}`));
    return lines.join('\n');
  },
  async copySummaryToClipboard() {
    const el = $('planSummaryText'); if (!el) return;
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(el.value); return UIController.showToast('已複製討論摘要至剪貼簿'); } } catch {}
    el.select(); el.setSelectionRange(0, 99999);
    UIController.showToast(document.execCommand('copy') ? '已複製討論摘要至剪貼簿' : '複製失敗，請手動選取文字複製');
  },
  downloadUrl(url, filename) { const a = Object.assign(document.createElement('a'), { href: url, download: filename }); document.body.appendChild(a); a.click(); a.remove(); },
  exportJsonFile() {
    const p = this.getCurrentPlan(); if (!p) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(CloudService.sanitizePlanPayload(p), null, 2)], { type: 'application/json' }));
    this.downloadUrl(url, `${p.name.replace(/[\\/:*?"<>|]/g, '_')}.json`);
    URL.revokeObjectURL(url);
    UIController.showToast(`已匯出配置檔：${p.name}.json`);
  },
  importJsonFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !this.canOpenMorePlans()) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const raw = JSON.parse(r.result);
        if (!Array.isArray(raw?.nodes) || !Array.isArray(raw?.cables)) throw new Error();
        const imp = this.normalizePlan({ ...raw, id: Utils.uid('plan'), cloudId: null, revision: 0, isLocked: false });
        AppState.plans.push(imp); UIController.closeModal('cloudPlansModal'); UIController.closeModal('shareModal');
        this.switchPlan(imp.id, { fitView: true, resetLayers: true });
        UIController.showToast(`已於新分頁匯入方案：${imp.name}`);
      } catch { UIController.showToast('匯入失敗：請確認為有效的方案 JSON 檔案'); }
    };
    r.readAsText(file);
  },
  exportPngImage() {
    UIController.closeAllDropdowns();
    const plan = this.getCurrentPlan(); if (!plan) return;
    const { visibleNodes, visibleEndpointMap, visibleCables, angleMap } = CanvasController.getVisibleGraph(plan);
    const visibleZones = AppState.canvas.showZones ? plan.zones : [], visibleNotes = AppState.canvas.showNotes ? plan.notes : [];
    const bounds = CanvasController.getContentBounds(plan, { includeWaypoints: true, nodePad: 12 });
    if (!bounds) return UIController.showToast('目前畫布沒有可見項目可匯出');
    const { minX, minY, maxX, maxY } = bounds, R = Config.NODE_RADIUS, pad = 70, headerH = 68;
    const w = Math.max(760, Math.ceil(maxX - minX + pad * 2)), h = Math.max(480, Math.ceil(maxY - minY + pad * 2 + headerH));
    const ox = pad - minX, oy = pad + headerH - minY;
    const cv = Object.assign(document.createElement('canvas'), { width: w * 2, height: h * 2 }), ctx = cv.getContext('2d');
    ctx.scale(2, 2);

    ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, headerH);
    ctx.strokeStyle = '#e2e8f0'; ctx.beginPath(); ctx.moveTo(0, headerH); ctx.lineTo(w, headerH); ctx.stroke();
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 18px "Noto Sans TC","Inter",sans-serif'; ctx.fillText(plan.name, 24, 30);
    ctx.fillStyle = '#64748b'; ctx.font = '12px "Noto Sans TC","Inter",sans-serif';
    ctx.fillText(`${plan.author ? '提案人：' + plan.author + ' · ' : ''}器材 ${visibleNodes.length} 項 · 連線 ${visibleCables.length} 條 · ${new Date().toLocaleDateString('zh-TW')}`, 24, 52);

    let lx = w - 24;
    SignalRegistry.getActiveRoots().reverse().forEach(([, r]) => {
      lx -= ctx.measureText(r.label).width; ctx.fillStyle = '#334155'; ctx.fillText(r.label, lx, 38); lx -= 24;
      ctx.strokeStyle = r.color || '#64748b'; ctx.lineWidth = 3; ctx.setLineDash(r.dash ? r.dash.split(',').map(Number) : []);
      ctx.beginPath(); ctx.moveTo(lx, 34); ctx.lineTo(lx + 18, 34); ctx.stroke(); ctx.setLineDash([]); lx -= 16;
    });

    visibleZones.forEach(z => {
      const zx = z.x + ox, zy = z.y + oy;
      ctx.fillStyle = 'rgba(241,245,249,.72)'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.roundRect(zx, zy, z.w, z.h, 14); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#475569'; ctx.font = 'bold 12px "Noto Sans TC",sans-serif'; ctx.fillText(z.label || '場地區域', zx + 12, zy + 22);
    });

    const drawArrow = (x, y, a, c) => {
      ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x - 9 * Math.cos(a - .42), y - 9 * Math.sin(a - .42));
      ctx.lineTo(x - 9 * Math.cos(a + .42), y - 9 * Math.sin(a + .42)); ctx.closePath(); ctx.fill();
    };

    visibleCables.forEach(c => {
      const fE = visibleEndpointMap.get(c.from), tE = visibleEndpointMap.get(c.to); if (!fE || !tE) return;
      const { startAngle, endAngle } = angleMap.get(c.id) || { startAngle: 0, endAngle: Math.PI };
      const g = CanvasController.computeCableGeometry(fE, tE, startAngle, endAngle, ox, oy, c.waypoints || []);
      const v = SignalRegistry.resolveVisual(c.root, c.branch);
      ctx.strokeStyle = v.color; ctx.lineWidth = 2.6; ctx.setLineDash(v.dash ? v.dash.split(',').map(Number) : []);
      ctx.beginPath();
      if (g.isPolyline) Utils.traceRoundedPolyline(g.points, { moveTo: (x, y) => ctx.moveTo(x, y), lineTo: (x, y) => ctx.lineTo(x, y), quadTo: (cx, cy, x, y) => ctx.quadraticCurveTo(cx, cy, x, y) });
      else { ctx.moveTo(g.sx, g.sy); ctx.bezierCurveTo(g.c1x, g.c1y, g.c2x, g.c2y, g.ex, g.ey); }
      ctx.stroke(); ctx.setLineDash([]);
      drawArrow(g.ex, g.ey, g.endTangentAngle, v.color);
      if (c.isBi) drawArrow(g.sx, g.sy, g.startTangentAngle, v.color);
      if (AppState.canvas.showCableLabels && v.branchLabel && g.midpoints.length) {
        const mp = g.midpoints[Math.floor(g.midpoints.length / 2)];
        ctx.save(); ctx.font = '600 10px "Inter","Noto Sans TC",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#fff'; ctx.strokeText(v.branchLabel, mp.x, mp.y - 7);
        ctx.fillStyle = v.color; ctx.fillText(v.branchLabel, mp.x, mp.y - 7); ctx.restore();
      }
    });

    visibleNodes.forEach(n => {
      const nx = n.x + ox, ny = n.y + oy;
      ctx.save(); ctx.shadowColor = 'rgba(15,23,42,.12)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(nx, ny, R, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      ctx.strokeStyle = Config.CATEGORY_COLORS[n.category] || '#334155'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(nx, ny, R, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#334155'; ctx.font = '22px "Material Icons"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((String(n.iconHtml || '').match(/>([^<]+)</)?.[1] || 'devices').trim(), nx, ny - 10);
      ctx.fillStyle = '#1e293b'; ctx.font = '600 10px "Noto Sans TC",sans-serif';
      const lbl = String(n.alias || n.item || '').trim();
      if (lbl.length <= 5) ctx.fillText(lbl, nx, ny + 12);
      else { ctx.fillText(lbl.slice(0, 5), nx, ny + 8); ctx.fillText(lbl.slice(5, 10) + (lbl.length > 10 ? '…' : ''), nx, ny + 19); }
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    });

    visibleNotes.forEach(nt => {
      const x = nt.x + ox, y = nt.y + oy;
      ctx.fillStyle = '#fef3c7'; ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 1.5;
      if (nt.collapsed) {
        ctx.beginPath(); ctx.roundRect(x, y, 36, 36, 10); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#78350f'; ctx.font = '18px "Material Icons"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('sticky_note_2', x + 18, y + 18); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; return;
      }
      ctx.beginPath(); ctx.roundRect(x, y, 192, 108, 10); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(253,230,138,.75)'; ctx.beginPath(); ctx.roundRect(x, y, 192, 26, [10, 10, 0, 0]); ctx.fill();
      ctx.fillStyle = '#78350f'; ctx.font = 'bold 11px "Noto Sans TC",sans-serif'; ctx.fillText(String(nt.title ?? '討論便利貼').slice(0, 14), x + 10, y + 17);
      ctx.font = '12px "Noto Sans TC",sans-serif'; String(nt.text || '').split('\n').slice(0, 4).forEach((l, i) => ctx.fillText(l.slice(0, 16), x + 10, y + 44 + i * 17));
    });

    this.downloadUrl(cv.toDataURL('image/png'), `${plan.name.replace(/[\\/:*?"<>|]/g, '_')}.png`);
    UIController.showToast(`已匯出圖檔：${plan.name}.png`);
  }
};
