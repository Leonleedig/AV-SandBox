/* ============================================================================
 * [4. CANVAS] 無限畫布引擎、幾何計算、沿線字、分欄式拉線選單與物件互動
 * ============================================================================ */
import { $, esc, escAttr, Utils, EventBus, Config, SignalRegistry, AppState } from './core.js';
import { DataService } from './services.js';
import { PortEngine, PlanManager } from './domain.js';
import { LayerController, InspectorController, UIController } from './ui.js';
import { HistoryManager } from './history.js';

export const CanvasController = {
  PORT_IDLE_MS: 3000,
  interaction: {
    mode: null, targetId: null, endType: null, cableRoot: 'audio', cableBranch: null,
    waypointIndex: -1, lastTapWpKey: null, lastTapWpTime: 0, skipDragHistory: false,
    clearSelectionOnClick: false,
    startX: 0, startY: 0, origX: 0, origY: 0, origW: 0, origH: 0,
    moved: false, overSidebar: false, lastTapNodeId: null, lastTapTime: 0
  },
  touchPointers: new Map(), pinchStartDist: 0, pinchStartZoom: 1, pinchStartWorldMid: null,
  hoveredNodePortAngle: new Map(), portActiveUntil: new Map(), portIdleTimers: new Map(), portHoverNodes: new Set(),

  getPlatform() {
    const ua = navigator.userAgent || '';
    const plat = navigator.userAgentData?.platform || navigator.platform || '';
    const isCoarseTouch = ('ontouchstart' in window || navigator.maxTouchPoints > 0) && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    if (isCoarseTouch) return 'touch';
    if (/mac/i.test(plat) || /macintosh|mac os x/i.test(ua)) return 'mac';
    return 'pc';
  },

  initPlatformHint() {
    const hint = $('canvasHintText');
    if (!hint) return;
    const p = this.getPlatform();
    hint.textContent = p === 'mac'
      ? '空白處拖曳平移 · 上下滑縮放 · 連按器材看屬性 · 點圓周 + 拉線'
      : p === 'touch'
        ? '雙指拖曳平移 · 雙指捏合縮放 · 連按器材看屬性 · 點圓周 + 拉線'
        : '按住滾輪拖曳平移 · 滾輪縮放 · 連按器材看屬性 · 點圓周 + 拉線';
  },

  isNodePortVisible(id) {
    return Boolean(id) && (
      this.portHoverNodes.has(id) || (this.portActiveUntil.get(id) || 0) > Date.now() ||
      ((this.interaction.mode === 'dragNode' || this.interaction.mode === 'connectCable') && this.interaction.targetId === id) ||
      AppState.canvas.radialMenuNodeId === id
    );
  },
  syncNodePortVisibilityDom(id) { document.querySelector(`[data-node-id="${id}"]`)?.classList.toggle('port-visible', this.isNodePortVisible(id)); },
  touchNodePort(id, hold = false) {
    if (!id) return;
    clearTimeout(this.portIdleTimers.get(id)); this.portIdleTimers.delete(id);
    if (hold) this.portActiveUntil.set(id, Infinity);
    else {
      this.portActiveUntil.set(id, Date.now() + this.PORT_IDLE_MS);
      this.portIdleTimers.set(id, setTimeout(() => {
        this.portIdleTimers.delete(id);
        if ((this.portActiveUntil.get(id) || 0) <= Date.now()) this.portActiveUntil.delete(id);
        this.syncNodePortVisibilityDom(id);
      }, this.PORT_IDLE_MS));
    }
    this.syncNodePortVisibilityDom(id);
  },
  clearNodePortState(id) {
    clearTimeout(this.portIdleTimers.get(id));
    this.portIdleTimers.delete(id); this.portActiveUntil.delete(id); this.portHoverNodes.delete(id);
  },

  startCanvasPan(e, clearSelectionOnClick = false) {
    Object.assign(this.interaction, {
      mode: 'panCanvas', targetId: null,
      startX: e.clientX, startY: e.clientY,
      origX: AppState.canvas.panX, origY: AppState.canvas.panY,
      moved: false, clearSelectionOnClick
    });
    $('canvasViewport')?.classList.add('cursor-grabbing');
  },

  init() {
    this.initCableVisuals();
    this.initPlatformHint();
    const vp = $('canvasViewport'); if (!vp) return;
    vp.addEventListener('dragover', e => e.preventDefault());
    vp.addEventListener('drop', e => {
      e.preventDefault();
      const key = e.dataTransfer.getData('text/plain'); if (!key) return;
      const pt = this.screenToWorld(e.clientX, e.clientY);
      this.placeFromCatalog(key, pt.x, pt.y);
    });
    // PC 滾輪上下滾動縮放；iMac 巧控滑鼠觸控表面上下滑縮放（忽略左右滑並阻擋上一頁手勢）
    vp.addEventListener('wheel', e => {
      e.preventDefault();
      if (!e.deltaY) return;
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 32;
      else if (e.deltaMode === 2) dy *= 320;
      const clamped = Math.max(-180, Math.min(180, dy));
      const factor = Math.exp(-clamped * (e.ctrlKey || e.metaKey ? 0.008 : 0.0015));
      this.zoomTo(AppState.canvas.zoom * factor, e.clientX, e.clientY);
    }, { passive: false });
    // 阻擋 Windows 滾輪中鍵預設自動捲動圖示
    vp.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
    vp.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
    vp.addEventListener('gesturestart', e => e.preventDefault());
    vp.addEventListener('gesturechange', e => e.preventDefault());
    // 捕獲層：PC 按住滾輪中鍵（任一處）平移畫布；手機雙指觸控平移與捏合
    vp.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' && e.button === 1) {
        if (e.target.closest?.('button, input, textarea, select, a, #zoomControlBar, #canvasLegendBar, #activeToolBanner, #sidebarToggleBtn')) return;
        e.preventDefault();
        e.stopPropagation();
        this.startCanvasPan(e, false);
        return;
      }
      this.trackTouchPointerDown(e);
    }, true);
    vp.addEventListener('pointerdown', e => this.handleViewportPointerDown(e));
    window.addEventListener('pointermove', e => this.handleWindowPointerMove(e));
    window.addEventListener('pointerup', e => this.handleWindowPointerUp(e));
    window.addEventListener('pointercancel', e => this.handleWindowPointerUp(e));
    this.applyTransform();
  },
  initCableVisuals() {
    const defs = $('cablesDefs'), legend = $('canvasLegendTypes');
    if (defs) {
      const colors = new Map([['fallback', '#64748b']]);
      Object.entries(SignalRegistry.data.roots).forEach(([rk, r]) => {
        colors.set(`root-${rk}`, r.color || '#64748b');
        Object.entries(r.branches || {}).forEach(([bk, b]) => { if (b?.color) colors.set(`branch-${rk}-${bk}`, b.color); });
      });
      defs.innerHTML = [...colors].map(([id, c]) => `<marker id="arrow-${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="${c}" /></marker>`).join('');
    }
    if (legend) {
      legend.innerHTML = SignalRegistry.getActiveRoots().map(([, r]) =>
        `<span class="flex items-center gap-1.5"><span class="w-3 inline-block rounded-full" style="${r.dash ? `border-bottom:2px dashed ${r.color};height:0;` : `background-color:${r.color};height:2px;`}"></span>${esc(r.label)}</span>`
      ).join('');
    }
  },

  getEndpointGeometry(e) {
    if (e?._endpointType === 'note') {
      if (e.collapsed) return { cx: e.x + 18, cy: e.y + 18, isRect: true, hw: 18, hh: 18, r: 18 };
      const dom = document.querySelector(`[data-note-id="${e.id}"]`), w = dom?.offsetWidth || 192, h = dom?.offsetHeight || 108;
      return { cx: e.x + w / 2, cy: e.y + h / 2, isRect: true, hw: w / 2, hh: h / 2, r: Math.min(w, h) / 2 };
    }
    return { cx: e.x, cy: e.y, isRect: false, r: Config.NODE_RADIUS };
  },
  getEndpointAnchor(e, angle, ox = 0, oy = 0) {
    const g = this.getEndpointGeometry(e), cos = Math.cos(angle), sin = Math.sin(angle);
    const t = g.isRect ? Math.min(Math.abs(cos) > 1e-6 ? g.hw / Math.abs(cos) : Infinity, Math.abs(sin) > 1e-6 ? g.hh / Math.abs(sin) : Infinity) : g.r;
    return { x: g.cx + ox + cos * t, y: g.cy + oy + sin * t };
  },
  getVisibleGraph(plan) {
    const p = plan || PlanManager.getCurrentPlan() || { nodes: [], cables: [], notes: [] };
    const visibleNodes = p.nodes.filter(n => !AppState.canvas.hiddenEquipmentCategories.has(n.category || '未分類'));
    const visibleEndpointMap = new Map(visibleNodes.map(n => [n.id, { ...n, _endpointType: 'node' }]));
    if (AppState.canvas.showNotes && Array.isArray(p.notes)) p.notes.forEach(nt => visibleEndpointMap.set(nt.id, { ...nt, _endpointType: 'note' }));
    const visibleCables = p.cables.filter(c => AppState.canvas.visibleCableRoots.has(c.root) && visibleEndpointMap.has(c.from) && visibleEndpointMap.has(c.to));
    return { visibleNodes, visibleEndpointMap, visibleCables, angleMap: this.computeCableAngleMap(visibleCables, visibleEndpointMap) };
  },
  computeCableGeometry(fromE, toE, startAngle, endAngle, ox = 0, oy = 0, waypoints = []) {
    const start = this.getEndpointAnchor(fromE, startAngle, ox, oy), end = this.getEndpointAnchor(toE, endAngle, ox, oy);
    const wps = Array.isArray(waypoints) ? waypoints : [];
    if (wps.length) {
      const pts = [{ x: start.x, y: start.y }, ...wps.map(w => ({ x: w.x + ox, y: w.y + oy })), { x: end.x, y: end.y }];
      const polyD = arr => { let out = ''; Utils.traceRoundedPolyline(arr, { moveTo: (x, y) => { out = `M ${x} ${y}`; }, lineTo: (x, y) => { out += ` L ${x} ${y}`; }, quadTo: (cx, cy, x, y) => { out += ` Q ${cx} ${cy} ${x} ${y}`; } }); return out; };
      const d = polyD(pts), prev = pts.at(-2);
      return {
        sx: start.x, sy: start.y, ex: end.x, ey: end.y, d, textD: end.x < start.x ? polyD([...pts].reverse()) : d,
        points: pts, midpoints: pts.slice(0, -1).map((p, i) => ({ x: (p.x + pts[i + 1].x) / 2, y: (p.y + pts[i + 1].y) / 2, index: i })),
        isPolyline: true, startTangentAngle: Math.atan2(start.y - pts[1].y, start.x - pts[1].x), endTangentAngle: Math.atan2(end.y - prev.y, end.x - prev.x)
      };
    }
    const ctrl = Math.min(110, Math.max(36, Math.hypot(end.x - start.x, end.y - start.y) * .32));
    const c1x = start.x + Math.cos(startAngle) * ctrl, c1y = start.y + Math.sin(startAngle) * ctrl;
    const c2x = end.x + Math.cos(endAngle) * ctrl, c2y = end.y + Math.sin(endAngle) * ctrl;
    const d = `M ${start.x} ${start.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${end.x} ${end.y}`;
    return {
      sx: start.x, sy: start.y, ex: end.x, ey: end.y, c1x, c1y, c2x, c2y, d,
      textD: end.x < start.x ? `M ${end.x} ${end.y} C ${c2x} ${c2y}, ${c1x} ${c1y}, ${start.x} ${start.y}` : d,
      points: [{ x: start.x, y: start.y }, { x: end.x, y: end.y }],
      midpoints: [{ x: .125 * start.x + .375 * c1x + .375 * c2x + .125 * end.x, y: .125 * start.y + .375 * c1y + .375 * c2y + .125 * end.y, index: 0 }],
      isPolyline: false, startTangentAngle: Math.atan2(start.y - c1y, start.x - c1x), endTangentAngle: Math.atan2(end.y - c2y, end.x - c2x)
    };
  },
  updateSingleCableDom(cableId, graph = null) {
    const g = document.querySelector(`[data-cable-id="${cableId}"]`); if (!g) return;
    const { visibleEndpointMap, visibleCables, angleMap } = graph || this.getVisibleGraph();
    const c = visibleCables.find(x => x.id === cableId), fE = c && visibleEndpointMap.get(c.from), tE = c && visibleEndpointMap.get(c.to);
    if (!fE || !tE) return;
    const { startAngle, endAngle } = angleMap.get(c.id) || { startAngle: 0, endAngle: Math.PI };
    const geom = this.computeCableGeometry(fE, tE, startAngle, endAngle, 0, 0, c.waypoints || []);
    g.querySelectorAll('path[data-cable-line]').forEach(p => p.setAttribute('d', geom.d));
    g.querySelector('path[data-cable-tp]')?.setAttribute('d', geom.textD);
    const setPt = (sel, x, y) => { const el = g.querySelector(sel); if (el) { el.setAttribute('cx', x); el.setAttribute('cy', y); } };
    setPt('[data-cable-handle="start"]', geom.sx, geom.sy);
    setPt('[data-cable-handle="end"]', geom.ex, geom.ey);
    (c.waypoints || []).forEach((wp, i) => setPt(`[data-wp-index="${i}"]`, wp.x, wp.y));
    geom.midpoints.forEach(mp => g.querySelector(`[data-wp-add="${mp.index}"]`)?.setAttribute('transform', `translate(${mp.x}, ${mp.y})`));
  },
  updateConnectedCablesDom(entityId) {
    const g = this.getVisibleGraph();
    g.visibleCables.forEach(c => { if (c.from === entityId || c.to === entityId) this.updateSingleCableDom(c.id, g); });
  },

  screenToWorld(cx, cy) {
    const r = $('canvasViewport').getBoundingClientRect();
    return { x: (cx - r.left - AppState.canvas.panX) / AppState.canvas.zoom, y: (cy - r.top - AppState.canvas.panY) / AppState.canvas.zoom };
  },
  applyTransform() {
    const w = $('canvasWorld'); if (w) w.style.transform = `translate(${AppState.canvas.panX}px, ${AppState.canvas.panY}px) scale(${AppState.canvas.zoom})`;
    const l = $('zoomLevelLabel'); if (l) l.textContent = `${Math.round(AppState.canvas.zoom * 100)}%`;
  },
  zoomBy(d) {
    const r = $('canvasViewport').getBoundingClientRect();
    this.zoomTo(AppState.canvas.zoom + d, r.left + r.width / 2, r.top + r.height / 2);
  },
  zoomTo(target, cx, cy) {
    const r = $('canvasViewport').getBoundingClientRect(), oldZ = AppState.canvas.zoom;
    const newZ = Math.min(2.2, Math.max(.35, +target.toFixed(3)));
    if (newZ === oldZ) return;
    const mx = cx - r.left, my = cy - r.top;
    AppState.canvas.panX = mx - (mx - AppState.canvas.panX) * (newZ / oldZ);
    AppState.canvas.panY = my - (my - AppState.canvas.panY) * (newZ / oldZ);
    AppState.canvas.zoom = newZ; this.applyTransform();
  },
  resetView() { Object.assign(AppState.canvas, { zoom: 1, panX: 0, panY: 0 }); this.applyTransform(); },
  getContentBounds(plan = null, { includeWaypoints = false, nodePad = 0 } = {}) {
    const t = plan || PlanManager.getCurrentPlan(); if (!t) return null;
    const { visibleNodes, visibleCables } = this.getVisibleGraph(t);
    const zs = AppState.canvas.showZones ? (t.zones || []) : [], nts = AppState.canvas.showNotes ? (t.notes || []) : [];
    if (!visibleNodes.length && !zs.length && !nts.length) return null;
    const R = Config.NODE_RADIUS + nodePad;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const exp = (x1, y1, x2, y2) => { if ([x1, y1, x2, y2].every(Number.isFinite)) { minX = Math.min(minX, x1); minY = Math.min(minY, y1); maxX = Math.max(maxX, x2); maxY = Math.max(maxY, y2); } };
    zs.forEach(z => exp(z.x, z.y, z.x + (z.w || 240), z.y + (z.h || 160)));
    visibleNodes.forEach(n => exp(n.x - R, n.y - R, n.x + R, n.y + R));
    nts.forEach(nt => exp(nt.x, nt.y, nt.x + (nt.collapsed ? 36 : 192), nt.y + (nt.collapsed ? 36 : 115)));
    if (includeWaypoints) visibleCables.forEach(c => (c.waypoints || []).forEach(w => exp(w.x - 16, w.y - 16, w.x + 16, w.y + 16)));
    return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
  },
  fitToContent(plan = null) {
    const vp = $('canvasViewport'), b = vp && this.getContentBounds(plan);
    if (!b) return this.resetView();
    const vpW = vp.clientWidth || window.innerWidth, vpH = vp.clientHeight || window.innerHeight, pad = 72;
    const sc = Math.min(1, Math.max(.4, Math.min((vpW - pad * 2) / Math.max(120, b.maxX - b.minX), (vpH - pad * 2) / Math.max(120, b.maxY - b.minY))));
    AppState.canvas.zoom = +sc.toFixed(3);
    AppState.canvas.panX = Math.round(vpW / 2 - ((b.minX + b.maxX) / 2) * AppState.canvas.zoom);
    AppState.canvas.panY = Math.round(vpH / 2 - ((b.minY + b.maxY) / 2) * AppState.canvas.zoom);
    this.applyTransform();
  },
  setTool(tool) {
    if (this.interaction.mode === 'drawZone' && tool !== 'zone') this.cancelZoneDraw();
    AppState.canvas.activeTool = tool;
    $('canvasViewport')?.classList.toggle('cursor-crosshair', tool === 'zone');
    const base = 'w-full flex items-start gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer';
    ['select', 'zone', 'note'].forEach(t => {
      const b = $(`toolBtn_${t}`);
      if (b) b.className = `${base} ${t === tool ? 'border-slate-900 bg-slate-900 text-white shadow-sm' : 'border-slate-200 bg-white hover:border-slate-400 hover:shadow-xs text-slate-800'}`;
    });
    const banner = $('activeToolBanner'), text = $('activeToolBannerText'), show = tool === 'zone' || tool === 'note';
    if (banner && text) {
      if (show) text.textContent = tool === 'zone' ? '在畫布按住拖曳拉出「場地區域框」' : '點擊畫布放置「討論便利貼」';
      banner.classList.toggle('hidden', !show); banner.classList.toggle('flex', show);
    }
  },
  updateZonePreview(x1, y1, x2, y2) {
    const box = $('zonePreviewBox'), sizeLabel = $('zonePreviewSize');
    if (!box) return;
    const x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    box.style.left = `${x}px`; box.style.top = `${y}px`;
    box.style.width = `${w}px`; box.style.height = `${h}px`;
    box.classList.remove('hidden');
    if (sizeLabel) sizeLabel.textContent = `${Math.round(w)} × ${Math.round(h)}`;
  },
  cancelZoneDraw() {
    if (this.interaction.mode === 'drawZone') {
      this.interaction.mode = null;
      this.interaction.moved = false;
    }
    $('zonePreviewBox')?.classList.add('hidden');
  },

  handleCatalogDragStart(e, key) { e.dataTransfer.setData('text/plain', key); e.dataTransfer.effectAllowed = 'copyMove'; },
  placeFromCatalogCenter(key) {
    const r = $('canvasViewport').getBoundingClientRect();
    const pt = this.screenToWorld(r.left + r.width / 2 + (Math.random() - .5) * 90, r.top + r.height / 2 + (Math.random() - .5) * 90);
    this.placeFromCatalog(key, pt.x, pt.y);
  },
  placeFromCatalog(key, x, y) {
    const plan = PlanManager.getCurrentPlan(); if (!plan) return;
    if (plan.isLocked) return UIController.showToast('此方案已鎖定定案，無法新增器材');
    if (plan.nodes.some(n => n.sourceKey === key)) return UIController.showToast('此器材已在目前畫布中');
    const it = DataService.getAllCatalogItems().find(i => DataService.getSourceKey(i) === key); if (!it) return;
    HistoryManager.record(plan);
    const cat = it.category || '未分類';
    AppState.canvas.hiddenEquipmentCategories.delete(cat);
    const node = {
      id: Utils.uid('node'), sourceKey: key, isCustom: Boolean(it.customKey || it.isCustom),
      alias: it.alias, item: it.item, category: cat, location: it.location, status: it.status,
      model: it.model, manualUrl: it.manualUrl, note: it.note, iconHtml: it.iconHtml, x: Math.round(x), y: Math.round(y)
    };
    plan.nodes.push(node);
    Object.assign(AppState.canvas, { selectedEntity: { type: 'node', id: node.id }, radialMenuNodeId: null, radialHoverRoot: null });
    this.touchNodePort(node.id, false);
    PlanManager.refreshWorkspace({ canvas: true, sidebar: true, layers: true, save: true });
    EventBus.emit('canvas:action', { type: 'node:add', node });
  },
  returnNodeToCatalog(nodeId, e) {
    e?.stopPropagation();
    const plan = PlanManager.getCurrentPlan();
    if (!plan || plan.isLocked) { if (plan?.isLocked) UIController.showToast('此方案已鎖定定案'); return; }
    const node = plan.nodes.find(n => n.id === nodeId); if (!node) return;
    HistoryManager.record(plan);
    const openNodeId = InspectorController.isOpen() ? InspectorController.activeNodeId : null;
    const affectsOpenNode = openNodeId && openNodeId !== nodeId && plan.cables.some(c => (c.from === nodeId && c.to === openNodeId) || (c.to === nodeId && c.from === openNodeId));
    plan.nodes = plan.nodes.filter(n => n.id !== nodeId);
    plan.cables = plan.cables.filter(c => c.from !== nodeId && c.to !== nodeId);
    if (AppState.canvas.selectedEntity?.id === nodeId || openNodeId === nodeId) { AppState.canvas.selectedEntity = null; InspectorController.close(); }
    if (AppState.canvas.radialMenuNodeId === nodeId) Object.assign(AppState.canvas, { radialMenuNodeId: null, radialHoverRoot: null });
    this.clearNodePortState(nodeId);
    PlanManager.refreshWorkspace({ canvas: true, sidebar: true, layers: true, save: true });
    if (affectsOpenNode) InspectorController.open('node', openNodeId);
    UIController.showToast(`已歸還器材：${node.alias}`);
  },

  trackTouchPointerDown(e) {
    if (e.pointerType !== 'touch') return;
    this.touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touchPointers.size < 2) return;
    HistoryManager.cancelDrag();
    $('canvasViewport')?.classList.remove('cursor-grabbing');
    const plan = PlanManager.getCurrentPlan();
    if (plan) {
      const { mode, targetId, origX, origY, origW, origH } = this.interaction;
      if (mode === 'dragNode') {
        const n = plan.nodes.find(x => x.id === targetId); if (n) Object.assign(n, { x: origX, y: origY });
        $('sidebarReturnOverlay')?.classList.add('hidden'); this.touchNodePort(targetId, false); this.renderAll();
      } else if (mode === 'dragZone' || mode === 'resizeZone') {
        const z = plan.zones.find(x => x.id === targetId); if (z) Object.assign(z, { x: origX, y: origY, w: origW, h: origH });
        this.renderZones();
      } else if (mode === 'dragNote') {
        const nt = plan.notes.find(x => x.id === targetId); if (nt) Object.assign(nt, { x: origX, y: origY });
        this.renderNotes();
      } else if (mode === 'connectCable') {
        this.cancelCableConnect();
      } else if (mode === 'drawZone') {
        this.cancelZoneDraw();
      }
    }
    const [p0, p1] = [...this.touchPointers.values()];
    this.pinchStartDist = Math.hypot(p0.x - p1.x, p0.y - p1.y);
    this.pinchStartZoom = AppState.canvas.zoom;
    this.pinchStartWorldMid = this.screenToWorld((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
    Object.assign(this.interaction, { mode: 'touchPan', targetId: null, clearSelectionOnClick: false });
    e.stopPropagation();
  },
  handleViewportPointerDown(e) {
    if (this.touchPointers.size >= 2) return;
    if (this.interaction.mode === 'connectCable') return this.cancelCableConnect();

    const plan = PlanManager.getCurrentPlan(), tool = AppState.canvas.activeTool;
    if (tool === 'zone' && plan && !plan.isLocked) {
      if (e.target.closest?.('[data-node-id], [data-note-id], #radialMenuLayer > *, button')) return;
      const pt = this.screenToWorld(e.clientX, e.clientY);
      Object.assign(this.interaction, {
        mode: 'drawZone', targetId: null,
        startX: e.clientX, startY: e.clientY,
        origX: Math.round(pt.x), origY: Math.round(pt.y),
        origW: Math.round(pt.x), origH: Math.round(pt.y),
        moved: false
      });
      this.updateZonePreview(pt.x, pt.y, pt.x, pt.y);
      return;
    }

    if (e.target.id !== 'canvasViewport' && e.target.id !== 'canvasWorld') return;
    if (tool === 'note' && plan && !plan.isLocked) {
      HistoryManager.record(plan);
      const pt = this.screenToWorld(e.clientX, e.clientY);
      const item = { id: Utils.uid('note'), title: '討論便利貼', text: '', collapsed: false, x: Math.round(pt.x - 96), y: Math.round(pt.y - 48) };
      AppState.canvas.showNotes = true;
      plan.notes.push(item);
      AppState.canvas.selectedEntity = { type: 'note', id: item.id };
      this.setTool('select');
      PlanManager.refreshWorkspace({ canvas: true, sidebar: false, layers: true, save: true });
      EventBus.emit('canvas:action', { type: 'note:add', note: item });
      return;
    }

    // iMac（macOS / 巧控滑鼠）：於畫布空白處按住左鍵拖曳平移，未拖曳單擊則取消選取
    if (e.pointerType !== 'touch' && e.button === 0 && this.getPlatform() === 'mac') {
      this.startCanvasPan(e, true);
      return;
    }

    const prev = AppState.canvas.radialMenuNodeId;
    Object.assign(AppState.canvas, { selectedEntity: null, radialMenuNodeId: null, radialHoverRoot: null });
    if (prev) this.touchNodePort(prev, false);
    InspectorController.close(); this.renderAll();
  },
  startNodeDrag(e, nodeId) {
    if (this.touchPointers.size >= 2) return;
    e.stopPropagation();
    if (this.interaction.mode === 'connectCable') return this.finishCableConnect(nodeId);
    const plan = PlanManager.getCurrentPlan(), node = plan?.nodes.find(n => n.id === nodeId); if (!node) return;
    const now = Date.now(), dbl = this.interaction.lastTapNodeId === nodeId && (now - this.interaction.lastTapTime) < 340;
    this.interaction.lastTapNodeId = nodeId; this.interaction.lastTapTime = now;
    const prev = AppState.canvas.radialMenuNodeId;
    Object.assign(AppState.canvas, { selectedEntity: { type: 'node', id: nodeId }, radialMenuNodeId: null, radialHoverRoot: null });
    if (prev && prev !== nodeId) this.touchNodePort(prev, false);
    this.touchNodePort(nodeId, true);
    if (dbl || InspectorController.isOpen()) InspectorController.open('node', nodeId);
    if (!plan.isLocked) HistoryManager.beginDrag(plan);
    Object.assign(this.interaction, { mode: 'dragNode', targetId: nodeId, startX: e.clientX, startY: e.clientY, origX: node.x, origY: node.y, moved: false, overSidebar: false });
    this.renderNodes(); this.renderRadialMenu();
  },
  openRadialMenu(e, nodeId) {
    e.stopPropagation();
    if (PlanManager.getCurrentPlan()?.isLocked) return UIController.showToast('此方案已鎖定定案');
    const prev = AppState.canvas.radialMenuNodeId, next = prev === nodeId ? null : nodeId;
    Object.assign(AppState.canvas, { radialMenuNodeId: next, radialHoverRoot: null });
    if (prev && prev !== next) this.touchNodePort(prev, false);
    if (next) this.touchNodePort(next, true);
    this.renderNodes(); this.renderRadialMenu();
  },
  setRadialHoverRoot(rk) { if (AppState.canvas.radialHoverRoot !== rk) { AppState.canvas.radialHoverRoot = rk; this.renderNodes(); } },
  startCableFromRadial(e, nodeId, rk, bk = '') {
    e.stopPropagation();
    if (!PlanManager.getCurrentPlan()?.nodes.some(n => n.id === nodeId) || !rk) return;
    const cleanB = bk ? String(bk) : null;
    Object.assign(AppState.canvas, { radialMenuNodeId: null, radialHoverRoot: null });
    Object.assign(this.interaction, { mode: 'connectCable', targetId: nodeId, cableRoot: rk, cableBranch: cleanB });
    this.renderRadialMenu(); this.renderNodes();
    const tp = $('tempCablePath'), vis = SignalRegistry.resolveVisual(rk, cleanB);
    if (tp) { tp.setAttribute('stroke', vis.color); tp.setAttribute('stroke-dasharray', vis.dash || '6,4'); tp.classList.remove('hidden'); }
    const pt = this.screenToWorld(e.clientX, e.clientY);
    this.updateTempCable(nodeId, pt.x, pt.y);
  },
  updateTempCable(fromId, wx, wy) {
    const n = PlanManager.getCurrentPlan()?.nodes.find(x => x.id === fromId), tp = $('tempCablePath');
    if (!n || !tp) return;
    const a = Math.atan2(wy - n.y, wx - n.x), R = Config.NODE_RADIUS;
    this.hoveredNodePortAngle.set(fromId, a);
    const sx = n.x + Math.cos(a) * R, sy = n.y + Math.sin(a) * R, ctrl = Math.min(100, Math.max(30, Math.hypot(wx - sx, wy - sy) * .3));
    tp.setAttribute('d', `M ${sx} ${sy} Q ${sx + Math.cos(a) * ctrl} ${sy + Math.sin(a) * ctrl} ${wx} ${wy}`);
    this.updateNodePortPositionDom(fromId, a);
  },
  finishCableConnect(targetId) {
    const { targetId: fromId, cableRoot: rk = 'audio', cableBranch: bk = null } = this.interaction;
    const plan = PlanManager.getCurrentPlan();
    if (!fromId || !targetId || fromId === targetId || !plan || plan.isLocked) return this.cancelCableConnect();
    const fromN = plan.nodes.find(n => n.id === fromId), toN = plan.nodes.find(n => n.id === targetId);
    const ev = (fromN && toN) ? PortEngine.evaluateTarget(fromN, toN, rk, bk, plan.cables) : { status: 'ok', adapterNote: '', isBi: false };
    if (ev.status === 'block') return this.cancelCableConnect();
    this.cancelCableConnect();
    HistoryManager.record(plan);
    AppState.canvas.visibleCableRoots.add(rk);
    const cable = { id: Utils.uid('cable'), from: fromId, to: targetId, root: rk, branch: bk, note: ev.adapterNote || '', startAngle: null, endAngle: null, isBi: Boolean(ev.isBi), compatStatus: ev.status === 'warn' ? 'warn' : 'ok', waypoints: [] };
    plan.cables.push(cable);
    AppState.canvas.selectedEntity = { type: 'cable', id: cable.id };
    PlanManager.refreshWorkspace({ canvas: true, sidebar: false, layers: true, save: true });
    const openNodeId = InspectorController.isOpen() ? InspectorController.activeNodeId : null;
    if (openNodeId && (openNodeId === fromId || openNodeId === targetId)) {
      InspectorController.open('node', openNodeId);
    }
    const v = SignalRegistry.resolveVisual(rk, bk), lbl = v.branchLabel ? `${v.rootLabel} · ${v.branchLabel}` : v.rootLabel;
    UIController.showToast(ev.status === 'warn' && ev.adapterNote ? `已建立 ${lbl} 連線，${ev.adapterNote}` : `已建立 ${lbl} 連線`);
    EventBus.emit('canvas:action', { type: 'cable:add', cable });
  },
  cancelCableConnect() {
    const fromId = this.interaction.targetId;
    Object.assign(this.interaction, { mode: null, targetId: null });
    if (fromId) this.touchNodePort(fromId, false);
    const tp = $('tempCablePath'); if (tp) { tp.classList.add('hidden'); tp.setAttribute('d', ''); }
    this.renderNodes();
  },
  startCableEndDrag(e, cableId, endType) {
    const plan = PlanManager.getCurrentPlan();
    if (this.touchPointers.size >= 2 || !plan || plan.isLocked) return;
    e.stopPropagation();
    HistoryManager.beginDrag(plan);
    Object.assign(this.interaction, { mode: 'dragCableEnd', targetId: cableId, endType, moved: false });
  },
  addWaypointFromMidpoint(e, cableId, idx) {
    const plan = PlanManager.getCurrentPlan(), c = plan && !plan.isLocked && plan.cables.find(x => x.id === cableId);
    if (this.touchPointers.size >= 2 || !c) return;
    e.stopPropagation();
    HistoryManager.record(plan);
    if (!Array.isArray(c.waypoints)) c.waypoints = [];
    const pt = this.screenToWorld(e.clientX, e.clientY), wp = { x: Math.round(pt.x), y: Math.round(pt.y) };
    c.waypoints.splice(idx, 0, wp);
    Object.assign(this.interaction, { mode: 'dragWaypoint', targetId: cableId, waypointIndex: idx, startX: e.clientX, startY: e.clientY, origX: wp.x, origY: wp.y, moved: true, skipDragHistory: true, lastTapWpKey: null, lastTapWpTime: 0 });
    this.renderCables();
  },
  startWaypointDrag(e, cableId, idx) {
    const plan = PlanManager.getCurrentPlan(), c = plan && !plan.isLocked && plan.cables.find(x => x.id === cableId), wp = c?.waypoints?.[idx];
    if (this.touchPointers.size >= 2 || !wp) return;
    e.stopPropagation();
    const now = Date.now(), key = `${cableId}_${idx}`;
    if (this.interaction.lastTapWpKey === key && (now - this.interaction.lastTapWpTime) < 350) {
      this.interaction.lastTapWpKey = null; this.interaction.lastTapWpTime = 0;
      HistoryManager.record(plan);
      c.waypoints.splice(idx, 1); this.renderCables(); PlanManager.saveToStorage(); return;
    }
    HistoryManager.beginDrag(plan);
    Object.assign(this.interaction, { mode: 'dragWaypoint', targetId: cableId, waypointIndex: idx, startX: e.clientX, startY: e.clientY, origX: wp.x, origY: wp.y, moved: false, skipDragHistory: false, lastTapWpKey: key, lastTapWpTime: now });
  },
  startZoneDrag(e, zoneId, isResize = false) {
    if (AppState.canvas.activeTool === 'zone') return;
    if (this.touchPointers.size >= 2 || e.target.tagName === 'INPUT') return;
    e.stopPropagation();
    if (document.activeElement?.matches?.('[data-zone-label-input]')) document.activeElement.blur();
    const plan = PlanManager.getCurrentPlan(), z = plan?.zones.find(x => x.id === zoneId); if (!z) return;
    AppState.canvas.selectedEntity = { type: 'zone', id: zoneId };
    if (InspectorController.isOpen()) InspectorController.open('zone', zoneId);
    if (!plan.isLocked) HistoryManager.beginDrag(plan);
    Object.assign(this.interaction, { mode: isResize ? 'resizeZone' : 'dragZone', targetId: zoneId, startX: e.clientX, startY: e.clientY, origX: z.x, origY: z.y, origW: z.w, origH: z.h, moved: false });
    this.renderZones();
  },
  startNoteDrag(e, noteId) {
    if (this.touchPointers.size >= 2) return;
    if (this.interaction.mode === 'connectCable') { e.preventDefault(); e.stopPropagation(); return this.finishCableConnect(noteId); }
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
    e.stopPropagation();
    const plan = PlanManager.getCurrentPlan(), nt = plan?.notes.find(x => x.id === noteId); if (!nt) return;
    AppState.canvas.selectedEntity = { type: 'note', id: noteId };
    if (!plan.isLocked) HistoryManager.beginDrag(plan);
    Object.assign(this.interaction, { mode: 'dragNote', targetId: noteId, startX: e.clientX, startY: e.clientY, origX: nt.x, origY: nt.y, moved: false });
  },
  handleNoteInputPointerDown(e, noteId) {
    if (this.interaction.mode === 'connectCable') { e.preventDefault(); e.stopPropagation(); return this.finishCableConnect(noteId); }
    e.stopPropagation();
  },

  handleWindowPointerMove(e) {
    if (e.pointerType === 'touch' && this.touchPointers.has(e.pointerId)) this.touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touchPointers.size >= 2 && this.interaction.mode === 'touchPan') {
      const [p0, p1] = [...this.touchPointers.values()], r = $('canvasViewport').getBoundingClientRect();
      const dist = Math.hypot(p0.x - p1.x, p0.y - p1.y);
      if (this.pinchStartDist > 0) AppState.canvas.zoom = Math.min(2.2, Math.max(.35, +(this.pinchStartZoom * (dist / this.pinchStartDist)).toFixed(3)));
      if (this.pinchStartWorldMid) {
        AppState.canvas.panX = ((p0.x + p1.x) / 2 - r.left) - this.pinchStartWorldMid.x * AppState.canvas.zoom;
        AppState.canvas.panY = ((p0.y + p1.y) / 2 - r.top) - this.pinchStartWorldMid.y * AppState.canvas.zoom;
      }
      return this.applyTransform();
    }
    const { mode, targetId, startX, startY, origX, origY, origW, origH, endType } = this.interaction;
    if (!mode || mode === 'touchPan') return;

    // 畫布平移（PC 中鍵拖曳 / iMac 空白處左鍵拖曳），方案鎖定時亦可使用
    if (mode === 'panCanvas') {
      const rawDx = e.clientX - startX, rawDy = e.clientY - startY;
      if (Math.hypot(rawDx, rawDy) > 3) this.interaction.moved = true;
      AppState.canvas.panX = Math.round(origX + rawDx);
      AppState.canvas.panY = Math.round(origY + rawDy);
      return this.applyTransform();
    }

    const plan = PlanManager.getCurrentPlan();
    if (!plan) return;
    const dx = (e.clientX - startX) / AppState.canvas.zoom, dy = (e.clientY - startY) / AppState.canvas.zoom;

    if (mode === 'connectCable') {
      const pt = this.screenToWorld(e.clientX, e.clientY); return this.updateTempCable(targetId, pt.x, pt.y);
    }
    if (mode === 'dragCableEnd') {
      const c = plan.cables.find(x => x.id === targetId); if (!c) return;
      const epId = endType === 'start' ? c.from : c.to;
      const n = plan.nodes.find(x => x.id === epId), nt = !n && plan.notes.find(x => x.id === epId);
      const ep = n ? { ...n, _endpointType: 'node' } : (nt ? { ...nt, _endpointType: 'note' } : null); if (!ep) return;
      const g = this.getEndpointGeometry(ep), pt = this.screenToWorld(e.clientX, e.clientY);
      c[endType === 'start' ? 'startAngle' : 'endAngle'] = Math.atan2(pt.y - g.cy, pt.x - g.cx);
      this.interaction.moved = true;
      return this.updateSingleCableDom(c.id);
    }
    if (plan.isLocked) return;
    if (mode !== 'drawZone' && Math.hypot(dx, dy) > 3) this.interaction.moved = true;

    if (mode === 'dragNode') {
      const n = plan.nodes.find(x => x.id === targetId);
      if (n) {
        n.x = Math.round(origX + dx); n.y = Math.round(origY + dy);
        const el = document.querySelector(`[data-node-id="${n.id}"]`);
        if (el) { el.style.left = `${n.x - Config.NODE_RADIUS}px`; el.style.top = `${n.y - Config.NODE_RADIUS}px`; }
        this.updateConnectedCablesDom(n.id);
      }
      const sb = $('equipmentSidebar');
      if (sb && AppState.sidebarVisible) {
        const r = sb.getBoundingClientRect();
        this.interaction.overSidebar = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        $('sidebarReturnOverlay')?.classList.toggle('hidden', !this.interaction.overSidebar);
      }
    } else if (mode === 'dragWaypoint') {
      const c = plan.cables.find(x => x.id === targetId), wp = c?.waypoints?.[this.interaction.waypointIndex];
      if (wp) { wp.x = Math.round(origX + dx); wp.y = Math.round(origY + dy); this.updateSingleCableDom(c.id); }
    } else if (mode === 'dragZone' || mode === 'resizeZone') {
      const z = plan.zones.find(x => x.id === targetId), el = z && document.querySelector(`[data-zone-id="${z.id}"]`);
      if (!z) return;
      if (mode === 'dragZone') { z.x = Math.round(origX + dx); z.y = Math.round(origY + dy); if (el) { el.style.left = `${z.x}px`; el.style.top = `${z.y}px`; } }
      else { z.w = Math.max(120, Math.round(origW + dx)); z.h = Math.max(90, Math.round(origH + dy)); if (el) { el.style.width = `${z.w}px`; el.style.height = `${z.h}px`; } }
    } else if (mode === 'drawZone') {
      const pt = this.screenToWorld(e.clientX, e.clientY);
      this.interaction.origW = Math.round(pt.x);
      this.interaction.origH = Math.round(pt.y);
      if (Math.hypot(pt.x - origX, pt.y - origY) > 16) this.interaction.moved = true;
      this.updateZonePreview(origX, origY, pt.x, pt.y);
    } else if (mode === 'dragNote') {
      const nt = plan.notes.find(x => x.id === targetId);
      if (nt) {
        nt.x = Math.round(origX + dx); nt.y = Math.round(origY + dy);
        const el = document.querySelector(`[data-note-id="${nt.id}"]`);
        if (el) { el.style.left = `${nt.x}px`; el.style.top = `${nt.y}px`; }
        this.updateConnectedCablesDom(nt.id);
      }
    }
  },
  handleWindowPointerUp(e) {
    if (e.pointerType === 'touch') this.touchPointers.delete(e.pointerId);
    const { mode, targetId, moved, overSidebar, origX, origY, skipDragHistory, clearSelectionOnClick } = this.interaction; if (!mode) return;
    if (mode === 'touchPan') { if (!this.touchPointers.size) { this.interaction.mode = null; this.pinchStartWorldMid = null; } return; }
    if (mode === 'panCanvas') {
      $('canvasViewport')?.classList.remove('cursor-grabbing');
      const shouldClear = clearSelectionOnClick && !moved;
      Object.assign(this.interaction, { mode: null, targetId: null, clearSelectionOnClick: false });
      if (shouldClear) {
        const prev = AppState.canvas.radialMenuNodeId;
        Object.assign(AppState.canvas, { selectedEntity: null, radialMenuNodeId: null, radialHoverRoot: null });
        if (prev) this.touchNodePort(prev, false);
        InspectorController.close();
        this.renderAll();
      }
      return;
    }
    if (mode === 'connectCable') {
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-node-id], [data-note-id]');
      const id = hit?.getAttribute('data-node-id') || hit?.getAttribute('data-note-id');
      if (id && id !== targetId) this.finishCableConnect(id);
      return;
    }
    if (mode === 'dragNode') {
      $('sidebarReturnOverlay')?.classList.add('hidden');
      if (overSidebar) {
        const n = PlanManager.getCurrentPlan()?.nodes.find(x => x.id === targetId);
        if (n) { n.x = origX; n.y = origY; }
        HistoryManager.cancelDrag();
        this.interaction.mode = null; this.interaction.overSidebar = false;
        return this.returnNodeToCatalog(targetId);
      }
      if (targetId) this.touchNodePort(targetId, false);
      HistoryManager.commitDrag(moved);
      if (moved) PlanManager.saveToStorage();
    } else if (mode === 'dragNote') {
      const nt = PlanManager.getCurrentPlan()?.notes.find(x => x.id === targetId);
      if (nt?.collapsed && !moved) { HistoryManager.cancelDrag(); this.toggleNoteCollapse(nt.id); }
      else { HistoryManager.commitDrag(moved); if (moved) PlanManager.saveToStorage(); }
    } else if (mode === 'dragCableEnd' || mode === 'dragZone' || mode === 'resizeZone') {
      HistoryManager.commitDrag(moved);
      if (moved) PlanManager.saveToStorage();
    } else if (mode === 'dragWaypoint') {
      if (!skipDragHistory) HistoryManager.commitDrag(moved);
      if (moved) PlanManager.saveToStorage();
      this.interaction.waypointIndex = -1;
      this.interaction.skipDragHistory = false;
    } else if (mode === 'drawZone') {
      $('zonePreviewBox')?.classList.add('hidden');
      const plan = PlanManager.getCurrentPlan();
      if (plan && !plan.isLocked && moved) {
        HistoryManager.record(plan);
        const x1 = this.interaction.origX, y1 = this.interaction.origY;
        const x2 = this.interaction.origW, y2 = this.interaction.origH;
        const zone = {
          id: Utils.uid('zone'),
          label: '場地區域（按我編輯）',
          x: Math.round(Math.min(x1, x2)),
          y: Math.round(Math.min(y1, y2)),
          w: Math.round(Math.max(120, Math.abs(x2 - x1))),
          h: Math.round(Math.max(90, Math.abs(y2 - y1)))
        };
        AppState.canvas.showZones = true;
        plan.zones.push(zone);
        AppState.canvas.selectedEntity = { type: 'zone', id: zone.id };
        this.setTool('select');
        PlanManager.refreshWorkspace({ canvas: true, sidebar: false, layers: true, save: true });
        EventBus.emit('canvas:action', { type: 'zone:add', zone });
      }
    }
    Object.assign(this.interaction, { mode: null, targetId: null });
  },

  computeCableAngleMap(cables, epMap) {
    const map = new Map(), groups = new Map();
    cables.forEach(c => {
      const k = c.from < c.to ? `${c.from}__${c.to}` : `${c.to}__${c.from}`;
      (groups.get(k) || groups.set(k, []).get(k)).push(c);
    });
    cables.forEach(c => {
      const a = epMap.get(c.from), b = epMap.get(c.to); if (!a || !b) return;
      const ga = this.getEndpointGeometry(a), gb = this.getEndpointGeometry(b), wps = Array.isArray(c.waypoints) ? c.waypoints : [];
      let aS, aE;
      if (wps.length) {
        aS = Math.atan2(wps[0].y - ga.cy, wps[0].x - ga.cx);
        aE = Math.atan2(wps.at(-1).y - gb.cy, wps.at(-1).x - gb.cx);
      } else {
        const g = groups.get(c.from < c.to ? `${c.from}__${c.to}` : `${c.to}__${c.from}`) || [c];
        const sp = g.length > 1 ? (g.indexOf(c) - (g.length - 1) / 2) * .28 : 0, dir = c.from < c.to ? 1 : -1;
        aS = Math.atan2(gb.cy - ga.cy, gb.cx - ga.cx) + sp * dir;
        aE = Math.atan2(ga.cy - gb.cy, ga.cx - gb.cx) - sp * dir;
      }
      map.set(c.id, { startAngle: typeof c.startAngle === 'number' ? c.startAngle : aS, endAngle: typeof c.endAngle === 'number' ? c.endAngle : aE });
    });
    return map;
  },
  getDefaultPortAngleForNode(id, cables, angleMap) {
    if (this.hoveredNodePortAngle.has(id)) return this.hoveredNodePortAngle.get(id);
    const out = cables.find(c => c.from === id);
    return (out && angleMap.get(out.id)?.startAngle) ?? 0;
  },
  updateNodePortPositionDom(id, a) {
    const dot = document.querySelector(`[data-port-for="${id}"]`); if (!dot) return;
    const R = Config.NODE_RADIUS;
    dot.style.left = `${R + Math.cos(a) * R}px`; dot.style.top = `${R + Math.sin(a) * R}px`;
  },
  handleNodeMouseMove(e, id) {
    if (this.interaction.mode) return;
    const n = PlanManager.getCurrentPlan()?.nodes.find(x => x.id === id); if (!n) return;
    const pt = this.screenToWorld(e.clientX, e.clientY), dx = pt.x - n.x, dy = pt.y - n.y, a = Math.atan2(dy, dx);
    this.hoveredNodePortAngle.set(id, a); this.updateNodePortPositionDom(id, a);
    const onRing = Math.hypot(dx, dy) >= Config.NODE_RADIUS * .45 || Boolean(e.target.closest?.('.port-dot'));
    if (onRing && !this.portHoverNodes.has(id)) { this.portHoverNodes.add(id); this.syncNodePortVisibilityDom(id); }
    else if (!onRing && this.portHoverNodes.delete(id)) this.syncNodePortVisibilityDom(id);
  },
  handleNodeMouseLeave(id) { if (this.portHoverNodes.delete(id)) this.syncNodePortVisibilityDom(id); },

  renderAll() {
    const g = this.getVisibleGraph();
    this.renderZones(); this.renderCables(g); this.renderNodes(g); this.renderNotes(); this.renderRadialMenu(g);
  },
  renderZones() {
    const layer = $('zonesLayer'), plan = PlanManager.getCurrentPlan(); if (!layer || !plan) return;
    const ro = plan.isLocked ? 'readonly' : '';
    layer.innerHTML = AppState.canvas.showZones ? plan.zones.map(z => {
      const sel = AppState.canvas.selectedEntity?.type === 'zone' && AppState.canvas.selectedEntity?.id === z.id;
      return `<div data-zone-id="${z.id}" style="left:${z.x}px;top:${z.y}px;width:${z.w}px;height:${z.h}px;" onpointerdown="CanvasController.startZoneDrag(event,'${z.id}',false)" ondblclick="InspectorController.open('zone','${z.id}')"
        class="pointer-events-auto absolute rounded-2xl border-2 border-dashed ${sel ? 'border-slate-700 bg-slate-200/45 shadow-sm' : 'border-slate-300/90 bg-slate-100/55'} transition-colors cursor-move group">
        <div class="px-2.5 py-1.5 flex items-center justify-between gap-1.5">
          <input type="text" data-zone-label-input value="${escAttr(z.label)}" placeholder="場地區域（按我編輯）" ${ro}
            onpointerdown="event.stopPropagation()" ondblclick="event.stopPropagation()" onfocus="CanvasController.handleZoneLabelFocus(this)"
            oninput="CanvasController.updateZoneLabelInline('${z.id}',this.value)" onblur="CanvasController.commitZoneLabelInline('${z.id}',this)"
            onkeydown="CanvasController.handleZoneLabelKeydown(event,this)" title="點擊直接編輯區域名稱"
            class="min-w-0 flex-1 bg-transparent hover:bg-white/60 focus:bg-white/95 border border-transparent focus:border-slate-400 rounded-md px-1.5 py-0.5 text-xs font-bold text-slate-700 placeholder:text-slate-400 focus:outline-none select-text cursor-text transition-colors" />
          <button type="button" onpointerdown="event.stopPropagation()" onclick="event.stopPropagation();CanvasController.deleteZone('${z.id}')" title="移除區域框" class="opacity-0 group-hover:opacity-100 w-5 h-5 rounded-md hover:bg-rose-100 text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0 cursor-pointer transition-opacity"><span class="material-icons icon-xs">close</span></button>
        </div>
        <div onpointerdown="CanvasController.startZoneDrag(event,'${z.id}',true)" title="拖曳調整大小" class="absolute bottom-1 right-1 w-4 h-4 rounded-sm cursor-nwse-resize flex items-center justify-center text-slate-400 hover:text-slate-700"><span class="material-icons icon-xs">south_east</span></div>
      </div>`;
    }).join('') : '';
  },
  handleZoneLabelFocus(el) { if (el && !el.readOnly && ['場地區域（按我編輯）', '場地區域（點擊編輯）'].includes(el.value.trim())) requestAnimationFrame(() => el.select()); },
  updateZoneLabelInline(id, val, el = null) {
    const plan = PlanManager.getCurrentPlan(), z = plan && !plan.isLocked && plan.zones.find(x => x.id === id);
    if (!z) return;
    const next = el ? (String(el.value ?? '').trim() || '場地區域（按我編輯）') : val;
    if (z.label !== next) {
      HistoryManager.recordText(`zone_label_${id}`, plan);
      z.label = next;
      PlanManager.saveToStorage();
    }
    if (el && el.value !== z.label) el.value = z.label;
  },
  commitZoneLabelInline(id, el) { this.updateZoneLabelInline(id, el?.value, el); },
  handleZoneLabelKeydown(e, el) { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); el.blur(); } },
  deleteZone(id) {
    const plan = PlanManager.getCurrentPlan(); if (!plan || plan.isLocked) return;
    if (!plan.zones.some(z => z.id === id)) return;
    HistoryManager.record(plan);
    plan.zones = plan.zones.filter(z => z.id !== id);
    if (AppState.canvas.selectedEntity?.id === id) InspectorController.close();
    this.renderZones(); LayerController.render(); PlanManager.saveToStorage();
  },

  renderCables(graph = null) {
    const group = $('cablesGroup'), plan = PlanManager.getCurrentPlan(); if (!group || !plan) return;
    const { visibleEndpointMap, visibleCables, angleMap } = graph || this.getVisibleGraph(plan);
    group.innerHTML = visibleCables.map(c => {
      const fE = visibleEndpointMap.get(c.from), tE = visibleEndpointMap.get(c.to); if (!fE || !tE) return '';
      const { startAngle, endAngle } = angleMap.get(c.id) || { startAngle: 0, endAngle: Math.PI }, wps = Array.isArray(c.waypoints) ? c.waypoints : [];
      const g = this.computeCableGeometry(fE, tE, startAngle, endAngle, 0, 0, wps), v = SignalRegistry.resolveVisual(c.root, c.branch);
      const sel = AppState.canvas.selectedEntity?.type === 'cable' && AppState.canvas.selectedEntity?.id === c.id;
      const mUrl = `url(#${v.markerId})`;
      const textHtml = (AppState.canvas.showCableLabels && v.branchLabel) ? `
        <path id="cable-tp-${c.id}" data-cable-tp="1" d="${g.textD}" fill="none" />
        <text dy="-5" font-size="10" font-weight="600" fill="${v.color}" text-anchor="middle" class="pointer-events-none select-none" style="paint-order:stroke;stroke:#f8fafc;stroke-width:3.5px;stroke-linejoin:round;"><textPath href="#cable-tp-${c.id}" startOffset="50%">${esc(v.branchLabel)}</textPath></text>` : '';
      const ctrlHtml = (sel && !plan.isLocked) ? `
        <circle data-cable-handle="start" cx="${g.sx}" cy="${g.sy}" r="5.5" fill="${v.color}" stroke="#fff" stroke-width="2" class="cursor-grab" onpointerdown="CanvasController.startCableEndDrag(event,'${c.id}','start')" />
        <circle data-cable-handle="end" cx="${g.ex}" cy="${g.ey}" r="5.5" fill="#fff" stroke="${v.color}" stroke-width="2.2" class="cursor-grab" onpointerdown="CanvasController.startCableEndDrag(event,'${c.id}','end')" />
        ${g.midpoints.map(mp => `<g data-wp-add="${mp.index}" transform="translate(${mp.x}, ${mp.y})" class="cursor-pointer" onpointerdown="CanvasController.addWaypointFromMidpoint(event,'${c.id}',${mp.index})"><title>點按或拖曳新增轉折點</title><circle r="9" fill="#fff" stroke="#6366f1" stroke-width="1.8" stroke-dasharray="2.5,2.2" /><path d="M -3.5 0 L 3.5 0 M 0 -3.5 L 0 3.5" stroke="#4f46e5" stroke-width="1.8" stroke-linecap="round" /></g>`).join('')}
        ${wps.map((w, i) => `<circle data-wp-index="${i}" cx="${w.x}" cy="${w.y}" r="6.5" fill="#f97316" stroke="#fff" stroke-width="2.5" style="filter:drop-shadow(0 1px 3px rgba(15,23,42,.22));" class="cursor-grab active:cursor-grabbing" onpointerdown="CanvasController.startWaypointDrag(event,'${c.id}',${i})"><title>拖曳調整轉角 · 連按兩下移除轉折點</title></circle>`).join('')}` : '';
      return `<g data-cable-id="${c.id}" class="pointer-events-auto cursor-pointer" onclick="event.stopPropagation();CanvasController.selectCable('${c.id}')">
        <path data-cable-line="hit" d="${g.d}" fill="none" stroke="transparent" stroke-width="14" />
        <path id="cable-path-${c.id}" data-cable-line="stroke" d="${g.d}" fill="none" stroke="${v.color}" stroke-width="${sel ? 3.5 : 2.6}" stroke-linejoin="round" stroke-linecap="round" ${v.dash ? `stroke-dasharray="${v.dash}"` : ''} ${c.isBi ? `marker-start="${mUrl}"` : ''} marker-end="${mUrl}" class="${v.animated ? 'cable-animated' : ''}" />
        ${textHtml}${ctrlHtml}
      </g>`;
    }).join('');
  },
  selectCable(id) {
    Object.assign(AppState.canvas, { selectedEntity: { type: 'cable', id }, radialMenuNodeId: null, radialHoverRoot: null });
    InspectorController.open('cable', id);
    this.renderCables(); this.renderNodes(); this.renderRadialMenu();
  },

  renderNodes(graph = null) {
    const layer = $('nodesLayer'), plan = PlanManager.getCurrentPlan(); if (!layer || !plan) return;
    const { visibleNodes, visibleCables, angleMap } = graph || this.getVisibleGraph(plan), R = Config.NODE_RADIUS;
    const conn = this.interaction.mode === 'connectCable', fromN = conn ? plan.nodes.find(n => n.id === this.interaction.targetId) : null;
    const actRoot = conn ? this.interaction.cableRoot : AppState.canvas.radialHoverRoot;
    const actSrc = conn ? this.interaction.targetId : AppState.canvas.radialMenuNodeId;

    layer.innerHTML = visibleNodes.map(n => {
      const sel = AppState.canvas.selectedEntity?.type === 'node' && AppState.canvas.selectedEntity?.id === n.id;
      const a = this.getDefaultPortAngleForNode(n.id, visibleCables, angleMap);
      let tCls = '', fullHtml = '';
      if (conn && fromN && n.id !== fromN.id) {
        const ev = PortEngine.evaluateTarget(fromN, n, this.interaction.cableRoot, this.interaction.cableBranch, plan.cables);
        tCls = `target-${ev.status}`;
        if (ev.status === 'block' && ev.isFull) fullHtml = '<span class="node-full-badge">FULL</span>';
      } else if (actRoot && n.id !== actSrc && PortEngine.isNodeRootInputFull(n, actRoot, plan.cables)) {
        fullHtml = '<span class="node-full-badge">FULL</span>';
      }
      return `<div data-node-id="${n.id}" style="left:${n.x - R}px;top:${n.y - R}px;width:${R * 2}px;height:${R * 2}px;"
        onpointerdown="CanvasController.startNodeDrag(event,'${n.id}')" onmousemove="CanvasController.handleNodeMouseMove(event,'${n.id}')" onmouseleave="CanvasController.handleNodeMouseLeave('${n.id}')"
        class="canvas-node pointer-events-auto absolute rounded-full bg-white flex flex-col items-center justify-center cursor-grab active:cursor-grabbing ${sel ? 'node-selected' : ''} ${this.isNodePortVisible(n.id) ? 'port-visible' : ''} ${tCls}" title="${esc(n.alias)}（連按兩下檢視屬性）">
        ${fullHtml}
        <div class="node-ring w-full h-full rounded-full bg-white flex flex-col items-center justify-center gap-0.5 px-1.5 text-center overflow-hidden" style="border:2.5px solid ${Config.CATEGORY_COLORS[n.category] || '#334155'};">
          <div class="node-icon-neutral flex items-center justify-center shrink-0 leading-none">${n.iconHtml}</div>
          <div class="node-label-clamp text-[10px] font-semibold text-slate-800 leading-[1.15] w-full break-words pointer-events-none">${esc(n.alias)}</div>
        </div>
        <div class="node-quick-actions absolute -top-2 -right-2">
          <button type="button" onclick="CanvasController.returnNodeToCatalog('${n.id}',event)" onpointerdown="event.stopPropagation()" title="從畫布移除並歸還器材庫" class="w-5 h-5 rounded-full bg-slate-800 hover:bg-rose-600 text-white flex items-center justify-center shadow-sm cursor-pointer transition-colors"><span class="material-icons icon-xs">close</span></button>
        </div>
        <button type="button" data-port-for="${n.id}" style="left:${R + Math.cos(a) * R}px;top:${R + Math.sin(a) * R}px;" onclick="CanvasController.openRadialMenu(event,'${n.id}')" onpointerdown="event.stopPropagation()" title="點選選擇連線訊號並拉線"
          class="port-dot absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-900 hover:bg-indigo-600 text-white border-2 border-white shadow-sm flex items-center justify-center cursor-pointer z-10"><span class="material-icons icon-xs">add</span></button>
      </div>`;
    }).join('');
  },
  renderRadialMenu(graph = null) {
    const layer = $('radialMenuLayer'), nodeId = AppState.canvas.radialMenuNodeId, plan = PlanManager.getCurrentPlan();
    const node = nodeId && plan?.nodes.find(n => n.id === nodeId);
    if (!layer || !node) { if (layer) layer.innerHTML = ''; return; }
    const R = Config.NODE_RADIUS, { visibleCables, angleMap } = graph || this.getVisibleGraph(plan);
    const a = this.getDefaultPortAngleForNode(nodeId, visibleCables, angleMap), cos = Math.cos(a), sin = Math.sin(a);
    const { groups } = PortEngine.getAvailableSourceOptions(node, plan.cables);
    if (!groups.length) {
      layer.innerHTML = `<div style="left:${node.x + cos * (R + 62)}px;top:${node.y + sin * (R + 34)}px;" onpointerdown="event.stopPropagation()" class="radial-grid-menu pointer-events-auto absolute px-3 py-1.5 rounded-xl bg-slate-900/95 text-white shadow-lg text-[11px] font-medium whitespace-nowrap">無可用輸出端</div>`;
      return;
    }
    const halfW = Math.min(180, Math.max(46, groups.length * 40 + 10));
    const halfH = Math.min(130, 18 + Math.max(1, ...groups.map(g => g.branches.length)) * 14);
    const off = Math.min(Math.abs(cos) > 1e-4 ? halfW / Math.abs(cos) : Infinity, Math.abs(sin) > 1e-4 ? halfH / Math.abs(sin) : Infinity) + 14;
    layer.innerHTML = `
      <div style="left:${node.x + cos * (R + off)}px;top:${node.y + sin * (R + off)}px;" onpointerdown="event.stopPropagation()" class="radial-grid-menu pointer-events-auto absolute p-2 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-xl flex items-start gap-2 max-w-[360px] overflow-x-auto">
        ${groups.map(g => `
          <div class="flex flex-col gap-1 min-w-[66px]" onmouseenter="CanvasController.setRadialHoverRoot('${escAttr(g.rootKey)}')" onmouseleave="CanvasController.setRadialHoverRoot(null)">
            <div class="px-1.5 py-0.5 text-[11px] font-bold text-center border-b-2 whitespace-nowrap" style="color:${g.color};border-color:${g.color};">${esc(g.label)}</div>
            <div class="flex flex-col gap-1">
              ${g.branches.map(b => `<button type="button" onpointerdown="CanvasController.startCableFromRadial(event,'${nodeId}','${escAttr(g.rootKey)}','${escAttr(b.branchKey)}')" class="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-900 hover:text-white hover:border-slate-900 text-[11px] font-medium text-slate-700 text-center whitespace-nowrap transition-colors cursor-pointer">${esc(b.label)}</button>`).join('')}
            </div>
          </div>`).join('')}
      </div>`;
  },

  renderNotes() {
    const layer = $('notesLayer'), plan = PlanManager.getCurrentPlan(); if (!layer || !plan) return;
    const ro = plan.isLocked ? 'readonly' : '';
    layer.innerHTML = AppState.canvas.showNotes ? plan.notes.map(nt => {
      const title = nt.title ?? '討論便利貼';
      if (nt.collapsed) return `<div data-note-id="${nt.id}" style="left:${nt.x}px;top:${nt.y}px;" onpointerdown="CanvasController.startNoteDrag(event,'${nt.id}')" title="${escAttr([title || '討論便利貼', nt.text?.slice(0, 40)].filter(Boolean).join('：'))}（點選展開，拖曳移動）" class="pointer-events-auto absolute w-9 h-9 rounded-xl bg-amber-100/95 hover:bg-amber-200/95 border border-amber-300 shadow-md text-amber-900 flex items-center justify-center cursor-pointer transition-colors"><span class="material-icons">sticky_note_2</span></div>`;
      return `<div data-note-id="${nt.id}" style="left:${nt.x}px;top:${nt.y}px;" onpointerdown="CanvasController.startNoteDrag(event,'${nt.id}')" class="pointer-events-auto absolute w-48 rounded-xl bg-amber-50/95 border border-amber-300/90 shadow-md overflow-hidden cursor-move">
        <div class="px-1.5 py-1 bg-amber-200/75 flex items-center gap-1 text-amber-900">
          <button type="button" onpointerdown="event.stopPropagation()" onclick="CanvasController.toggleNoteCollapse('${nt.id}',event)" title="折疊便利貼" class="w-5 h-5 rounded hover:bg-amber-300/80 flex items-center justify-center shrink-0 cursor-pointer"><span class="material-icons icon-sm">sticky_note_2</span></button>
          <input type="text" value="${escAttr(title)}" placeholder="討論便利貼" ${ro} onpointerdown="CanvasController.handleNoteInputPointerDown(event,'${nt.id}')" oninput="CanvasController.updateNoteField('${nt.id}','title',this.value)" class="min-w-0 flex-1 bg-transparent text-[11px] font-bold text-amber-900 placeholder:text-amber-700/60 focus:outline-none focus:bg-amber-50/70 rounded px-1 py-0.5 select-text cursor-text">
          <button type="button" onpointerdown="event.stopPropagation()" onclick="CanvasController.deleteNote('${nt.id}',event)" title="刪除便利貼" class="w-5 h-5 rounded hover:bg-amber-300/80 flex items-center justify-center shrink-0 cursor-pointer"><span class="material-icons icon-xs">close</span></button>
        </div>
        <textarea rows="3" placeholder="在此輸入走線備註或討論事項..." ${ro} onpointerdown="CanvasController.handleNoteInputPointerDown(event,'${nt.id}')" oninput="CanvasController.updateNoteField('${nt.id}','text',this.value)" class="w-full p-2 bg-transparent text-xs text-amber-950 placeholder:text-amber-800/45 focus:outline-none resize-none leading-snug select-text cursor-text">${esc(nt.text || '')}</textarea>
      </div>`;
    }).join('') : '';
  },
  updateNoteField(id, field, val) {
    const plan = PlanManager.getCurrentPlan(), nt = plan && !plan.isLocked && plan.notes.find(x => x.id === id);
    if (nt && nt[field] !== val) {
      HistoryManager.recordText(`note_${field}_${id}`, plan);
      nt[field] = val;
      PlanManager.saveToStorage();
    }
  },
  toggleNoteCollapse(id, e) {
    e?.stopPropagation();
    const plan = PlanManager.getCurrentPlan(), nt = plan?.notes.find(x => x.id === id); if (!nt) return;
    if (!plan.isLocked) HistoryManager.record(plan);
    nt.collapsed = !nt.collapsed; this.renderNotes(); this.renderCables();
    if (!plan.isLocked) PlanManager.saveToStorage();
  },
  deleteNote(id, e) {
    e?.stopPropagation();
    const plan = PlanManager.getCurrentPlan(); if (!plan || plan.isLocked) return;
    if (!plan.notes.some(n => n.id === id)) return;
    HistoryManager.record(plan);
    const openNodeId = InspectorController.isOpen() ? InspectorController.activeNodeId : null;
    const dropped = plan.cables.filter(c => c.from === id || c.to === id);
    const dropCables = new Set(dropped.map(c => c.id));
    const affectsOpenNode = openNodeId && dropped.some(c => c.from === openNodeId || c.to === openNodeId);
    plan.notes = plan.notes.filter(n => n.id !== id);
    plan.cables = plan.cables.filter(c => !dropCables.has(c.id));
    const sel = AppState.canvas.selectedEntity;
    if (sel?.id === id || (sel?.type === 'cable' && dropCables.has(sel.id))) { AppState.canvas.selectedEntity = null; InspectorController.close(); }
    this.renderNotes(); this.renderCables(); LayerController.render(); PlanManager.saveToStorage();
    if (affectsOpenNode && InspectorController.isOpen()) InspectorController.open('node', openNodeId);
  }
};
