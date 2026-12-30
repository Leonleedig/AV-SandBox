/* ============================================================================
 * [WELCOME] 進站歡迎頁、內嵌使用教學與版本更新日誌（Changelog）單一中樞
 * ============================================================================ */
import { $, esc } from './core.js';
import { UIController } from './ui.js';

export const WelcomeController = {
  APP_VERSION: 'V1.1',
  STORAGE_KEY: 'av_sandbox_welcome_seen_ver',
  GUIDE_URL: 'https://leonleedig.github.io/AV-SandBox/V1.0/user_guide.html',
  activeTab: 'guide',
  iframeLoaded: false,

  // 每次改版同步於此累積更新紀錄，並作為未來同步修訂使用教學／互動導引的依據
  CHANGELOG: [
    {
      version: 'V1.1',
      date: '2026-12-30',
      tag: '最新',
      items: [
        '新增 50 步快照式復原／重做（標題列 ↶／↷ 按鈕與 Ctrl+Z／Ctrl+Y 快捷鍵，各方案分頁獨立記憶）。',
        '改版「節點器材屬性」面板：頂部常駐器材代稱與「撤回」按鈕，下方劃分為「資料與狀態」與「接端連線」雙分頁。',
        '簡化接端連線列表樣式：依輸入／輸出／雙向分組折疊，容器改為實心訊號代表色底與白色文字；開啟接端「設定」時自動收合連線列表以騰出完整操作空間，且畫布拉線與撤回器材即時刷新面板。',
        '新增大型進站歡迎頁：內嵌使用教學與版本更新日誌，免跳轉即可原地開始使用。'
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
    this.renderChangelog();
    // 透過 ?plan= 分享連結進站時不主動跳出，避免干擾看圖
    const hasSharedPlan = Boolean(new URLSearchParams(window.location.search).get('plan'));
    if (hasSharedPlan) return;
    let seenVer = '';
    try { seenVer = localStorage.getItem(this.STORAGE_KEY) || ''; } catch {}
    if (seenVer !== this.APP_VERSION) this.open('guide');
  },

  renderMeta() {
    const badge = $('welcomeVersionBadge');
    if (badge) badge.textContent = this.APP_VERSION;
    const ext = $('welcomeGuideExtLink');
    if (ext) ext.href = this.GUIDE_URL;
  },

  renderChangelog() {
    const el = $('welcomeChangelogBody');
    if (!el) return;
    el.innerHTML = this.CHANGELOG.map((rel, idx) => `
      <article class="rounded-2xl border ${idx === 0 ? 'border-indigo-200/90 bg-indigo-50/40' : 'border-slate-200/80 bg-slate-50/60'} p-4 space-y-2.5">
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

  open(tab = 'guide') {
    UIController.closeAllDropdowns();
    this.renderMeta();
    const chk = $('welcomeDismissCheck');
    if (chk) {
      let seenVer = '';
      try { seenVer = localStorage.getItem(this.STORAGE_KEY) || ''; } catch {}
      chk.checked = seenVer === this.APP_VERSION;
    }
    this.setTab(tab);
    UIController.openModal('welcomeModal');
  },

  close() {
    UIController.closeModal('welcomeModal');
  },

  isOpen() {
    const el = $('welcomeModal');
    return Boolean(el && !el.classList.contains('hidden'));
  },

  setTab(tab) {
    this.activeTab = tab === 'changelog' ? 'changelog' : 'guide';
    const base = 'px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer';
    ['guide', 'changelog'].forEach(t => {
      const act = t === this.activeTab;
      const btn = $(`welcomeTab_${t}`);
      if (btn) btn.className = `${base} ${act ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'}`;
      $(`welcomePane_${t}`)?.classList.toggle('hidden', !act);
    });
    if (this.activeTab === 'guide' && !this.iframeLoaded) {
      const frame = $('welcomeGuideFrame');
      if (frame) {
        frame.src = this.GUIDE_URL;
        this.iframeLoaded = true;
      }
    }
  },

  toggleDismiss(checked) {
    try {
      if (checked) localStorage.setItem(this.STORAGE_KEY, this.APP_VERSION);
      else localStorage.removeItem(this.STORAGE_KEY);
    } catch {}
  }
};
