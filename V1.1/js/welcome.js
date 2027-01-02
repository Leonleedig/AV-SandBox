/* ============================================================================
 * [WELCOME] 單頁式進站歡迎頁、預留公告區與版本更新日誌（Changelog）單一中樞
 * ============================================================================ */
import { $, esc } from './core.js';
import { UIController } from './ui.js';

export const WelcomeController = {
  APP_VERSION: 'V1.1',
  STORAGE_KEY: 'av_sandbox_welcome_seen_ver',

  // 預留公告區內容（留空則顯示預留提示；填入文字即自動顯示於歡迎頁）
  ANNOUNCEMENT: '',

  // 每次改版同步於此累積更新紀錄
  CHANGELOG: [
    {
      version: 'V1.1',
      date: '2027-01-02',
      tag: '最新',
      items: [
        '依裝置自動分流畫布平移與縮放手感：iMac 巧控滑鼠（空白處左鍵拖曳平移、觸控表面上下滑縮放）、PC（按住滾輪中鍵拖曳平移、滾輪上下滾動縮放）、手機／平板（雙指拖曳平移、雙指捏合縮放），並同步動態切換操作提示與導引文案。',
        '新增互動式「操作導引」系統：標題列常駐醒目按鈕與三項情境選單（讀寫方案與輸出／面板與工具／檢視縮放與移動），結合聚光燈遮罩與實作通過條件，引導用戶依序完成放器材、拉線、拖曳區域框與放置便利貼。',
        '簡併進站歡迎頁為單頁總覽：移除內嵌說明頁、分頁標籤與標題列重複入口鈕，於同一畫面集中呈現平台名稱、操作導引提示、預留公告區與更新日誌。',
        '新增 50 步快照式復原／重做（標題列 ↶／↷ 按鈕與 Ctrl+Z／Ctrl+Y 快捷鍵，各方案分頁獨立記憶）。',
        '改版「節點器材屬性」面板：頂部常駐器材代稱與「撤回」按鈕，下方劃分為「資料與狀態」與「接端連線」雙分頁；接端連線列表依輸入／輸出／雙向分組折疊，採實心訊號代表色底與白色文字，並支援畫布拉線即時刷新面板。'
      ]
    },
    {
      version: 'V1.0',
      date: '2026-12-29',
      tag: '基線',
      items: [
        '完成零打包 ES Module 模組化架構分拆（core／services／domain／canvas／ui）。',
        '「場地區域框」改為於畫布按住拖曳自由拉框，附即時虛線預覽與尺寸標示。',
        '「載入方案」新增四向排序切換（編輯時間、方案檔名、器材量、提案人，支援遞增／遞減）、批次載入與長按 3 秒刪除。',
        '整合三維正交根支訊號字典（signal_taxonomy）、同機種接端建檔（device_specs）、圓周 + 分欄式拉線防呆與防倒立沿線字。',
        '串接 DragManage 試算表三通道同步、多方案分頁（上限 8 個）、自由轉折點與 PNG／JSON／摘要文字匯出。'
      ]
    }
  ],

  init() {
    this.renderMeta();
    this.renderAnnouncement();
    this.renderChangelog();
    // 透過 ?plan= 分享連結進站時不主動跳出，避免干擾看圖
    const hasSharedPlan = Boolean(new URLSearchParams(window.location.search).get('plan'));
    if (hasSharedPlan) return;
    let seenVer = '';
    try { seenVer = localStorage.getItem(this.STORAGE_KEY) || ''; } catch {}
    if (seenVer !== this.APP_VERSION) this.open();
  },

  renderMeta() {
    const badge = $('welcomeVersionBadge');
    if (badge) badge.textContent = this.APP_VERSION;
  },

  renderAnnouncement() {
    const el = $('welcomeAnnouncementBody');
    if (!el) return;
    const text = String(this.ANNOUNCEMENT || '').trim();
    if (text) {
      el.className = 'text-xs text-slate-700 leading-relaxed whitespace-pre-wrap';
      el.textContent = text;
    } else {
      el.className = 'text-xs text-slate-400 leading-relaxed';
      el.textContent = '目前尚無公告事項。';
    }
  },

  renderChangelog() {
    const el = $('welcomeChangelogBody');
    if (!el) return;
    el.innerHTML = this.CHANGELOG.map((rel, idx) => `
      <article class="rounded-2xl border ${idx === 0 ? 'border-indigo-200/90 bg-indigo-50/40' : 'border-slate-200/80 bg-slate-50/60'} p-3.5 space-y-2">
        <header class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded-lg text-xs font-bold font-mono ${idx === 0 ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-white'}">${esc(rel.version)}</span>
          ${rel.tag ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold ${idx === 0 ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-200/80 text-slate-600'}">${esc(rel.tag)}</span>` : ''}
          <span class="ml-auto text-[11px] font-mono text-slate-400">${esc(rel.date)}</span>
        </header>
        <ul class="space-y-1.5 text-xs text-slate-700 leading-relaxed list-disc pl-4">
          ${rel.items.map(item => `<li>${esc(item)}</li>`).join('')}
        </ul>
      </article>`).join('');
  },

  open() {
    UIController.closeAllDropdowns();
    this.renderMeta();
    this.renderAnnouncement();
    const chk = $('welcomeDismissCheck');
    if (chk) {
      let seenVer = '';
      try { seenVer = localStorage.getItem(this.STORAGE_KEY) || ''; } catch {}
      chk.checked = seenVer === this.APP_VERSION;
    }
    UIController.openModal('welcomeModal');
  },

  close() {
    UIController.closeModal('welcomeModal');
  },

  isOpen() {
    const el = $('welcomeModal');
    return Boolean(el && !el.classList.contains('hidden'));
  },

  toggleDismiss(checked) {
    try {
      if (checked) localStorage.setItem(this.STORAGE_KEY, this.APP_VERSION);
      else localStorage.removeItem(this.STORAGE_KEY);
    } catch {}
  }
};
