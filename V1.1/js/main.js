/* ============================================================================
 * [6. BOOTSTRAP] EventBus 全站連動配線、快捷鍵、window 橋接與啟動初始化
 * ============================================================================ */
import './firebase.js';
import { SignalRegistry, AppState, EventBus } from './core.js';
import { DataService, SignalService, CloudService } from './services.js';
import { PortEngine, DeviceSpecService, PlanManager } from './domain.js';
import { CanvasController } from './canvas.js';
import { SidebarController, LayerController, InspectorController, UIController } from './ui.js';
import { HistoryManager } from './history.js';
import { WelcomeController } from './welcome.js';
import { TourController } from './tour.js';

// 階段一橋接：讓 HTML 內既有的 onclick / onchange / onpointerdown 照常運作
Object.assign(window, {
  DataService, SignalService, CloudService,
  PortEngine, DeviceSpecService, PlanManager,
  CanvasController, HistoryManager, WelcomeController, TourController,
  SidebarController, LayerController, InspectorController, UIController
});

EventBus.on('signals:updated', () => {
  AppState.syncVisibleRoots(SignalRegistry.getActiveRoots().map(([k]) => k));
  CanvasController.initCableVisuals();
  CanvasController.renderAll();
  LayerController.render();
  if (InspectorController.isOpen()) {
    if (DeviceSpecService.activeNodeId) DeviceSpecService.refreshInspectorSection();
    else if (AppState.canvas.selectedEntity?.type === 'cable') InspectorController.open('cable', AppState.canvas.selectedEntity.id);
  }
});

EventBus.on('specs:updated', () => {
  CanvasController.renderNodes();
  CanvasController.renderRadialMenu();
  if (InspectorController.isOpen() && DeviceSpecService.activeNodeId) DeviceSpecService.refreshInspectorSection();
});

document.addEventListener('click', () => UIController.closeAllDropdowns());

document.addEventListener('keydown', e => {
  if (TourController.isActive()) {
    if (e.key === 'Escape') { e.preventDefault(); TourController.stop(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); TourController.next(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); TourController.prev(); return; }
    return;
  }

  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      HistoryManager.undo();
      return;
    }
    if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault();
      HistoryManager.redo();
      return;
    }
  }

  if (e.key === 'Escape') {
    if (WelcomeController.isOpen()) {
      WelcomeController.close();
      return;
    }
    if (CanvasController.interaction.mode === 'connectCable') CanvasController.cancelCableConnect();
    if (CanvasController.interaction.mode === 'drawZone') CanvasController.cancelZoneDraw();
    Object.assign(AppState.canvas, { radialMenuNodeId: null, radialHoverRoot: null });
    CanvasController.setTool('select');
    CanvasController.renderNodes();
    CanvasController.renderRadialMenu();
    UIController.closeAllDropdowns();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    const s = AppState.canvas.selectedEntity;
    if (!s) return;
    ({
      node: id => CanvasController.returnNodeToCatalog(id),
      cable: id => InspectorController.deleteCable(id),
      zone: id => CanvasController.deleteZone(id),
      note: id => CanvasController.deleteNote(id)
    })[s.type]?.(s.id);
  }
});

function bootstrap() {
  PlanManager.init();
  CanvasController.init();
  HistoryManager.syncButtons();
  TourController.init();
  requestAnimationFrame(() => CanvasController.fitToContent());
  DataService.init(false);
  CloudService.initCustomEquipmentSync();
  SignalService.initSync();
  DeviceSpecService.initSync();
  CloudService.checkUrlPlanParam();
  WelcomeController.init();
}

if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', bootstrap);
else bootstrap();
