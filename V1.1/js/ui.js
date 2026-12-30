/* ============================================================================
 * [5. UI] 側邊欄器材庫、圖層控制、屬性檢查器與全域互動狀態控制器
 * ============================================================================ */
import { $, esc, escAttr, Utils, Config, SignalRegistry, AppState } from './core.js';
import { DataService, CloudService } from './services.js';
import { DeviceSpecService, PlanManager } from './domain.js';
import { CanvasController } from './canvas.js';
import { HistoryManager } from './history.js';

export const SidebarController = {
  setTab(tab) {
    AppState.sidebarTab = tab;
    const base = 'flex items-center justify-center gap-1 py-2.5 px-1.5 border-b-2 text-[11px] transition-colors cursor-pointer whitespace-nowrap';
    ['catalog', 'tools', 'layers'].forEach(t => {
      const act = t === tab, btn = $(`sidebarTab_${t}`);
      if (btn) btn.className = `${base} ${act ? 'border-slate-900 font-semibold text-slate-900 bg-white' : 'border-transparent font-medium text-slate-500 hover:text-slate-900 hover:bg-white/60'}`;
      $(`sidebarPane_${t}`)?.classList.toggle('hidden', !act);
    });
    if (tab === 'layers') LayerController.render();
  },
  getPlacedSourceKeys: () => new Set((PlanManager.getCurrentPlan()?.nodes || []).map(n => n.sourceKey).filter(Boolean)),
  toggleItemGroup(name) { AppState.expandedItemGroups.has(name) ? AppState.expandedItemGroups.delete(name) : AppState.expandedItemGroups.add(name); this.render(); },
  setCategory(cat) { AppState.selectedCategory = cat; this.render(); },
  render() {
    const all = DataService.getAllCatalogItems(), placed = this.getPlacedSourceKeys();
    const avail = all.filter(it => !placed.has(DataService.getSourceKey(it)));
    const badge = $('catalogCountBadge'); if (badge) badge.textContent = `${avail.length}/${all.length} 可用`;
    const cats = ['全部', ...[...new Set(all.map(i => i.category || '未分類'))].filter(c => c !== '額外'), '額外'];
    if (!cats.includes(AppState.selectedCategory)) AppState.selectedCategory = '全部';
    const chips = $('categoryChips');
    if (chips) {
      chips.innerHTML = cats.map(c => {
        const act = AppState.selectedCategory === c, extra = c === '額外';
        const cls = act ? (extra ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-900 text-white shadow-xs') : (extra ? 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100' : 'bg-slate-100/90 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900');
        return `<button type="button" onclick="SidebarController.setCategory('${escAttr(c)}')" class="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${cls}">${esc(c)}</button>`;
      }).join('');
    }
    const kw = ($('equipmentSearchInput')?.value || '').trim().toLowerCase();
    const filtered = avail.filter(it => {
      const ok = AppState.selectedCategory === '全部' ? true : AppState.selectedCategory === '額外' ? Boolean(it.customKey || it.isCustom) : (it.category || '未分類') === AppState.selectedCategory;
      return ok && (!kw || [it.alias, it.item, it.location, it.model, it.note].some(v => String(v || '').toLowerCase().includes(kw)));
    });
    const list = $('sidebarEquipmentList'); if (!list) return;
    if (!filtered.length) {
      const msg = AppState.selectedCategory === '額外'
        ? (AppState.customCatalog.length ? '目前無符合條件的額外器材（或已全數放置於畫布）' : '額外器材口袋目前為空，可點擊下方「登錄額外規劃器材」新增')
        : (all.length ? '目前無符合條件的可用器材（或已全數放置於畫布）' : '正在載入器材清冊...');
      list.innerHTML = `<div class="py-10 px-4 text-center text-xs text-slate-400 leading-relaxed">${msg}</div>`;
      return;
    }
    const groups = new Map();
    filtered.forEach(it => { const k = it.item || it.alias; (groups.get(k) || groups.set(k, []).get(k)).push(it); });
    list.innerHTML = [...groups].map(([name, items]) => {
      if (items.length === 1) return this.renderEquipmentCard(items[0]);
      const open = AppState.expandedItemGroups.has(name) || Boolean(kw), f = items[0];
      return `<div class="rounded-xl bg-slate-100/80 border border-slate-200/60 overflow-hidden">
        <button type="button" onclick="SidebarController.toggleItemGroup('${escAttr(name)}')" class="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-slate-200/60 transition-colors cursor-pointer text-left">
          <span class="text-slate-600 flex items-center justify-center shrink-0">${f.iconHtml}</span>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-bold text-slate-800 truncate">${esc(name)}</div>
            <div class="text-[10px] text-slate-400 truncate">${esc(f.category)}</div>
          </div>
          <span class="text-[11px] font-semibold text-slate-500 bg-white/80 px-1.5 py-0.5 rounded-md shrink-0">${items.length}</span>
          <span class="material-icons icon-base text-slate-400 transition-transform shrink-0 ${open ? 'rotate-180' : ''}">expand_more</span>
        </button>
        ${open ? `<div class="px-1.5 pb-1.5 space-y-1">${items.map(it => this.renderEquipmentCard(it, true)).join('')}</div>` : ''}
      </div>`;
    }).join('');
  },
  renderEquipmentCard(it, nested = false) {
    const key = DataService.getSourceKey(it), badgeCls = Config.STATUS_BADGES[it.status] || 'bg-slate-100 text-slate-600 border-slate-200';
    return `<div draggable="true" ondragstart="CanvasController.handleCatalogDragStart(event,'${escAttr(key)}')" onclick="CanvasController.placeFromCatalogCenter('${escAttr(key)}')" title="拖曳至畫布放置，或點擊直接放置於畫布中央"
      class="group flex items-center gap-2.5 px-3 py-2 rounded-xl border ${nested ? 'bg-white/95 border-slate-200/60 hover:border-slate-300 hover:shadow-xs' : 'bg-slate-50/90 border-slate-200/70 hover:bg-white hover:border-slate-300 hover:shadow-xs'} transition-all cursor-grab active:cursor-grabbing">
      <span class="text-slate-600 group-hover:text-slate-900 flex items-center justify-center shrink-0 transition-colors">${it.iconHtml}</span>
      <div class="min-w-0 flex-1">
        <div class="flex items-center justify-between gap-1"><span class="text-xs font-semibold text-slate-800 truncate">${esc(it.alias)}</span><span class="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md border ${badgeCls}">${esc(it.status)}</span></div>
        <div class="text-[10px] text-slate-400 truncate mt-0.5">${esc(it.location)}${it.model ? ' · ' + esc(it.model) : ''}</div>
      </div>
    </div>`;
  },
  async createCustomAndPlace() {
    const alias = $('customAliasInput').value.trim();
    if (!alias) return UIController.showToast('請輸入器材顯示代稱');
    const customKey = Utils.uid('custom');
    const item = CloudService.normalizeCustomEquip(customKey, {
      item: alias, alias, category: $('customCategoryInput').value,
      iconHtml: `<span class="material-icons">${$('customIconInput').value}</span>`,
      model: $('customModelInput').value.trim(), createdAt: new Date().toISOString()
    });
    AppState.customCatalog.unshift(item);
    UIController.closeModal('customEquipmentModal');
    $('customAliasInput').value = $('customModelInput').value = '';
    CanvasController.placeFromCatalogCenter(customKey);
    const saved = await CloudService.saveCustomEquipment(item);
    UIController.showToast(saved ? `已登錄額外器材「${alias}」並同步至雲端口袋` : `已登錄額外器材「${alias}」（目前為本機暫存）`);
  }
};

export const LayerController = {
  getAllCategories() {
    return [...new Set([...DataService.getAllCatalogItems().map(i => i.category || '未分類'), ...(PlanManager.getCurrentPlan()?.nodes || []).map(n => n.category || '未分類')])];
  },
  getAllCableRoots() {
    return [...new Set([...SignalRegistry.getActiveRoots().map(([k]) => k), ...(PlanManager.getCurrentPlan()?.cables || []).map(c => c.root).filter(Boolean)])];
  },
  toggleZones() { AppState.canvas.showZones = !AppState.canvas.showZones; this.render(); CanvasController.renderAll(); },
  toggleNotes() { AppState.canvas.showNotes = !AppState.canvas.showNotes; this.render(); CanvasController.renderAll(); },
  toggleCableLabels() { AppState.canvas.showCableLabels = !AppState.canvas.showCableLabels; this.render(); CanvasController.renderCables(); },
  toggleCableRoot(rk) { AppState.canvas.visibleCableRoots.has(rk) ? AppState.canvas.visibleCableRoots.delete(rk) : AppState.canvas.visibleCableRoots.add(rk); this.render(); CanvasController.renderCables(); },
  toggleCategory(cat) { AppState.canvas.hiddenEquipmentCategories.has(cat) ? AppState.canvas.hiddenEquipmentCategories.delete(cat) : AppState.canvas.hiddenEquipmentCategories.add(cat); this.render(); CanvasController.renderAll(); },
  setAll(v) { AppState.canvas.showZones = AppState.canvas.showNotes = v; AppState.canvas.visibleCableRoots = v ? new Set(this.getAllCableRoots()) : new Set(); AppState.canvas.hiddenEquipmentCategories = v ? new Set() : new Set(this.getAllCategories()); this.render(); CanvasController.renderAll(); },
  setGroupCables(v) { AppState.canvas.visibleCableRoots = v ? new Set(this.getAllCableRoots()) : new Set(); this.render(); CanvasController.renderCables(); },
  setGroupCategories(v) { AppState.canvas.hiddenEquipmentCategories = v ? new Set() : new Set(this.getAllCategories()); this.render(); CanvasController.renderAll(); },
  render() {
    const body = $('layersPanelBody'); if (!body) return;
    const plan = PlanManager.getCurrentPlan() || { nodes: [], cables: [], zones: [], notes: [] };
    const cats = this.getAllCategories(), roots = this.getAllCableRoots(), cCnt = {}, kCnt = {};
    plan.cables.forEach(c => { cCnt[c.root] = (cCnt[c.root] || 0) + 1; });
    plan.nodes.forEach(n => { const k = n.category || '未分類'; kCnt[k] = (kCnt[k] || 0) + 1; });
    const row = (chk, fn, col, lbl, cnt) => `<label class="flex items-center gap-2.5 py-2 px-1.5 rounded-lg hover:bg-slate-50/90 cursor-pointer text-xs text-slate-700 font-medium transition-colors"><input type="checkbox" ${chk ? 'checked' : ''} onchange="${fn}" style="accent-color:${col};" class="rounded cursor-pointer">${lbl}${cnt !== null ? `<span class="ml-auto text-[10px] font-mono text-slate-400">${cnt}</span>` : ''}</label>`;
    const hdr = (t, m) => `<header class="flex items-center gap-1.5 px-1 pb-1 text-[10px]"><span class="text-[11px] font-bold text-slate-400 mr-auto">${t}</span><button type="button" onclick="LayerController.${m}(true)" class="text-slate-500 hover:text-slate-900 cursor-pointer">全開</button><span class="text-slate-300">/</span><button type="button" onclick="LayerController.${m}(false)" class="text-slate-400 hover:text-rose-600 cursor-pointer">全關</button></header>`;
    body.innerHTML = `
      <section><div class="text-[11px] font-bold text-slate-400 px-1 pb-1">場地與標註</div><div class="divide-y divide-slate-100">
        ${row(AppState.canvas.showZones, 'LayerController.toggleZones()', '#475569', '<span class="material-icons icon-md text-slate-400">crop_free</span><span>場地區域框</span>', plan.zones.length)}
        ${row(AppState.canvas.showNotes, 'LayerController.toggleNotes()', '#d97706', '<span class="material-icons icon-md text-amber-500">sticky_note_2</span><span>討論便利貼</span>', plan.notes.length)}
        ${row(AppState.canvas.showCableLabels, 'LayerController.toggleCableLabels()', '#0f172a', '<span class="material-icons icon-md text-slate-400">label</span><span>連線沿線字（格式）</span>', null)}
      </div></section>
      <section>${hdr('連線訊號（字典）', 'setGroupCables')}<div class="divide-y divide-slate-100">
        ${roots.map(rk => { const v = SignalRegistry.resolveVisual(rk, null); return row(AppState.canvas.visibleCableRoots.has(rk), `LayerController.toggleCableRoot('${escAttr(rk)}')`, v.color, `<span>${esc(v.rootLabel)}</span>`, cCnt[rk] || 0); }).join('')}
      </div></section>
      <section>${hdr('器材分類', 'setGroupCategories')}<div class="divide-y divide-slate-100">
        ${cats.map(c => row(!AppState.canvas.hiddenEquipmentCategories.has(c), `LayerController.toggleCategory('${escAttr(c)}')`, Config.CATEGORY_COLORS[c] || '#64748b', `<span>${esc(c)}</span>`, kCnt[c] || 0)).join('')}
      </div></section>`;
  }
};

export const InspectorController = {
  pendingDeleteCustomId: null, pendingDeleteTimer: null,
  activeNodeId: null, nodeTab: 'info', collapsedGroups: new Set(),
  isOpen: () => !$('inspectorPanel')?.classList.contains('hidden'),
  clearPendingDelete() { this.pendingDeleteCustomId = null; clearTimeout(this.pendingDeleteTimer); this.pendingDeleteTimer = null; },

  setNodeTab(tab) {
    if (this.nodeTab === tab) return;
    this.nodeTab = tab;
    if (tab !== 'io' && DeviceSpecService.isEditing) {
      DeviceSpecService.isEditing = false;
      DeviceSpecService.inlineAddMode = null;
    }
    if (this.activeNodeId) this.open('node', this.activeNodeId);
  },

  toggleCableGroup(key) {
    this.collapsedGroups.has(key) ? this.collapsedGroups.delete(key) : this.collapsedGroups.add(key);
    const plan = PlanManager.getCurrentPlan();
    const node = plan?.nodes.find(n => n.id === this.activeNodeId);
    const el = $('inspectorNodeCablesSection');
    if (plan && node && el) el.outerHTML = this.renderNodeCablesSection(plan, node);
  },

  syncSpecEditMode(isEditing) {
    $('inspectorNodeCablesSection')?.classList.toggle('hidden', Boolean(isEditing));
  },

  renderNodeCablesSection(plan, node) {
    const linked = (plan?.cables || []).filter(c => c.from === node.id || c.to === node.id);
    const groups = [
      { key: 'cable_in', label: '輸入', items: linked.filter(c => !c.isBi && c.to === node.id) },
      { key: 'cable_out', label: '輸出', items: linked.filter(c => !c.isBi && c.from === node.id) },
      { key: 'cable_bi', label: '雙向', items: linked.filter(c => c.isBi) }
    ].filter(g => g.key !== 'cable_bi' || g.items.length > 0);

    const bodyHtml = !linked.length
      ? `<div class="py-1.5 text-[11px] text-slate-400">此器材尚無連線</div>`
      : groups.filter(g => g.items.length > 0).map(g => {
          const collapsed = this.collapsedGroups.has(g.key);
          const rowsHtml = g.items.map(c => {
            const peer = PlanManager.getEntityLabel(plan, c.from === node.id ? c.to : c.from);
            const v = SignalRegistry.resolveVisual(c.root, c.branch);
            const warn = (c.compatStatus === 'warn' || String(c.note || '').includes('需轉接')) && c.note;
            return `<div onclick="CanvasController.selectCable('${c.id}')" title="點擊檢視或編輯此連線"
              style="background-color:${v.color};"
              class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-white cursor-pointer transition-opacity hover:opacity-90 text-[11px] shadow-2xs">
              <span class="font-semibold text-white truncate">${esc(peer)}</span>
              ${v.branchLabel ? `<span class="text-[10px] font-medium text-white/85 shrink-0">${esc(v.branchLabel)}</span>` : ''}
              ${warn ? `<span class="text-[10px] bg-black/25 text-amber-100 px-1.5 py-0.5 rounded font-semibold truncate" title="${escAttr(c.note)}">⚠ ${esc(c.note)}</span>` : ''}
              ${!plan.isLocked ? `<button type="button" onclick="event.stopPropagation();InspectorController.deleteCable('${c.id}','${node.id}')" title="刪除此連線並釋放孔位" class="ml-auto w-5 h-5 rounded text-white/80 hover:bg-white/20 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"><span class="material-icons icon-xs">close</span></button>` : ''}
            </div>`;
          }).join('');
          return `<div class="space-y-1">
            <button type="button" onclick="InspectorController.toggleCableGroup('${g.key}')" class="w-full flex items-center gap-1 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">
              <span class="material-icons icon-sm transition-transform ${collapsed ? '-rotate-90' : ''}">expand_more</span>
              <span>${g.label}</span>
              <span class="text-[10px] font-mono text-slate-400">(${g.items.length})</span>
            </button>
            ${collapsed ? '' : `<div class="space-y-1.5">${rowsHtml}</div>`}
          </div>`;
        }).join('');

    return `<section id="inspectorNodeCablesSection" class="${DeviceSpecService.isEditing ? 'hidden ' : ''}space-y-2">
      <div class="font-semibold text-slate-600">此器材連線 (${linked.length})</div>
      <div class="space-y-2">${bodyHtml}</div>
    </section>`;
  },

  open(type, id) {
    const plan = PlanManager.getCurrentPlan(), panel = $('inspectorPanel'), title = $('inspectorTitle'), body = $('inspectorBody');
    if (!plan || !panel || !title || !body) return;
    this.clearPendingDelete();
    if (!AppState.sidebarVisible) UIController.toggleSidebar(true);

    if (type === 'node') {
      const n = plan.nodes.find(x => x.id === id); if (!n) return;
      this.activeNodeId = n.id;
      if (DeviceSpecService.activeNodeId !== n.id) DeviceSpecService.resetEditorState(n.id);
      const custom = Boolean(n.isCustom || String(n.sourceKey || '').startsWith('custom_'));
      const field = (lbl, val, extraCls = '') => `<div><div class="font-semibold text-slate-500 mb-1">${lbl}</div><div class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-100 ${extraCls}">${val}</div></div>`;
      const tabCls = act => `flex-1 py-2 text-center text-[11px] border-b-2 transition-colors cursor-pointer ${act ? 'border-slate-900 font-semibold text-slate-900' : 'border-transparent font-medium text-slate-500 hover:text-slate-800'}`;

      title.textContent = '節點器材屬性';

      const infoPaneHtml = `
        <div class="space-y-2.5">
          ${field('器材正式名稱', esc(n.item || '—'), 'text-slate-800 font-medium break-words')}
          ${field('廠牌型號', esc(n.model || '—'), 'text-slate-700 font-mono break-words')}
          <div class="grid grid-cols-2 gap-2">
            ${field('清冊狀態', esc(n.status || '正常'), 'text-slate-700')}
            ${field('原始位置', esc(n.location || '—'), 'text-slate-700')}
          </div>
          ${field('配置備註', esc(n.note || '—'), 'py-2 text-slate-700 whitespace-pre-wrap break-words min-h-[44px]')}
          ${n.manualUrl ? `<a href="${escAttr(n.manualUrl)}" target="_blank" rel="noopener noreferrer" class="w-full py-2 px-3 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/80 text-indigo-700 font-semibold flex items-center justify-center gap-1.5 transition-colors"><span class="material-icons icon-sm">menu_book</span><span>開啟說明／教學</span></a>` : ''}
          ${custom ? `<div class="pt-2 border-t border-slate-100"><button type="button" id="deleteCustomEquipBtn" onclick="InspectorController.requestDeleteCustomEquipment('${n.id}')" class="btn-danger flex items-center justify-center gap-1.5"><span class="material-icons icon-md">delete_forever</span><span id="deleteCustomEquipLabel">刪除（註銷雲端額外器材）</span></button></div>` : ''}
        </div>`;

      const ioPaneHtml = `
        <div class="space-y-3">
          ${this.renderNodeCablesSection(plan, n)}
          ${DeviceSpecService.renderInspectorSection(n)}
        </div>`;

      body.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="node-icon-neutral flex items-center justify-center shrink-0">${n.iconHtml}</span>
          <span class="font-bold text-sm text-slate-900 truncate min-w-0 flex-1">${esc(n.alias)}</span>
          ${custom ? '<span class="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">額外</span>' : ''}
          <button type="button" onclick="CanvasController.returnNodeToCatalog('${n.id}')" title="從畫布撤回器材庫"
            class="shrink-0 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold transition-colors cursor-pointer">撤回</button>
        </div>
        <div class="flex border-b border-slate-200 -mx-4 px-4">
          <button type="button" onclick="InspectorController.setNodeTab('info')" class="${tabCls(this.nodeTab === 'info')}">資料與狀態</button>
          <button type="button" onclick="InspectorController.setNodeTab('io')" class="${tabCls(this.nodeTab === 'io')}">接端連線</button>
        </div>
        ${this.nodeTab === 'info' ? infoPaneHtml : ioPaneHtml}`;
    } else if (type === 'cable') {
      this.activeNodeId = null;
      DeviceSpecService.resetEditorState(null);
      const c = plan.cables.find(x => x.id === id); if (!c) return;
      title.textContent = '訊號連線屬性';
      const roots = SignalRegistry.getActiveRoots(), branches = SignalRegistry.getActiveBranches(c.root);
      body.innerHTML = `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80 font-semibold text-slate-800">${esc(PlanManager.getEntityLabel(plan, c.from))} ${c.isBi ? '↔' : '→'} ${esc(PlanManager.getEntityLabel(plan, c.to))}</div>
        <div><label class="block font-semibold text-slate-600 mb-1.5">訊號分類（根）</label><div class="grid grid-cols-2 gap-1.5">
          ${roots.map(([rk, r]) => { const act = c.root === rk; return `<button type="button" onclick="InspectorController.updateCableRoot('${c.id}','${escAttr(rk)}')" style="${act ? `background-color:${r.color};border-color:${r.color};` : `border-color:${r.color};`}" class="py-2 px-2 rounded-xl border text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer ${act ? 'text-white shadow-xs' : 'bg-white text-slate-700 hover:bg-slate-50'}"><span>${esc(r.label)}</span></button>`; }).join('')}
        </div></div>
        <label class="block space-y-1.5"><span class="block font-semibold text-slate-600">訊號格式（枝）</span>
          <select onchange="InspectorController.updateCableBranch('${c.id}',this.value)" ${plan.isLocked ? 'disabled' : ''} class="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-slate-500 cursor-pointer">
            <option value="">通用（不指定格式）</option>${branches.map(([bk, b]) => `<option value="${escAttr(bk)}" ${c.branch === bk ? 'selected' : ''}>${esc(b.label)}</option>`).join('')}
          </select>
        </label>
        <label class="block space-y-1"><span class="block font-semibold text-slate-600">線材規格 / 備註</span><input type="text" value="${escAttr(c.note || '')}" placeholder="例如：XLR 15m / SDI" oninput="InspectorController.updateCableNote('${c.id}',this.value)" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 focus:outline-none focus:border-slate-500"></label>
        <div class="pt-2 border-t border-slate-100"><button type="button" onclick="InspectorController.deleteCable('${c.id}')" class="btn-danger">刪除連線</button></div>`;
    } else if (type === 'zone') {
      this.activeNodeId = null;
      DeviceSpecService.resetEditorState(null);
      const z = plan.zones.find(x => x.id === id); if (!z) return;
      title.textContent = '場地區域框屬性';
      body.innerHTML = `
        <label class="block space-y-1"><span class="block font-semibold text-slate-600">區域名稱</span><input type="text" value="${escAttr(z.label)}" oninput="InspectorController.updateZoneLabel('${z.id}',this.value)" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 focus:outline-none focus:border-slate-500"></label>
        <button type="button" onclick="CanvasController.deleteZone('${z.id}')" class="btn-danger">刪除區域框</button>`;
    }
    panel.classList.remove('hidden');
  },
  close() { this.clearPendingDelete(); this.activeNodeId = null; DeviceSpecService.resetEditorState(null); $('inspectorPanel')?.classList.add('hidden'); },

  async requestDeleteCustomEquipment(nodeId) {
    const plan = PlanManager.getCurrentPlan(), n = plan?.nodes.find(x => x.id === nodeId);
    if (!n) return;
    if (plan.isLocked) return UIController.showToast('此方案已鎖定定案，無法刪除器材');
    if (this.pendingDeleteCustomId !== nodeId) {
      this.clearPendingDelete(); this.pendingDeleteCustomId = nodeId;
      const lbl = $('deleteCustomEquipLabel'); if (lbl) lbl.textContent = '再次點擊確認從雲端永久刪除';
      this.pendingDeleteTimer = setTimeout(() => { this.clearPendingDelete(); const el = $('deleteCustomEquipLabel'); if (el) el.textContent = '刪除（註銷雲端額外器材）'; }, 3500);
      return;
    }
    this.clearPendingDelete();
    const key = n.sourceKey;
    if (!(await CloudService.deleteCustomEquipment(key))) return;
    AppState.customCatalog = AppState.customCatalog.filter(it => DataService.getSourceKey(it) !== key);
    plan.nodes = plan.nodes.filter(x => x.id !== nodeId);
    plan.cables = plan.cables.filter(c => c.from !== nodeId && c.to !== nodeId);
    AppState.canvas.selectedEntity = null; CanvasController.clearNodePortState(nodeId); this.close();
    PlanManager.refreshWorkspace({ canvas: true, sidebar: true, layers: true, save: true });
    UIController.showToast(`已從雲端註銷並刪除額外器材：${n.alias}`);
  },
  updateCableRoot(id, rk) {
    const plan = PlanManager.getCurrentPlan(), c = plan && !plan.isLocked && plan.cables.find(x => x.id === id); if (!c) return;
    if (c.root === rk && c.branch === null) return;
    HistoryManager.record(plan);
    c.root = rk; c.branch = null; AppState.canvas.visibleCableRoots.add(rk);
    CanvasController.renderCables(); CanvasController.renderNodes(); LayerController.render(); this.open('cable', id); PlanManager.saveToStorage();
  },
  updateCableBranch(id, bk) {
    const plan = PlanManager.getCurrentPlan(), c = plan && !plan.isLocked && plan.cables.find(x => x.id === id); if (!c) return;
    const next = bk ? String(bk) : null;
    if (c.branch === next) return;
    HistoryManager.record(plan);
    c.branch = next; CanvasController.renderCables(); CanvasController.renderNodes(); PlanManager.saveToStorage();
  },
  updateCableNote(id, note) {
    const plan = PlanManager.getCurrentPlan(), c = plan && !plan.isLocked && plan.cables.find(x => x.id === id);
    if (c && c.note !== note) {
      HistoryManager.recordText(`cable_note_${id}`, plan);
      c.note = note;
      PlanManager.saveToStorage();
    }
  },
  deleteCable(id, reopenNodeId = null) {
    const plan = PlanManager.getCurrentPlan(); if (!plan || plan.isLocked) return;
    if (!plan.cables.some(c => c.id === id)) return;
    HistoryManager.record(plan);
    plan.cables = plan.cables.filter(c => c.id !== id);
    if (reopenNodeId) { if (AppState.canvas.selectedEntity?.type === 'cable' && AppState.canvas.selectedEntity?.id === id) AppState.canvas.selectedEntity = { type: 'node', id: reopenNodeId }; }
    else { AppState.canvas.selectedEntity = null; this.close(); }
    CanvasController.renderCables(); CanvasController.renderNodes(); CanvasController.renderRadialMenu(); LayerController.render(); PlanManager.saveToStorage();
    if (reopenNodeId) this.open('node', reopenNodeId);
  },
  updateZoneLabel(id, label) {
    const plan = PlanManager.getCurrentPlan(), z = plan && !plan.isLocked && plan.zones.find(x => x.id === id);
    if (z && z.label !== label) {
      HistoryManager.recordText(`zone_label_${id}`, plan);
      z.label = label;
      CanvasController.renderZones();
      PlanManager.saveToStorage();
    }
  }
};

export const UIController = {
  toastTimer: null,
  statusState: { syncState: 'loading', syncText: '同步中', syncDetail: '點擊重新同步 DragManage 試算表與雲端字典', saveText: '已自動儲存', savePending: false },
  setUnifiedSyncStatus(st, msg) { this.statusState.syncState = st; this.statusState.syncText = msg || (st === 'live' ? '已同步' : st === 'loading' ? '同步中' : '範例資料'); this.renderUnifiedStatus(); },
  setUnifiedSyncDetail(d) { this.statusState.syncDetail = d || '點擊重新同步 DragManage 試算表與雲端字典'; this.renderUnifiedStatus(); },
  setUnifiedSaveStatus(t, p = false) { this.statusState.saveText = t || '已自動儲存'; this.statusState.savePending = Boolean(p); this.renderUnifiedStatus(); },
  renderUnifiedStatus() {
    const { syncState, syncText, syncDetail, saveText, savePending } = this.statusState;
    const dot = $('syncDot'), lbl = $('syncLabel'), btn = $('syncStatusBtn');
    if (dot) dot.className = `w-2 h-2 rounded-full shrink-0 ${(syncState === 'loading' || savePending) ? 'bg-amber-400 animate-pulse' : syncState === 'offline' ? 'bg-rose-500' : 'bg-emerald-500'}`;
    if (lbl) lbl.textContent = `${syncText.replace(/\s*\(\d+\)$/, '')} · ${{ '雲端已自動儲存': '雲端已存', '本機已自動儲存': '本機已存', '已自動儲存': '已存' }[saveText] || saveText}`;
    if (btn) btn.title = `${syncText}｜${saveText}\n${syncDetail}`;
  },
  toggleSidebar(force = null) {
    const sb = $('equipmentSidebar'); if (!sb) return;
    AppState.sidebarVisible = force !== null ? Boolean(force) : !AppState.sidebarVisible;
    sb.classList.toggle('hidden', !AppState.sidebarVisible);
    $('sidebarToggleIcon').textContent = AppState.sidebarVisible ? 'chevron_right' : 'chevron_left';
    $('sidebarToggleLabel').textContent = AppState.sidebarVisible ? '隱藏' : '工具';
    $('sidebarToggleBtn').title = AppState.sidebarVisible ? '隱藏右側工具欄' : '展開右側工具欄';
  },
  toggleDropdown(id, e) {
    e?.stopPropagation();
    const el = $(id); if (!el) return;
    const hidden = el.classList.contains('hidden');
    this.closeAllDropdowns();
    if (hidden) el.classList.remove('hidden');
  },
  closeAllDropdowns() { ['mainBrandMenu', 'planSwitcherMenu', 'headerTourMenu', 'welcomeTourMenu'].forEach(id => $(id)?.classList.add('hidden')); },
  openModal: id => $(id)?.classList.remove('hidden'),
  closeModal: id => $(id)?.classList.add('hidden'),
  openShareModal() { this.closeAllDropdowns(); const ta = $('planSummaryText'); if (ta) ta.value = PlanManager.generateSummaryText(); this.openModal('shareModal'); },
  openCustomEquipmentModal() { this.openModal('customEquipmentModal'); setTimeout(() => $('customAliasInput')?.focus(), 50); },
  showToast(msg) {
    const el = $('toastBanner'); if (!el) return;
    el.textContent = msg; el.classList.remove('hidden', 'toast-enter'); void el.offsetWidth; el.classList.add('toast-enter');
    clearTimeout(this.toastTimer); this.toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }
};
