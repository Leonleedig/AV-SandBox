/* ============================================================================
 * [HISTORY] 50 步快照式復原／重做管理器（各方案分頁獨立、記憶體暫存）
 * ============================================================================ */
import { $, AppState } from './core.js';
import { PlanManager } from './domain.js';
import { InspectorController, UIController } from './ui.js';

export const HistoryManager = {
  MAX_STEPS: 50,
  TEXT_DEBOUNCE_MS: 700,
  stacks: new Map(),
  pendingDrag: null,
  typingKey: null,
  typingTimer: null,

  getStack(planId) {
    if (!planId) return null;
    return this.stacks.get(planId) || this.stacks.set(planId, { past: [], future: [] }).get(planId);
  },

  takeSnapshot(plan) {
    return structuredClone({
      nodes: plan.nodes || [],
      cables: plan.cables || [],
      zones: plan.zones || [],
      notes: plan.notes || []
    });
  },

  applySnapshot(plan, snap) {
    const copy = structuredClone(snap);
    plan.nodes = copy.nodes;
    plan.cables = copy.cables;
    plan.zones = copy.zones;
    plan.notes = copy.notes;
  },

  resetTyping() {
    clearTimeout(this.typingTimer);
    this.typingTimer = null;
    this.typingKey = null;
  },

  pushPast(planId, snap) {
    const st = this.getStack(planId);
    if (!st) return;
    st.past.push(snap);
    if (st.past.length > this.MAX_STEPS) st.past.shift();
    st.future.length = 0;
    this.syncButtons();
  },

  // 離散操作（在修改資料前呼叫）
  record(plan = null) {
    const p = plan || PlanManager.getCurrentPlan();
    if (!p || p.isLocked) return;
    this.resetTyping();
    this.pendingDrag = null;
    this.pushPast(p.id, this.takeSnapshot(p));
  },

  // 連續拖曳（pointerdown 暫存起點、pointerup 確認移動才正式記步）
  beginDrag(plan = null) {
    const p = plan || PlanManager.getCurrentPlan();
    if (!p || p.isLocked) { this.pendingDrag = null; return; }
    this.resetTyping();
    this.pendingDrag = { planId: p.id, snap: this.takeSnapshot(p) };
  },

  commitDrag(changed = true) {
    const pending = this.pendingDrag;
    this.pendingDrag = null;
    if (!changed || !pending) return;
    this.pushPast(pending.planId, pending.snap);
  },

  cancelDrag() {
    this.pendingDrag = null;
  },

  // 文字輸入（首字即時記步、700ms 內同欄位連續鍵入合併為單一步驟）
  recordText(key, plan = null) {
    const p = plan || PlanManager.getCurrentPlan();
    if (!p || p.isLocked) return;
    const fullKey = `${p.id}::${key}`;
    if (this.typingKey !== fullKey) {
      this.pendingDrag = null;
      this.pushPast(p.id, this.takeSnapshot(p));
      this.typingKey = fullKey;
    }
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => {
      this.typingKey = null;
      this.typingTimer = null;
    }, this.TEXT_DEBOUNCE_MS);
  },

  clearPlan(planId) {
    if (planId) this.stacks.delete(planId);
    if (this.pendingDrag?.planId === planId) this.pendingDrag = null;
    if (this.typingKey?.startsWith(`${planId}::`)) this.resetTyping();
    this.syncButtons();
  },

  restore(plan, snap) {
    this.applySnapshot(plan, snap);
    Object.assign(AppState.canvas, { radialMenuNodeId: null, radialHoverRoot: null });
    const sel = AppState.canvas.selectedEntity;
    if (sel) {
      const exists = (sel.type === 'node' && plan.nodes.some(n => n.id === sel.id))
        || (sel.type === 'cable' && plan.cables.some(c => c.id === sel.id))
        || (sel.type === 'zone' && plan.zones.some(z => z.id === sel.id))
        || (sel.type === 'note' && plan.notes.some(nt => nt.id === sel.id));
      if (!exists) AppState.canvas.selectedEntity = null;
    }
    PlanManager.refreshWorkspace({ canvas: true, sidebar: true, layers: true, save: true });
    if (InspectorController.isOpen()) {
      const nodeId = InspectorController.activeNodeId;
      if (nodeId && plan.nodes.some(n => n.id === nodeId)) InspectorController.open('node', nodeId);
      else if (AppState.canvas.selectedEntity && ['node', 'cable', 'zone'].includes(AppState.canvas.selectedEntity.type)) {
        InspectorController.open(AppState.canvas.selectedEntity.type, AppState.canvas.selectedEntity.id);
      } else InspectorController.close();
    }
    this.syncButtons();
  },

  undo() {
    const plan = PlanManager.getCurrentPlan();
    if (!plan) return;
    if (plan.isLocked) return UIController.showToast('此方案已鎖定定案，無法復原');
    const st = this.getStack(plan.id);
    if (!st?.past.length) return;
    this.resetTyping();
    this.pendingDrag = null;
    st.future.push(this.takeSnapshot(plan));
    if (st.future.length > this.MAX_STEPS) st.future.shift();
    this.restore(plan, st.past.pop());
    UIController.showToast('已復原上一步');
  },

  redo() {
    const plan = PlanManager.getCurrentPlan();
    if (!plan) return;
    if (plan.isLocked) return UIController.showToast('此方案已鎖定定案，無法重做');
    const st = this.getStack(plan.id);
    if (!st?.future.length) return;
    this.resetTyping();
    this.pendingDrag = null;
    st.past.push(this.takeSnapshot(plan));
    if (st.past.length > this.MAX_STEPS) st.past.shift();
    this.restore(plan, st.future.pop());
    UIController.showToast('已重做操作');
  },

  syncButtons() {
    const undoBtn = $('undoBtn'), redoBtn =$('redoBtn');
    if (!undoBtn && !redoBtn) return;
    const plan = PlanManager.getCurrentPlan();
    const locked = Boolean(plan?.isLocked);
    const st = plan ? this.stacks.get(plan.id) : null;
    const pastLen = locked ? 0 : (st?.past.length || 0);
    const futureLen = locked ? 0 : (st?.future.length || 0);
    if (undoBtn) {
      undoBtn.disabled = pastLen === 0;
      undoBtn.title = locked ? '此方案已鎖定定案' : (pastLen ? `復原 (Ctrl+Z) · 可退回 ${pastLen} 步` : '復原 (Ctrl+Z)');
    }
    if (redoBtn) {
      redoBtn.disabled = futureLen === 0;
      redoBtn.title = locked ? '此方案已鎖定定案' : (futureLen ? `重做 (Ctrl+Y) · 可重做 ${futureLen} 步` : '重做 (Ctrl+Y)');
    }
  }
};
