/* ============================================================================
 * [1. CORE] 共用工具、事件匯流排、系統常數、動態根支訊號字典與全域狀態
 * ============================================================================ */
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
export const escAttr = s => esc(s).replace(/\\/g, '\\\\');

export const Utils = {
  uid: (p = 'id') => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  sanitizeWaypoints: wps => Array.isArray(wps)
    ? wps.filter(w => w && Number.isFinite(+w.x) && Number.isFinite(+w.y)).map(w => ({ x: Math.round(+w.x), y: Math.round(+w.y) }))
    : [],
  traceRoundedPolyline(pts, { moveTo, lineTo, quadTo }, radius = 18) {
    if (!pts?.length) return;
    moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
      const d1 = Math.hypot(p1.x - p0.x, p1.y - p0.y), d2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const r = Math.min(radius, d1 * .45, d2 * .45);
      if (d1 > 1e-3 && d2 > 1e-3 && r > .5) {
        lineTo(p1.x - ((p1.x - p0.x) / d1) * r, p1.y - ((p1.y - p0.y) / d1) * r);
        quadTo(p1.x, p1.y, p1.x + ((p2.x - p1.x) / d2) * r, p1.y + ((p2.y - p1.y) / d2) * r);
      } else lineTo(p1.x, p1.y);
    }
    lineTo(pts.at(-1).x, pts.at(-1).y);
  }
};

export const EventBus = {
  listeners: new Map(),
  on(ev, fn) { (this.listeners.get(ev) || this.listeners.set(ev, new Set()).get(ev)).add(fn); },
  emit(ev, payload) { this.listeners.get(ev)?.forEach(fn => { try { fn(payload); } catch (e) { console.error(`[EventBus:${ev}]`, e); } }); }
};

export const Config = {
  SOURCE_APP_URL: 'https://leonleedig.github.io/DragManage/app.html',
  SHEET_ID: '1UGZQa5FQY-3CaTtC7-8LfJz70sDX1UbkbVDAGciEZjQ',
  SHEET_GID: '', SHEET_NAME: '', TIMEOUT_MS: 9000,
  STORAGE_KEY: 'av_stage_planner_plans_v3',
  MAX_PLANS: 8, TAB_COLLAPSE_THRESHOLD: 4, NODE_RADIUS: 34,
  CATEGORY_COLORS: { '音控': '#2563eb', '媒體': '#059669', '攝錄': '#7c3aed', '固定設備': '#475569' },
  STATUS_BADGES: {
    '正常': 'bg-emerald-50 text-emerald-700 border-emerald-200', '儲備': 'bg-sky-50 text-sky-700 border-sky-200',
    '暫代': 'bg-amber-50 text-amber-700 border-amber-200', '外借': 'bg-teal-50 text-teal-700 border-teal-200',
    '送修': 'bg-orange-50 text-orange-700 border-orange-200', '損壞': 'bg-rose-50 text-rose-700 border-rose-200'
  },
  FALLBACK_ITEMS: [
    { rowNumber: 2, item: '投影機', category: '媒體', location: '四樓 歡喜地', status: '正常', note: '', alias: '投影機', iconHtml: '<span class="material-icons">videocam</span>', model: '', manualUrl: '', extraInfo: '' },
    { rowNumber: 3, item: '音響擴大器', category: '固定設備', location: '三樓 音控室', status: '正常', note: '', alias: '音響', iconHtml: '<span class="material-icons">speaker</span>', model: 'YAMAHA MA2120', manualUrl: 'https://tw.yamaha.com/zh/download/files/2097944/', extraInfo: '' },
    { rowNumber: 4, item: '麥克風接收天線', category: '固定設備', location: '四樓 歡喜地', status: '正常', note: '', alias: '接收器', iconHtml: '<span class="material-icons">settings_input_antenna</span>', model: 'MIPRO ACT 323', manualUrl: 'https://www.youtube.com/watch?v=7bTNLrbrvAE', extraInfo: '' },
    { rowNumber: 6, item: '無線麥克風', category: '音控', location: '一樓 齋堂', status: '正常', note: '#2', alias: '無線2 (5D)', iconHtml: '<span class="material-icons">mic</span>', model: 'MIPRO ACT 33H', manualUrl: 'https://youtu.be/cOe7mJ5Ank8', extraInfo: '' },
    { rowNumber: 19, item: '無線麥克風', category: '音控', location: '三樓 音控室', status: '損壞', note: '#2-舊', alias: '無線2 (6C)', iconHtml: '<span class="material-icons">mic</span>', model: 'MIPRO ACT 33H', manualUrl: 'https://youtu.be/cOe7mJ5Ank8', extraInfo: '' },
    { rowNumber: 20, item: '無線麥克風', category: '音控', location: '三樓 音控室', status: '儲備', note: '2025購入', alias: '無線麥', iconHtml: '<span class="material-icons">mic</span>', model: 'MIPRO ACT 32H', manualUrl: 'https://youtu.be/cOe7mJ5Ank8', extraInfo: '' }
  ]
};

export const SignalRegistry = {
  PALETTE: ['#2563eb', '#059669', '#0d9488', '#d97706', '#9333ea', '#e11d48', '#0284c7', '#4f46e5', '#ea580c', '#65a30d'],
  DEFAULT: {
    schemaVersion: 1, updatedAt: '2026-12-17T00:00:00Z',
    roots: {
      audio: { label: '音訊', color: '#2563eb', dash: '', order: 10, active: true, branches: { xlr: { label: 'XLR', order: 10, active: true }, '6_35mm': { label: '6.35mm', order: 20, active: true }, '3_5mm': { label: '3.5mm', order: 30, active: true }, rca: { label: 'RCA', order: 40, active: true }, usb_a: { label: 'USB_A', order: 50, active: true }, usb_c: { label: 'USB_C', order: 60, active: true } } },
      video: { label: '視訊', color: '#059669', dash: '', order: 20, active: true, branches: { hdmi: { label: 'HDMI', order: 10, active: true }, usb_c: { label: 'USB_C', order: 20, active: true }, wifi: { label: 'wifi', order: 30, active: true, dash: '6,4' }, ethernet: { label: '乙太', order: 40, active: true } } },
      network: { label: '網路', color: '#9333ea', dash: '', order: 30, active: true, branches: { wifi: { label: 'wifi', order: 10, active: true, dash: '6,4' }, ethernet: { label: '乙太', order: 20, active: true } } }
    }
  },
  data: null,

  hydrateFromRemote(remote) {
    if (!remote?.roots) return;
    const merged = structuredClone(this.DEFAULT);
    merged.schemaVersion = Number(remote.schemaVersion) || 1;
    merged.updatedAt = String(remote.updatedAt || new Date().toISOString());
    for (const [rk, rr] of Object.entries(remote.roots)) {
      if (!rr || typeof rr !== 'object') continue;
      const base = merged.roots[rk] || { label: rr.label || rk, color: rr.color || this.pickNextColor(), dash: rr.dash || '', order: rr.order ?? 99, active: rr.active !== false, branches: {} };
      merged.roots[rk] = { ...base, ...rr, branches: { ...(base.branches || {}), ...(rr.branches || {}) } };
    }
    if (merged.roots.network && String(merged.roots.network.color || '').toLowerCase() === '#0d9488') {
      merged.roots.network.color = '#9333ea';
    }
    this.data = merged;
    EventBus.emit('signals:updated');
  },
  getActiveRoots() { return Object.entries(this.data.roots).filter(([, r]) => r && r.active !== false).sort((a, b) => (a[1].order ?? 99) - (b[1].order ?? 99)); },
  getRoot(rk) { return rk ? (this.data.roots[rk] || null) : null; },
  getActiveBranches(rk) { return Object.entries(this.data.roots[rk]?.branches || {}).filter(([, b]) => b && b.active !== false).sort((a, b) => (a[1].order ?? 99) - (b[1].order ?? 99)); },
  getBranch(rk, bk) { return (rk && bk) ? (this.data.roots[rk]?.branches?.[bk] || null) : null; },
  resolveVisual(rk, bk = null) {
    const r = this.getRoot(rk), b = this.getBranch(rk, bk);
    if (!r && rk === 'power') return { color: '#d97706', dash: '3,3', animated: false, rootLabel: '電控', branchLabel: bk || '', markerId: 'arrow-fallback' };
    const color = b?.color || r?.color || '#64748b';
    const dash = (b && b.dash !== undefined) ? b.dash : (r?.dash || '');
    const markerId = (bk && b?.color) ? `arrow-branch-${rk}-${bk}` : (r ? `arrow-root-${rk}` : 'arrow-fallback');
    return { color, dash, animated: Boolean(dash), rootLabel: r?.label || rk || '未定義', branchLabel: b ? b.label : (bk || ''), markerId };
  },
  pickNextColor() {
    const used = new Set(Object.values(this.data.roots).map(r => (r.color || '').toLowerCase()));
    return this.PALETTE.find(c => !used.has(c.toLowerCase())) || this.PALETTE[Object.keys(this.data.roots).length % this.PALETTE.length];
  },
  normalizeKey(raw, prefix = 'k') {
    return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `${prefix}_${Math.random().toString(36).slice(2, 7)}`;
  },
  findByLabel(map, label) {
    const t = String(label || '').trim().toLowerCase();
    return Object.entries(map || {}).find(([, v]) => (v?.label || '').trim().toLowerCase() === t)?.[0] || null;
  },
  findRootByLabel(label) { return this.findByLabel(this.data.roots, label); },
  findBranchByLabel(rk, label) { return this.findByLabel(this.data.roots[rk]?.branches, label); },
  migrateLegacyCableType(t) {
    return ({ audio: { root: 'audio', branch: null }, video: { root: 'video', branch: null }, wireless: { root: 'network', branch: 'wifi' }, network: { root: 'network', branch: 'ethernet' }, power: { root: 'power', branch: null } })[t] || { root: t || 'audio', branch: null };
  },
  migrateLegacyBranchKey(sub) {
    if (!sub) return null;
    const s = String(sub).trim().toLowerCase();
    return (s === '6.3mm' || s === '6.35mm') ? '6_35mm' : (s === '3.5mm' ? '3_5mm' : this.normalizeKey(s, 'b'));
  }
};
SignalRegistry.data = structuredClone(SignalRegistry.DEFAULT);

const _initRoots = SignalRegistry.getActiveRoots().map(([k]) => k);
export const AppState = {
  catalog: [], customCatalog: [], deviceSpecsMap: {},
  knownRootKeys: new Set(_initRoots),
  selectedCategory: '全部', sidebarTab: 'catalog', sidebarVisible: true,
  expandedItemGroups: new Set(), plans: [], currentPlanId: null,
  canvas: {
    zoom: 1, panX: 0, panY: 0, activeTool: 'select',
    visibleCableRoots: new Set(_initRoots), hiddenEquipmentCategories: new Set(),
    showZones: true, showNotes: true, showCableLabels: true,
    selectedEntity: null, radialMenuNodeId: null, radialHoverRoot: null
  },
  syncVisibleRoots(keys) {
    keys.forEach(rk => { if (rk && !this.knownRootKeys.has(rk)) { this.knownRootKeys.add(rk); this.canvas.visibleCableRoots.add(rk); } });
  }
};
