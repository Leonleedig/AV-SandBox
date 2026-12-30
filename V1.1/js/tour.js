/* ============================================================================
 * [TOUR] 五章十二節導引引擎（聚光燈遮罩、自適應氣泡卡、情境偵測與集中腳本）
 * ============================================================================ */
import { $, esc, AppState } from './core.js';
import { PlanManager } from './domain.js';
import { SidebarController, InspectorController, UIController } from './ui.js';
import { WelcomeController } from './welcome.js';

export const TourController = {
  isRunning: false,
  currentChapterId: null,
  steps: [],
  stepIndex: 0,
  lastFocusZone: 'workspace', // 'workspace' | 'header'
  domReady: false,

  // 五章十二節集中定義（後續可直接在此擴充每節細部步驟，不動其他檔案）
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
              body: '每次版本更新時會自動浮現，可在此快速切換「使用教學」與「更新日誌」分頁；勾選左下角即可於本版本不再自動顯示。',
              beforeShow: () => {
                if (!WelcomeController.isOpen()) WelcomeController.open('guide');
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
      desc: '器材庫／繪製工具／圖層',
      sections: [
        {
          id: 'ch2.catalog',
          label: '器材庫',
          steps: [
            {
              target: '#sidebarPane_catalog',
              title: '器材庫（DragManage 同步清冊）',
              body: '可依關鍵字或分類篩選可用器材，直接「點擊」或「拖曳」至畫布放置；點擊最下方可登錄額外規劃器材。',
              beforeShow: () => {
                WelcomeController.close();
                InspectorController.close();
                UIController.toggleSidebar(true);
                SidebarController.setTab('catalog');
              }
            }
          ]
        },
        {
          id: 'ch2.tools',
          label: '繪製工具',
          steps: [
            {
              target: '#sidebarPane_tools',
              title: '繪製工具（選取／區域框／便利貼）',
              body: '切換為「場地區域框」可在畫布自由拖曳拉出分區；切換為「討論便利貼」可點擊畫布釘選走線與討論備註。',
              beforeShow: () => {
                WelcomeController.close();
                InspectorController.close();
                UIController.toggleSidebar(true);
                SidebarController.setTab('tools');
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
      desc: '器材節點／訊號連線',
      sections: [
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
      desc: '圖例／縮放／全覽',
      sections: [
        {
          id: 'ch5.legend',
          label: '圖例',
          steps: [
            {
              target: '#canvasLegendBar',
              title: '動態訊號圖例與操作提示',
              body: '即時對應雲端訊號字典的線色與虛實線樣式，並附註畫布平移、縮放與拉線操作提示。',
              beforeShow: () => { WelcomeController.close(); }
            }
          ]
        },
        {
          id: 'ch5.zoom',
          label: '縮放',
          steps: [
            {
              target: '#zoomControlBar',
              title: '畫布縮放與 100% 重設',
              body: '可點選「－／＋」微調倍率，或按住 Ctrl 搭配滾輪、雙指捏合自由縮放；點擊「100%」可重設為原始視角。',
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
    // 追蹤最後互動區，協助判斷 ch[2~4] 變數是否落在標題列 (ch4)
    document.addEventListener('pointerdown', e => {
      if (e.target.closest?.('#headerTourDropdownWrapper, #tourOverlay')) return;
      if (e.target.closest?.('header')) this.lastFocusZone = 'header';
      else if (e.target.closest?.('#equipmentSidebar, #canvasViewport')) this.lastFocusZone = 'workspace';
    }, true);

    window.addEventListener('resize', () => {
      if (this.isRunning) this.positionCurrentStep();
    });
  },

  ensureOverlayDom() {
    if (this.domReady && $('tourOverlay')) return;
    const wrap = document.createElement('div');
    wrap.id = 'tourOverlay';
    wrap.className = 'hidden fixed inset-0 z-[70] pointer-events-auto';
    wrap.innerHTML = `
      <div id="tourBackdropFallback" class="hidden fixed inset-0 bg-slate-900/60"></div>
      <div id="tourSpotlight" class="tour-spotlight hidden"></div>
      <div id="tourPopover" class="tour-popover fixed w-80 max-w-[calc(100vw-24px)] bg-white rounded-2xl border border-amber-200/90 shadow-2xl overflow-hidden text-xs">
        <div class="px-4 py-2.5 bg-gradient-to-r from-amber-400 to-orange-500 text-white flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="material-icons icon-base shrink-0">school</span>
            <span id="tourBadgeText" class="font-bold truncate">導引教學</span>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span id="tourStepCounter" class="text-[10px] font-mono bg-black/20 px-1.5 py-0.5 rounded-md">1/1</span>
            <button type="button" onclick="TourController.stop()" title="結束導引 (Esc)"
              class="w-6 h-6 rounded-lg hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer">
              <span class="material-icons icon-sm">close</span>
            </button>
          </div>
        </div>
        <div id="tourSectionPills" class="hidden px-4 pt-2.5 flex items-center gap-1 flex-wrap"></div>
        <div class="px-4 py-3 space-y-1.5">
          <h3 id="tourStepTitle" class="text-sm font-bold text-slate-900"></h3>
          <p id="tourStepBody" class="text-xs text-slate-600 leading-relaxed"></p>
        </div>
        <div class="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
          <button type="button" id="tourPrevBtn" onclick="TourController.prev()"
            class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 font-semibold transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer">
            上一步
          </button>
          <button type="button" id="tourNextBtn" onclick="TourController.next()"
            class="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold transition-colors cursor-pointer">
            下一步
          </button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    this.domReady = true;
  },

  // 動態偵測用戶所在位置對應的 ch[2~4] 變數章節與小節
  detectContext() {
    if (InspectorController.isOpen()) {
      const secId = AppState.canvas.selectedEntity?.type === 'cable' ? 'ch3.cable' : 'ch3.node';
      return { chapterId: 'ch3', sectionId: secId };
    }
    const brandOpen = !$('mainBrandMenu')?.classList.contains('hidden');
    const switcherOpen = !$('planSwitcherMenu')?.classList.contains('hidden');
    if (brandOpen) return { chapterId: 'ch4', sectionId: 'ch4.brand' };
    if (switcherOpen) return { chapterId: 'ch4', sectionId: 'ch4.tabs' };
    if (this.lastFocusZone === 'header') return { chapterId: 'ch4', sectionId: 'ch4.brand' };

    const tab = AppState.sidebarTab || 'catalog';
    const tabSec = { catalog: 'ch2.catalog', tools: 'ch2.tools', layers: 'ch2.layers' }[tab] || 'ch2.catalog';
    return { chapterId: 'ch2', sectionId: tabSec };
  },

  // 觸發入口 1：標題列復原鈕左側（ch[2~4] 變數 ＋ ch5 ＋ ch1）
  toggleHeaderMenu(event) {
    event?.stopPropagation();
    const menu = $('headerTourMenu');
    if (!menu) return;
    const wasHidden = menu.classList.contains('hidden');
    UIController.closeAllDropdowns();
    if (!wasHidden) return;

    const ctx = this.detectContext();
    const dynCh = this.CHAPTERS[ctx.chapterId];
    const dynSec = dynCh.sections.find(s => s.id === ctx.sectionId) || dynCh.sections[0];
    const ch5 = this.CHAPTERS.ch5;
    const ch1 = this.CHAPTERS.ch1;

    menu.innerHTML = `
      <div class="px-3 py-1.5 text-[10px] font-bold text-amber-600 uppercase tracking-wider flex items-center gap-1">
        <span class="material-icons icon-xs">my_location</span><span>目前位置導引（${esc(dynCh.code)}）</span>
      </div>
      <button type="button" onclick="TourController.start('${dynCh.id}','${dynSec.id}')"
        class="w-full px-3 py-2 text-left hover:bg-amber-50 flex items-start gap-2 transition-colors cursor-pointer">
        <span class="material-icons icon-md text-amber-500 mt-0.5 shrink-0">play_circle</span>
        <div class="min-w-0">
          <div class="font-bold text-slate-900">${esc(dynCh.title)}：${esc(dynSec.label)}</div>
          <div class="text-[10px] text-slate-500 mt-0.5">${esc(dynCh.desc)}</div>
        </div>
      </button>
      <div class="px-3 pb-2 flex items-center gap-1 flex-wrap">
        ${dynCh.sections.map(s => `
          <button type="button" onclick="TourController.start('${dynCh.id}','${s.id}')"
            class="px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors cursor-pointer ${s.id === dynSec.id ? 'bg-amber-100 border-amber-300 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}">${esc(s.label)}</button>
        `).join('')}
      </div>
      <div class="my-1 border-t border-slate-100"></div>
      <button type="button" onclick="TourController.start('ch5')"
        class="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between gap-2 text-slate-700 transition-colors cursor-pointer">
        <span class="flex items-center gap-2 font-medium"><span class="material-icons icon-md text-slate-400">visibility</span>${esc(ch5.code)} · ${esc(ch5.title)}</span>
        <span class="text-[10px] text-slate-400">${esc(ch5.desc)}</span>
      </button>
      <button type="button" onclick="TourController.start('ch1')"
        class="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between gap-2 text-slate-700 transition-colors cursor-pointer">
        <span class="flex items-center gap-2 font-medium"><span class="material-icons icon-md text-slate-400">menu_book</span>${esc(ch1.code)} · ${esc(ch1.title)}</span>
        <span class="text-[10px] text-slate-400">教學與日誌</span>
      </button>`;

    menu.classList.remove('hidden');
  },

  // 觸發入口 2：歡迎頁內（ch1 ＋ ch5）
  toggleWelcomeMenu(event) {
    event?.stopPropagation();
    const menu = $('welcomeTourMenu');
    if (!menu) return;
    const wasHidden = menu.classList.contains('hidden');
    UIController.closeAllDropdowns();
    if (!wasHidden) return;

    const ch1 = this.CHAPTERS.ch1;
    const ch5 = this.CHAPTERS.ch5;
    menu.innerHTML = `
      <div class="px-3 py-1.5 text-[10px] font-bold text-amber-600 tracking-wider">選擇導引章節</div>
      <button type="button" onclick="TourController.start('ch1')"
        class="w-full px-3 py-2 text-left hover:bg-amber-50 flex items-center justify-between gap-2 text-slate-800 transition-colors cursor-pointer">
        <span class="flex items-center gap-2 font-semibold"><span class="material-icons icon-md text-amber-500">waving_hand</span>${esc(ch1.code)} · ${esc(ch1.title)}</span>
        <span class="text-[10px] text-slate-400">教學與日誌</span>
      </button>
      <button type="button" onclick="TourController.start('ch5')"
        class="w-full px-3 py-2 text-left hover:bg-amber-50 flex items-center justify-between gap-2 text-slate-800 transition-colors cursor-pointer">
        <span class="flex items-center gap-2 font-semibold"><span class="material-icons icon-md text-amber-500">visibility</span>${esc(ch5.code)} · ${esc(ch5.title)}</span>
        <span class="text-[10px] text-slate-400">${esc(ch5.desc)}</span>
      </button>`;

    menu.classList.remove('hidden');
  },

  start(chapterId, sectionId = null) {
    UIController.closeAllDropdowns();
    const ch = this.CHAPTERS[chapterId];
    if (!ch) return;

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
    this.isRunning = false;
    this.currentChapterId = null;
    this.steps = [];
    this.stepIndex = 0;
    $('tourOverlay')?.classList.add('hidden');
  },

  isActive() {
    return this.isRunning;
  },

  next() {
    if (!this.isRunning) return;
    if (this.stepIndex < this.steps.length - 1) {
      this.stepIndex++;
      this.renderStep();
    } else {
      this.stop();
    }
  },

  prev() {
    if (!this.isRunning || this.stepIndex <= 0) return;
    this.stepIndex--;
    this.renderStep();
  },

  jumpToSection(secId) {
    const idx = this.steps.findIndex(s => s.sectionId === secId);
    if (idx >= 0) {
      this.stepIndex = idx;
      this.renderStep();
    }
  },

  renderStep() {
    const step = this.steps[this.stepIndex];
    if (!step) return this.stop();

    if (typeof step.beforeShow === 'function') {
      try { step.beforeShow(); } catch (err) { console.warn('[TourController.beforeShow]', err); }
    }

    $('tourBadgeText').textContent = `${step.chapterCode} · ${step.chapterTitle} — ${step.sectionLabel}`;
    $('tourStepCounter').textContent = `${this.stepIndex + 1} / ${this.steps.length}`;
    $('tourStepTitle').textContent = step.title;
    $('tourStepBody').textContent = step.body;

    const prevBtn = $('tourPrevBtn'), nextBtn = $('tourNextBtn');
    if (prevBtn) prevBtn.disabled = this.stepIndex === 0;
    if (nextBtn) nextBtn.textContent = this.stepIndex === this.steps.length - 1 ? '完成' : '下一步';

    const ch = this.CHAPTERS[this.currentChapterId];
    const pills = $('tourSectionPills');
    if (pills && ch) {
      if (ch.sections.length > 1) {
        pills.classList.remove('hidden');
        pills.innerHTML = ch.sections.map(sec => `
          <button type="button" onclick="TourController.jumpToSection('${sec.id}')"
            class="px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${sec.id === step.sectionId ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}">${esc(sec.label)}</button>
        `).join('');
      } else {
        pills.classList.add('hidden');
        pills.innerHTML = '';
      }
    }

    requestAnimationFrame(() => this.positionCurrentStep());
  },

  resolveTargetEl(target) {
    const sel = typeof target === 'function' ? target() : target;
    return sel ? document.querySelector(sel) : null;
  },

  positionCurrentStep() {
    const step = this.steps[this.stepIndex];
    const spot = $('tourSpotlight'), pop = $('tourPopover'), fallback = $('tourBackdropFallback');
    if (!step || !spot || !pop) return;

    const el = this.resolveTargetEl(step.target);
    const rect = el ? el.getBoundingClientRect() : null;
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

      const pw = pop.offsetWidth || 320, ph = pop.offsetHeight || 180, gap = 14;
      let left = sl + sw / 2 - pw / 2;
      let top = st + sh + gap;

      // 依空間自動選擇下 → 上 → 左 → 右，避免遮住目標或超出螢幕
      if (top + ph > vh - 12) {
        if (st - ph - gap >= 12) top = st - ph - gap;
        else if (sl - pw - gap >= 12) { left = sl - pw - gap; top = st + sh / 2 - ph / 2; }
        else if (sl + sw + gap + pw <= vw - 12) { left = sl + sw + gap; top = st + sh / 2 - ph / 2; }
        else { top = vh - ph - 16; }
      }
      left = Math.max(12, Math.min(vw - pw - 12, left));
      top = Math.max(12, Math.min(vh - ph - 12, top));
      Object.assign(pop.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, transform: 'none' });
    } else {
      // 目標在目前視窗不可見（例如窄螢幕隱藏圖例）時，退回置中卡片
      spot.classList.add('hidden');
      fallback?.classList.remove('hidden');
      Object.assign(pop.style, { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' });
    }
  }
};
