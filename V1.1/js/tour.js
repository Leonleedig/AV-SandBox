/* ============================================================================
 * [TOUR] 五章導引引擎（聚光燈遮罩、極簡氣泡卡、實作通過條件與集中腳本）
 * ============================================================================ */
import { $, esc, EventBus, AppState } from './core.js';
import { PlanManager } from './domain.js';
import { CanvasController } from './canvas.js';
import { SidebarController, InspectorController, UIController } from './ui.js';
import { WelcomeController } from './welcome.js';

const createSidebarToggleSection = (id, closeInspector = false) => ({
  id,
  label: '隱藏／叫出工具面板',
  steps: [
    {
      target: '#sidebarToggleBtn',
      title: '隱藏／叫出工具面板',
      body: '按此隱藏工具面板，方便無擾全覽方案',
      beforeShow: () => {
        WelcomeController.close();
        if (closeInspector) InspectorController.close();
        UIController.toggleSidebar(true);
      }
    },
    {
      target: '#sidebarToggleBtn',
      title: '隱藏／叫出工具面板',
      body: '按此叫出工具面板',
      beforeShow: () => {
        WelcomeController.close();
        UIController.toggleSidebar(false);
      }
    }
  ]
});

export const TourController = {
  isRunning: false,
  currentChapterId: null,
  steps: [],
  stepIndex: 0,
  completedSteps: new Set(),
  advanceTimer: null,
  domReady: false,

  // 各章節集中定義（後續可直接在此擴充每節細部步驟，不動其他檔案）
  CHAPTERS: {
    ch1: {
      id: 'ch1',
      code: 'ch1',
      title: '歡迎頁',
      desc: '使用教學與版本更新日誌',
      sections: [
        {
          id: 'ch1.welcome',
          label: '歡迎頁',
          steps: [
            {
              target: '#welcomeModal .modal-card',
              title: '歡迎頁與版本更新日誌',
              body: '每次版本更新時會自動浮現，集中顯示操作導引提示、公告與歷代更新日誌；勾選左下角即可於本版本不再自動顯示。',
              beforeShow: () => {
                if (!WelcomeController.isOpen()) WelcomeController.open();
              }
            }
          ]
        }
      ]
    },

    ch2: {
      id: 'ch2',
      code: 'ch2',
      title: '右側面板',
      desc: '面板開合／放器材／拉線／區域框／便利貼／圖層',
      sections: [
        createSidebarToggleSection('ch2.toggle', true),
        {
          id: 'ch2.catalog',
          label: '拖曳／放置器材',
          steps: [
            {
              target: '#sidebarPane_catalog',
              title: '拖曳或點擊放置器材',
              body: '請從右側器材庫任選一項器材，直接點擊或拖曳到畫布上放置。完成後會自動進入下一步。',
              waitFor: 'node:add',
              checkPass: () => (PlanManager.getCurrentPlan()?.nodes?.length || 0) >= 2,
              pendingBody: '已放置第 1 項器材！為了練習下一步的拉線，請再任選 1 項器材放到畫布上。',
              beforeShow: () => {
                WelcomeController.close();
                InspectorController.close();
                UIController.toggleSidebar(true);
                SidebarController.setTab('catalog');
                CanvasController.setTool('select');
              }
            }
          ]
        },
        {
          id: 'ch2.cable',
          label: '拉線連線',
          steps: [
            {
              target: '#canvasViewport',
              popoverPos: 'top-left',
              title: '建立訊號連線（拉線）',
              body: '滑鼠移到任一器材邊緣，點擊圓周上的「＋」選擇訊號分類與格式，再拉到另一個器材放開建立連線。',
              waitFor: 'cable:add',
              beforeShow: () => {
                WelcomeController.close();
                InspectorController.close();
                UIController.toggleSidebar(true);
                CanvasController.setTool('select');
                const firstNode = PlanManager.getCurrentPlan()?.nodes?.[0];
                if (firstNode) CanvasController.touchNodePort(firstNode.id, false);
              }
            }
          ]
        },
        {
          id: 'ch2.zone',
          label: '拖曳場地區域框',
          steps: [
            {
              target: ['#canvasViewport', '#equipmentSidebar'],
              popoverPos: 'top-left',
              title: '拖曳拉出場地區域框',
              body: '已為您切換為右側工具面板中的「場地區域框」，請在畫布空白處按住滑鼠左鍵並拖曳，拉出一個場地區域框。',
              waitFor: 'zone:add',
              beforeShow: () => {
                WelcomeController.close();
                InspectorController.close();
                UIController.toggleSidebar(true);
                SidebarController.setTab('tools');
                CanvasController.setTool('zone');
              }
            }
          ]
        },
        {
          id: 'ch2.note',
          label: '增加討論便利貼',
          steps: [
            {
              target: ['#canvasViewport', '#equipmentSidebar'],
              popoverPos: 'top-left',
              title: '放置討論便利貼',
              body: '已為您切換為右側工具面板中的「討論便利貼」，請點擊畫布任一空白處放置一張便利貼，即可完成實作練習。',
              waitFor: 'note:add',
              beforeShow: () => {
                WelcomeController.close();
                InspectorController.close();
                UIController.toggleSidebar(true);
                SidebarController.setTab('tools');
                CanvasController.setTool('note');
              }
            }
          ]
        },
        {
          id: 'ch2.layers',
          label: '圖層',
          steps: [
            {
              target: '#sidebarPane_layers',
              title: '畫布顯示圖層控制',
              body: '可獨立開關場地區域框、便利貼、連線沿線字、各類訊號線與器材分類，方便聚焦檢視特定系統走線。',
              beforeShow: () => {
                WelcomeController.close();
                InspectorController.close();
                UIController.toggleSidebar(true);
                SidebarController.setTab('layers');
                CanvasController.setTool('select');
              }
            }
          ]
        }
      ]
    },

    ch3: {
      id: 'ch3',
      code: 'ch3',
      title: '屬性面板',
      desc: '面板開合／器材節點／訊號連線',
      sections: [
        createSidebarToggleSection('ch3.toggle', false),
        {
          id: 'ch3.node',
          label: '器材節點',
          steps: [
            {
              target: () => (InspectorController.isOpen() && InspectorController.activeNodeId ? '#inspectorPanel' : '#canvasViewport'),
              title: '節點器材屬性面板',
              body: '雙擊畫布上的任一器材節點即可開啟。頂部常駐器材代稱與「撤回」鈕，下方分為「資料與狀態」與「接端連線」雙分頁，可檢視連線並設定同機種接端規格。',
              beforeShow: () => {
                WelcomeController.close();
                UIController.toggleSidebar(true);
                if (!InspectorController.isOpen() || !InspectorController.activeNodeId) {
                  const firstNode = PlanManager.getCurrentPlan()?.nodes?.[0];
                  if (firstNode) InspectorController.open('node', firstNode.id);
                }
              }
            }
          ]
        },
        {
          id: 'ch3.cable',
          label: '訊號連線',
          steps: [
            {
              target: () => (InspectorController.isOpen() && AppState.canvas.selectedEntity?.type === 'cable' ? '#inspectorPanel' : '#canvasViewport'),
              title: '訊號連線屬性面板',
              body: '點擊畫布上的任一條訊號線即可開啟，可即時切換訊號分類（根）、格式（枝）、填寫線材備註或刪除連線。',
              beforeShow: () => {
                WelcomeController.close();
                UIController.toggleSidebar(true);
                if (!(InspectorController.isOpen() && AppState.canvas.selectedEntity?.type === 'cable')) {
                  const firstCable = PlanManager.getCurrentPlan()?.cables?.[0];
                  if (firstCable) InspectorController.open('cable', firstCable.id);
                }
              }
            }
          ]
        }
      ]
    },

    ch4: {
      id: 'ch4',
      code: 'ch4',
      title: '標題列',
      desc: '檔案選單／方案分頁／復原重做',
      sections: [
        {
          id: 'ch4.brand',
          label: '檔案選單',
          steps: [
            {
              target: '#mainBrandDropdownWrapper',
              title: '主標題檔案選單',
              body: '點擊平台標題可展開系統選單，集中進行「載入方案」、「儲存方案（雲端／JSON）」、「複製對照提案」、「清空畫布」與「匯出圖文」。',
              beforeShow: () => { WelcomeController.close(); }
            }
          ]
        },
        {
          id: 'ch4.tabs',
          label: '方案分頁標籤',
          steps: [
            {
              target: () => (!$('planDropdownWrapper')?.classList.contains('hidden') ? '#planDropdownWrapper' : '#planTabsContainer'),
              title: '多方案分頁切換',
              body: '最多可同時開啟 8 份配置方案進行對照，點擊右側「＋」可建立新空白畫布；超過 4 份時會自動收合為下拉切換器。',
              beforeShow: () => { WelcomeController.close(); }
            }
          ]
        },
        {
          id: 'ch4.history',
          label: '復原重做鈕',
          steps: [
            {
              target: '#historyBtnGroup',
              title: '50 步復原與重做',
              body: '每個方案分頁皆獨立記憶最近 50 步畫布操作，亦可直接使用鍵盤快捷鍵 Ctrl+Z（復原）與 Ctrl+Y／Ctrl+Shift+Z（重做）。',
              beforeShow: () => { WelcomeController.close(); }
            }
          ]
        }
      ]
    },

    ch5: {
      id: 'ch5',
      code: 'ch5',
      title: '檢視',
      desc: '圖例／平移與縮放／全覽',
      sections: [
        {
          id: 'ch5.legend',
          label: '圖例',
          steps: [
            {
              target: '#canvasLegendBar',
              title: '動態訊號圖例與操作提示',
              body: '即時對應雲端訊號字典的線色與虛實線樣式，並依您目前的裝置自動顯示平移、縮放與拉線操作提示。',
              beforeShow: () => { WelcomeController.close(); }
            }
          ]
        },
        {
          id: 'ch5.zoom',
          label: '平移與縮放',
          steps: [
            {
              target: '#zoomControlBar',
              title: '畫布平移、縮放與 100% 重設',
              body: () => {
                const p = CanvasController.getPlatform();
                if (p === 'mac') {
                  return 'iMac 巧控滑鼠：於畫布空白處按住左鍵拖曳即可平移，觸控表面上下滑動即可縮放；亦可點選右下角「－／＋」或「100%」重設視角。';
                }
                if (p === 'touch') {
                  return '觸控裝置：雙指拖曳即可平移畫布，雙指捏合即可縮放；亦可點選右下角「－／＋」或「100%」重設視角。';
                }
                return 'PC 滑鼠：按住滾輪中鍵拖曳即可平移畫布，上下滾動滾輪即可縮放；亦可點選右下角「－／＋」或「100%」重設視角。';
              },
              beforeShow: () => { WelcomeController.close(); }
            }
          ]
        },
        {
          id: 'ch5.overview',
          label: '全覽',
          steps: [
            {
              target: '#fitToContentBtn',
              title: '一鍵全覽（置中並適應內容）',
              body: '點擊此鈕可自動計算目前可見物件的邊界，將整張配置圖一次置中並縮放至最適合瀏覽的比例。',
              beforeShow: () => { WelcomeController.close(); }
            }
          ]
        }
      ]
    }
  },

  init() {
    window.addEventListener('resize', () => {
      if (this.isRunning) this.positionCurrentStep();
    });
    EventBus.on('canvas:action', payload => this.handleCanvasAction(payload));
  },

  handleCanvasAction(payload) {
    if (!this.isRunning || !payload?.type) return;
    const step = this.steps[this.stepIndex];
    if (!step?.waitFor || step.waitFor !== payload.type) return;

    if (typeof step.checkPass === 'function' && !step.checkPass(payload)) {
      if (step.pendingBody && $('tourStepBody')) $('tourStepBody').textContent = step.pendingBody;
      return;
    }

    this.completedSteps.add(this.stepIndex);
    const nextBtn = $('tourNextBtn');
    if (nextBtn) {
      nextBtn.disabled = false;
      nextBtn.textContent = '✓ 已完成';
    }
    clearTimeout(this.advanceTimer);
    this.advanceTimer = setTimeout(() => {
      this.advanceTimer = null;
      if (this.isRunning) this.next(true);
    }, 450);
  },

  isStepLocked(idx = this.stepIndex) {
    const step = this.steps[idx];
    if (!step?.waitFor) return false;
    if (PlanManager.getCurrentPlan()?.isLocked) return false;
    return !this.completedSteps.has(idx);
  },

  ensureOverlayDom() {
    if (this.domReady && $('tourOverlay')) return;
    const wrap = document.createElement('div');
    wrap.id = 'tourOverlay';
    wrap.style.zIndex = '90';
    wrap.className = 'hidden fixed inset-0 pointer-events-auto';
    wrap.innerHTML = `
      <div id="tourBackdropFallback" style="z-index:90;" class="hidden fixed inset-0 bg-slate-900/60"></div>
      <div id="tourSpotlight" style="z-index:91;" class="tour-spotlight hidden"></div>
      <div id="tourPopover" style="z-index:92;" class="tour-popover pointer-events-auto fixed w-80 max-w-[calc(100vw-24px)] bg-white rounded-2xl border border-orange-200/90 shadow-2xl overflow-hidden text-xs">
        <div class="px-4 py-2.5 bg-orange-600 text-white flex items-center justify-between gap-2">
          <h3 id="tourStepTitle" class="text-sm font-bold text-white truncate"></h3>
          <button type="button" onclick="TourController.stop()" title="結束導引 (Esc)"
            class="w-6 h-6 rounded-lg hover:bg-white/20 flex items-center justify-center shrink-0 transition-colors cursor-pointer">
            <span class="material-icons icon-sm">close</span>
          </button>
        </div>
        <div class="px-4 py-3.5 space-y-3 bg-white">
          <p id="tourStepBody" class="text-xs text-slate-600 leading-relaxed"></p>
          <div class="flex items-center justify-between pt-1">
            <button type="button" id="tourPrevBtn" onclick="TourController.prev()"
              class="text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors disabled:opacity-30 disabled:pointer-events-none cursor-pointer">上一步</button>
            <button type="button" id="tourNextBtn" onclick="TourController.next()"
              class="text-xs font-bold text-orange-600 hover:text-orange-700 transition-colors disabled:text-slate-400 disabled:font-medium disabled:cursor-not-allowed cursor-pointer">下一步</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    this.domReady = true;
  },

  // 依用戶目前面板狀態判定變數章：屬性面板開啟為 ch3，其餘為 ch2
  detectPanelContext() {
    if (InspectorController.isOpen()) {
      const secId = AppState.canvas.selectedEntity?.type === 'cable' ? 'ch3.cable' : 'ch3.node';
      return { chapterId: 'ch3', sectionId: secId };
    }
    const tab = AppState.sidebarTab || 'catalog';
    const tabSec = { catalog: 'ch2.catalog', tools: 'ch2.zone', layers: 'ch2.layers' }[tab] || 'ch2.catalog';
    return { chapterId: 'ch2', sectionId: tabSec };
  },

  // 主畫面標題列「操作導引」選單：固定三項（讀寫方案與輸出 ch4／面板與工具 ch2|ch3／檢視縮放與移動 ch5）
  toggleHeaderMenu(event) {
    event?.stopPropagation();
    const menu = $('headerTourMenu');
    if (!menu) return;
    const wasHidden = menu.classList.contains('hidden');
    UIController.closeAllDropdowns();
    if (!wasHidden) return;

    const ctx = this.detectPanelContext();
    const panelCh = this.CHAPTERS[ctx.chapterId];
    const panelSec = panelCh.sections.find(s => s.id === ctx.sectionId) || panelCh.sections[0];

    menu.innerHTML = `
      <div class="px-3.5 py-1.5 text-[10px] font-bold text-amber-600 tracking-wider">選擇操作導引</div>
      <button type="button" onclick="TourController.start('ch4')"
        class="w-full px-3.5 py-2.5 text-left hover:bg-amber-50/80 flex items-start gap-2.5 transition-colors cursor-pointer">
        <span class="material-icons icon-md text-amber-500 mt-0.5 shrink-0">folder_open</span>
        <div class="min-w-0">
          <div class="font-bold text-slate-900">讀寫方案與輸出</div>
          <div class="text-[10px] text-slate-500 mt-0.5">${esc(this.CHAPTERS.ch4.desc)}</div>
        </div>
      </button>
      <button type="button" onclick="TourController.start('${panelCh.id}')"
        class="w-full px-3.5 py-2.5 text-left hover:bg-amber-50/80 flex items-start gap-2.5 transition-colors cursor-pointer">
        <span class="material-icons icon-md text-amber-500 mt-0.5 shrink-0">dashboard_customize</span>
        <div class="min-w-0">
          <div class="font-bold text-slate-900">面板與工具</div>
          <div class="text-[10px] text-slate-500 mt-0.5">目前：${esc(panelCh.title)} · ${esc(panelSec.label)}</div>
        </div>
      </button>
      <button type="button" onclick="TourController.start('ch5')"
        class="w-full px-3.5 py-2.5 text-left hover:bg-amber-50/80 flex items-start gap-2.5 transition-colors cursor-pointer">
        <span class="material-icons icon-md text-amber-500 mt-0.5 shrink-0">visibility</span>
        <div class="min-w-0">
          <div class="font-bold text-slate-900">檢視縮放與移動</div>
          <div class="text-[10px] text-slate-500 mt-0.5">${esc(this.CHAPTERS.ch5.desc)}</div>
        </div>
      </button>`;

    menu.classList.remove('hidden');
  },

  start(chapterId, sectionId = null) {
    UIController.closeAllDropdowns();
    const ch = this.CHAPTERS[chapterId];
    if (!ch) return;

    clearTimeout(this.advanceTimer);
    this.advanceTimer = null;
    this.completedSteps.clear();

    this.ensureOverlayDom();
    this.currentChapterId = chapterId;
    this.steps = [];
    let startIdx = 0;

    ch.sections.forEach(sec => {
      if (sectionId && sec.id === sectionId) startIdx = this.steps.length;
      sec.steps.forEach(st => {
        this.steps.push({ ...st, chapterCode: ch.code, chapterTitle: ch.title, sectionId: sec.id, sectionLabel: sec.label });
      });
    });

    if (!this.steps.length) return;
    this.stepIndex = startIdx;
    this.isRunning = true;
    $('tourOverlay')?.classList.remove('hidden');
    this.renderStep();
  },

  stop() {
    clearTimeout(this.advanceTimer);
    this.advanceTimer = null;
    this.isRunning = false;
    this.currentChapterId = null;
    this.steps = [];
    this.stepIndex = 0;
    this.completedSteps.clear();
    if (AppState.canvas.activeTool !== 'select') CanvasController.setTool('select');
    $('tourOverlay')?.classList.add('hidden');
  },

  isActive() {
    return this.isRunning;
  },

  next(force = false) {
    if (!this.isRunning) return;
    if (!force && this.isStepLocked()) return;
    clearTimeout(this.advanceTimer);
    this.advanceTimer = null;
    if (this.stepIndex < this.steps.length - 1) {
      this.stepIndex++;
      this.renderStep();
    } else {
      this.stop();
    }
  },

  prev() {
    if (!this.isRunning || this.stepIndex <= 0) return;
    clearTimeout(this.advanceTimer);
    this.advanceTimer = null;
    this.stepIndex--;
    this.renderStep();
  },

  renderStep() {
    const step = this.steps[this.stepIndex];
    if (!step) return this.stop();

    if (typeof step.beforeShow === 'function') {
      try { step.beforeShow(); } catch (err) { console.warn('[TourController.beforeShow]', err); }
    }

    const interactive = Boolean(step.waitFor);
    const locked = this.isStepLocked();
    const overlay = $('tourOverlay');
    if (overlay) {
      overlay.classList.toggle('pointer-events-none', interactive);
      overlay.classList.toggle('pointer-events-auto', !interactive);
    }

    const bodyText = typeof step.body === 'function' ? step.body() : step.body;
    $('tourStepTitle').textContent = step.title;
    const planLocked = Boolean(PlanManager.getCurrentPlan()?.isLocked);
    $('tourStepBody').textContent = (interactive && planLocked)
      ? `${bodyText}（目前方案已鎖定，可直接點下一步）`
      : bodyText;

    const prevBtn = $('tourPrevBtn'), nextBtn = $('tourNextBtn');
    if (prevBtn) prevBtn.disabled = this.stepIndex === 0;
    if (nextBtn) {
      nextBtn.disabled = locked;
      nextBtn.textContent = locked
        ? '請先完成操作'
        : (this.stepIndex === this.steps.length - 1 ? '完成' : '下一步');
    }

    requestAnimationFrame(() => this.positionCurrentStep());
  },

  resolveTargetRect(target) {
    const raw = typeof target === 'function' ? target() : target;
    const sels = Array.isArray(raw) ? raw : [raw];
    const rects = sels
      .map(s => (s ? document.querySelector(s)?.getBoundingClientRect() : null))
      .filter(r => r && r.width > 0 && r.height > 0);
    if (!rects.length) return null;
    const left = Math.min(...rects.map(r => r.left));
    const top = Math.min(...rects.map(r => r.top));
    const right = Math.max(...rects.map(r => r.right));
    const bottom = Math.max(...rects.map(r => r.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  },

  positionCurrentStep() {
    const step = this.steps[this.stepIndex];
    const spot = $('tourSpotlight'), pop = $('tourPopover'), fallback = $('tourBackdropFallback');
    if (!step || !spot || !pop) return;

    const rect = this.resolveTargetRect(step.target);
    const hasRect = Boolean(rect && rect.width > 0 && rect.height > 0);
    const vw = window.innerWidth, vh = window.innerHeight, pad = 6;

    if (hasRect) {
      fallback?.classList.add('hidden');
      spot.classList.remove('hidden');
      const sl = Math.max(4, rect.left - pad);
      const st = Math.max(4, rect.top - pad);
      const sw = Math.min(vw - sl - 4, rect.width + pad * 2);
      const sh = Math.min(vh - st - 4, rect.height + pad * 2);
      Object.assign(spot.style, { left: `${sl}px`, top: `${st}px`, width: `${sw}px`, height: `${sh}px` });

      const pw = pop.offsetWidth || 320, ph = pop.offsetHeight || 160, gap = 14;
      let left, top;

      if (step.popoverPos === 'top-left') {
        left = sl + 16;
        top = st + 16;
      } else {
        left = sl + sw / 2 - pw / 2;
        top = st + sh + gap;
        if (top + ph > vh - 12) {
          if (st - ph - gap >= 12) top = st - ph - gap;
          else if (sl - pw - gap >= 12) { left = sl - pw - gap; top = st + sh / 2 - ph / 2; }
          else if (sl + sw + gap + pw <= vw - 12) { left = sl + sw + gap; top = st + sh / 2 - ph / 2; }
          else { top = vh - ph - 16; }
        }
      }

      left = Math.max(12, Math.min(vw - pw - 12, left));
      top = Math.max(12, Math.min(vh - ph - 12, top));
      Object.assign(pop.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, transform: 'none' });
    } else {
      spot.classList.add('hidden');
      fallback?.classList.remove('hidden');
      Object.assign(pop.style, { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' });
    }
  }
};
