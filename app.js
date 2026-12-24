/* ==========================================================================
   Reading Tracker — Modular Vanilla ES6 Application
   Zero external runtime dependencies · Strict separation from data/plan.json
   ========================================================================== */

const STORAGE_KEYS = {
  CUSTOM_PLAN: 'rt_custom_plan_v1',
  USER_DATA_PREFIX: 'rt_user_data_v1::',
  THEME: 'rt_theme_v1',
  GIST_CONFIG: 'rt_gist_config_v1',
  ACTIVE_VIEW: 'rt_active_view_v1'
};

const DEFAULT_MOODS = ['心流满满', '豁然开朗', '慢嚼细咽', '烧脑但过瘾'];
const GIST_FILENAME = 'reading-tracker-sync.json';

const state = {
  plan: null,
  isCustomPlan: false,
  userData: null,
  allDates: [],
  dateToUnitMap: new Map(),
  activeView: { type: 'unit', id: null }, // { type: 'unit', id: 'unit-01' } | { type: 'synthesis' }
  selectedDate: null,
  timer: {
    targetMinutes: 30,
    remainingSeconds: 1800,
    elapsedSeconds: 0,
    running: false,
    intervalId: null,
    completed: false
  }
};

/* ==========================================================================
   Date Utilities (Timezone-safe local YYYY-MM-DD)
   ========================================================================== */

function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayISO() {
  return formatISODate(new Date());
}

function addDaysISO(iso, delta) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + delta);
  return formatISODate(d);
}

function generateDateRange(startISO, endISO) {
  const dates = [];
  let cur = parseISODate(startISO);
  const end = parseISODate(endISO);
  let guard = 0;
  while (cur <= end && guard < 2000) {
    dates.push(formatISODate(cur));
    cur.setDate(cur.getDate() + 1);
    guard += 1;
  }
  return dates;
}

function formatShortMD(iso) {
  const [, m, d] = iso.split('-');
  return `${m}/${d}`;
}

function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ==========================================================================
   Data Initialization & Local Persistence
   ========================================================================== */

function createEmptyUserData(planId) {
  return {
    planId,
    dailyLogs: {},
    units: {},
    stages: {},
    synthesis: {
      startPerspective: '',
      finishPerspective: '',
      topBooks: [
        { title: '', reason: '' },
        { title: '', reason: '' },
        { title: '', reason: '' }
      ],
      closingNote: ''
    },
    updatedAt: new Date().toISOString()
  };
}

function getUnitData(unitId) {
  if (!state.userData.units[unitId]) {
    state.userData.units[unitId] = {
      status: 'not_started',
      customStatus: '',
      completedDate: '',
      moods: [],
      customMoods: [],
      questionAnswers: {},
      reflection1: '',
      reflection2: '',
      reward: ''
    };
  }
  return state.userData.units[unitId];
}

function getStageData(stageId) {
  if (!state.userData.stages[stageId]) {
    state.userData.stages[stageId] = {
      takeaway: '',
      milestoneDate: ''
    };
  }
  return state.userData.stages[stageId];
}

function loadUserData(planId) {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USER_DATA_PREFIX + planId);
    if (!raw) return createEmptyUserData(planId);
    const parsed = JSON.parse(raw);
    const base = createEmptyUserData(planId);
    return {
      ...base,
      ...parsed,
      planId,
      dailyLogs: parsed.dailyLogs || {},
      units: parsed.units || {},
      stages: parsed.stages || {},
      synthesis: {
        ...base.synthesis,
        ...(parsed.synthesis || {}),
        topBooks:
          Array.isArray(parsed.synthesis?.topBooks) && parsed.synthesis.topBooks.length === 3
            ? parsed.synthesis.topBooks
            : base.synthesis.topBooks
      }
    };
  } catch {
    return createEmptyUserData(planId);
  }
}

let saveIndicatorTimeout = null;
function saveUserData() {
  state.userData.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(
      STORAGE_KEYS.USER_DATA_PREFIX + state.plan.id,
      JSON.stringify(state.userData)
    );
    const el = document.getElementById('save-status-indicator');
    if (el) {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      el.textContent = `已自动保存于 ${hh}:${mm}:${ss}`;
      clearTimeout(saveIndicatorTimeout);
      saveIndicatorTimeout = setTimeout(() => {
        el.textContent = '本地自动保存已开启（localStorage）';
      }, 3000);
    }
  } catch (err) {
    showToast('本地存储空间不足，请先导出 JSON 备份。');
    console.error(err);
  }
}

function validatePlan(plan) {
  if (!plan || typeof plan !== 'object') return 'JSON 根节点必须是对象。';
  if (!plan.title || typeof plan.title !== 'string') return '缺少有效的 title 字段。';
  if (!plan.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(plan.startDate)) return 'startDate 必须为 YYYY-MM-DD 格式。';
  if (!plan.endDate || !/^\d{4}-\d{2}-\d{2}$/.test(plan.endDate)) return 'endDate 必须为 YYYY-MM-DD 格式。';
  if (parseISODate(plan.startDate) > parseISODate(plan.endDate)) return 'startDate 不能晚于 endDate。';
  if (!Array.isArray(plan.stages) || plan.stages.length === 0) return 'stages 必须是非空数组。';
  for (const stage of plan.stages) {
    if (!stage.id || !stage.title || !Array.isArray(stage.units) || stage.units.length === 0) {
      return `阶段 "${stage?.title || stage?.id || '?'}" 缺少必要字段或 units。`;
    }
    for (const unit of stage.units) {
      if (!unit.id || !unit.title || !unit.startDate || !unit.endDate) {
        return `单元 "${unit?.title || unit?.id || '?'}" 缺少 id/title/startDate/endDate。`;
      }
    }
  }
  return null;
}

async function fetchDefaultPlan() {
  const res = await fetch('./data/plan.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`无法加载 data/plan.json (${res.status})`);
  return res.json();
}

function indexPlan(plan) {
  state.plan = {
    dailyTargetMinutes: 30,
    defaultMoods: DEFAULT_MOODS,
    ...plan,
    id: plan.id || `plan-${plan.startDate}-${plan.endDate}`
  };
  state.allDates = generateDateRange(state.plan.startDate, state.plan.endDate);
  state.dateToUnitMap = new Map();

  for (const stage of state.plan.stages) {
    for (const unit of stage.units) {
      const unitDates = generateDateRange(unit.startDate, unit.endDate);
      for (const d of unitDates) {
        state.dateToUnitMap.set(d, { stage, unit });
      }
    }
  }
}

function getAllUnits() {
  const list = [];
  for (const stage of state.plan.stages) {
    for (const unit of stage.units) {
      list.push({ stage, unit });
    }
  }
  return list;
}

function findUnitById(unitId) {
  for (const stage of state.plan.stages) {
    for (const unit of stage.units) {
      if (unit.id === unitId) return { stage, unit };
    }
  }
  return null;
}

/* ==========================================================================
   Stats Computation
   ========================================================================== */

function getMinutesLevel(minutes, target) {
  if (!minutes || minutes <= 0) return 0;
  if (minutes < target) return 1;
  if (minutes < target * 1.5) return 2;
  if (minutes < target * 2) return 3;
  return 4;
}

function computeStatsForDates(dates) {
  let daysCompleted = 0;
  let totalMinutes = 0;
  for (const d of dates) {
    const m = Number(state.userData.dailyLogs[d] || 0);
    if (m > 0) {
      daysCompleted += 1;
      totalMinutes += m;
    }
  }
  return {
    daysCompleted,
    totalDays: dates.length,
    totalMinutes,
    totalHours: totalMinutes / 60,
    percent: dates.length ? (daysCompleted / dates.length) * 100 : 0
  };
}

function computeStreaks() {
  const loggedSet = new Set(
    state.allDates.filter((d) => Number(state.userData.dailyLogs[d] || 0) > 0)
  );
  if (loggedSet.size === 0) return { current: 0, best: 0 };

  // Best streak across plan dates
  let best = 0;
  let run = 0;
  for (const d of state.allDates) {
    if (loggedSet.has(d)) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }

  // Current streak
  const today = getTodayISO();
  const inRange = today >= state.plan.startDate && today <= state.plan.endDate;
  let anchor = null;

  if (inRange) {
    if (loggedSet.has(today)) {
      anchor = today;
    } else {
      const yesterday = addDaysISO(today, -1);
      if (loggedSet.has(yesterday)) anchor = yesterday;
    }
  } else {
    // Outside active plan window (e.g. previewing before startDate or reviewing after endDate):
    // measure consecutive streak ending at the most recently logged date in the plan.
    for (let i = state.allDates.length - 1; i >= 0; i -= 1) {
      if (loggedSet.has(state.allDates[i])) {
        anchor = state.allDates[i];
        break;
      }
    }
  }

  let current = 0;
  if (anchor) {
    let cursor = anchor;
    while (loggedSet.has(cursor)) {
      current += 1;
      cursor = addDaysISO(cursor, -1);
    }
  }

  return { current, best };
}

function getEffectiveUnitStatus(unit) {
  const uData = getUnitData(unit.id);
  if (uData.status && uData.status !== 'not_started') {
    return uData.status;
  }
  const dates = generateDateRange(unit.startDate, unit.endDate);
  const st = computeStatsForDates(dates);
  if (st.daysCompleted === st.totalDays && st.totalDays > 0) return 'completed';
  if (st.daysCompleted > 0) return 'in_progress';
  return 'not_started';
}

function isStageCompleted(stage) {
  const stageDates = generateDateRange(stage.startDate, stage.endDate);
  const st = computeStatsForDates(stageDates);
  const allUnitsMarkedDone = stage.units.every((u) => getUnitData(u.id).status === 'completed');
  return (st.totalDays > 0 && st.daysCompleted === st.totalDays) || allUnitsMarkedDone;
}

/* ==========================================================================
   Rendering: Header, KPIs, Top-Level Check-In Matrix
   ========================================================================== */

function renderHeaderMeta() {
  const titleEl = document.getElementById('plan-title');
  const badgeEl = document.getElementById('template-badge');
  const footerNote = document.getElementById('template-footer-note');

  titleEl.textContent = state.plan.title;
  document.title = state.plan.title;

  if (state.plan.isReferenceTemplate && !state.isCustomPlan) {
    badgeEl.textContent = '参考模板 · 仅为示例，可自由修改/导入';
    badgeEl.classList.remove('hidden');
    footerNote.textContent =
      state.plan.templateNotice || '默认内容仅为参考模板，支持导入自定义 data/plan.json';
  } else {
    badgeEl.textContent = '自定义计划';
    badgeEl.classList.remove('hidden');
    footerNote.textContent = '当前使用自定义阅读计划（可在设置中导出或恢复默认模板）';
  }
}

function renderKPIs() {
  const stats = computeStatsForDates(state.allDates);
  const streaks = computeStreaks();
  const targetHours = (state.allDates.length * (state.plan.dailyTargetMinutes || 30)) / 60;

  document.getElementById('kpi-days').textContent = `${stats.daysCompleted} / ${stats.totalDays}`;
  document.getElementById('kpi-hours').textContent = `${stats.totalHours.toFixed(1)} h`;
  document.getElementById('kpi-hours-target').textContent = `/ ${targetHours.toFixed(1)} h`;
  document.getElementById('kpi-streak').textContent = `${streaks.current} 天`;
  document.getElementById('kpi-best-streak').textContent = `最长 ${streaks.best} 天`;
  document.getElementById('kpi-percent').textContent = `${stats.percent.toFixed(1)}%`;

  const fill = document.getElementById('kpi-progress-fill');
  const wrap = document.getElementById('kpi-progress-bar-wrap');
  fill.style.width = `${Math.min(100, stats.percent).toFixed(1)}%`;
  wrap.setAttribute('aria-valuenow', String(Math.round(stats.percent)));

  document.getElementById('matrix-date-range').textContent =
    `${state.plan.startDate} – ${state.plan.endDate} (${state.allDates.length}天)`;
}

function renderMatrix() {
  const container = document.getElementById('checkin-matrix');
  const today = getTodayISO();
  const target = state.plan.dailyTargetMinutes || 30;
  const activeUnitId = state.activeView.type === 'unit' ? state.activeView.id : null;

  // Group dates by YYYY.MM
  const monthMap = new Map();
  for (const iso of state.allDates) {
    const key = iso.slice(0, 7).replace('-', '.');
    if (!monthMap.has(key)) monthMap.set(key, []);
    monthMap.get(key).push(iso);
  }

  const frag = document.createDocumentFragment();
  for (const [monthKey, dates] of monthMap.entries()) {
    const doneInMonth = dates.filter((d) => Number(state.userData.dailyLogs[d] || 0) > 0).length;

    const group = document.createElement('div');
    group.className = 'month-group';

    const label = document.createElement('div');
    label.className = 'month-label';
    label.innerHTML = `<span>${monthKey}</span><span class="month-count">${doneInMonth}/${dates.length}</span>`;
    group.appendChild(label);

    const grid = document.createElement('div');
    grid.className = 'month-cells';
    grid.setAttribute('role', 'row');

    for (const iso of dates) {
      const minutes = Number(state.userData.dailyLogs[iso] || 0);
      const level = getMinutesLevel(minutes, target);
      const mapped = state.dateToUnitMap.get(iso);
      const dayNum = Number(iso.slice(8, 10));

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-cell';
      btn.dataset.date = iso;
      btn.dataset.level = String(level);
      btn.textContent = String(dayNum);

      if (iso === today) btn.classList.add('is-today');
      if (mapped && mapped.unit.id === activeUnitId) btn.classList.add('in-active-unit');
      if (state.selectedDate === iso) btn.classList.add('is-selected');

      const unitHint = mapped ? `${mapped.unit.code} ${mapped.unit.title}` : '计划日期';
      const statusHint = minutes > 0 ? `已读 ${minutes} 分钟` : '未打卡';
      btn.title = `${iso} · ${statusHint}\n${unitHint}`;
      btn.setAttribute('aria-label', `${iso}，${statusHint}，${unitHint}`);
      btn.setAttribute('aria-pressed', minutes > 0 ? 'true' : 'false');

      btn.addEventListener('click', (e) => handleDateCellClick(iso, e.shiftKey));
      grid.appendChild(btn);
    }

    group.appendChild(grid);
    frag.appendChild(group);
  }

  container.innerHTML = '';
  container.appendChild(frag);
  renderDateEditorBar();
}

function handleDateCellClick(iso, shiftToggle = false) {
  const currentMin = Number(state.userData.dailyLogs[iso] || 0);
  const defaultMin = state.plan.dailyTargetMinutes || 30;

  if (shiftToggle) {
    if (currentMin > 0) {
      delete state.userData.dailyLogs[iso];
    } else {
      state.userData.dailyLogs[iso] = defaultMin;
    }
    state.selectedDate = iso;
    saveUserData();
    renderAllDynamic();
    return;
  }

  if (currentMin <= 0) {
    // First click on unchecked day: check in immediately with target minutes & open editor bar
    state.userData.dailyLogs[iso] = defaultMin;
    state.selectedDate = iso;
    saveUserData();
    renderAllDynamic();
  } else if (state.selectedDate === iso) {
    // Clicking already-selected checked day closes editor (or user can edit/uncheck in bar)
    state.selectedDate = null;
    renderMatrix();
  } else {
    // Clicking another checked day opens editor bar to adjust minutes or uncheck
    state.selectedDate = iso;
    renderMatrix();
  }
}

function renderDateEditorBar() {
  const bar = document.getElementById('date-editor-bar');
  if (!state.selectedDate) {
    bar.classList.add('hidden');
    return;
  }

  bar.classList.remove('hidden');
  const iso = state.selectedDate;
  const minutes = Number(state.userData.dailyLogs[iso] || 0);
  const mapped = state.dateToUnitMap.get(iso);

  document.getElementById('editor-date-label').textContent = iso;
  document.getElementById('editor-unit-label').textContent = mapped
    ? `${mapped.stage.code} · ${mapped.unit.code}`
    : '计划外日期';

  const input = document.getElementById('editor-minutes-input');
  input.value = String(minutes);

  document.querySelectorAll('.quick-min-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.min) === minutes);
  });

  const uncheckBtn = document.getElementById('editor-uncheck-btn');
  uncheckBtn.disabled = minutes <= 0;
}

/* ==========================================================================
   Rendering: Sidebar & Mobile Selector
   ========================================================================== */

function renderSidebar() {
  const sidebar = document.getElementById('stage-sidebar');
  const mobileSelect = document.getElementById('mobile-unit-select');

  let sidebarHTML = '';
  let selectHTML = '';

  for (const stage of state.plan.stages) {
    const stageDates = generateDateRange(stage.startDate, stage.endDate);
    const stageStats = computeStatsForDates(stageDates);
    const done = isStageCompleted(stage);

    sidebarHTML += `
      <div class="sidebar-stage-group">
        <div class="sidebar-stage-head">
          <span class="sidebar-stage-title">${escapeHTML(stage.code)} · ${escapeHTML(stage.title)}</span>
          <span class="stage-done-badge ${done ? 'completed' : ''}" title="本阶段打卡进度">
            ${done ? '✓ ' : ''}${stageStats.daysCompleted}/${stageStats.totalDays}d
          </span>
        </div>
    `;

    selectHTML += `<optgroup label="${escapeHTML(stage.code)} · ${escapeHTML(stage.title)} (${stageStats.daysCompleted}/${stageStats.totalDays}d)">`;

    for (const unit of stage.units) {
      const unitDates = generateDateRange(unit.startDate, unit.endDate);
      const uStats = computeStatsForDates(unitDates);
      const effStatus = getEffectiveUnitStatus(unit);
      const isActive = state.activeView.type === 'unit' && state.activeView.id === unit.id;

      const dotClass =
        effStatus === 'completed'
          ? 'completed'
          : effStatus === 'in_progress'
            ? 'in-progress'
            : '';

      sidebarHTML += `
        <button
          type="button"
          class="sidebar-unit-btn ${isActive ? 'active' : ''}"
          data-nav-unit="${escapeHTML(unit.id)}"
          aria-current="${isActive ? 'page' : 'false'}"
        >
          <div class="sidebar-unit-row">
            <span class="sidebar-unit-code">
              <span class="status-dot ${dotClass}" aria-hidden="true"></span>
              ${escapeHTML(unit.code)}
            </span>
            <span class="sidebar-unit-progress">${uStats.daysCompleted}/${uStats.totalDays}d</span>
          </div>
          <div class="sidebar-unit-name">${escapeHTML(unit.title)}</div>
        </button>
      `;

      selectHTML += `
        <option value="unit:${escapeHTML(unit.id)}" ${isActive ? 'selected' : ''}>
          ${escapeHTML(unit.code)} · ${escapeHTML(unit.title)} (${uStats.daysCompleted}/${uStats.totalDays}d)
        </option>
      `;
    }

    sidebarHTML += `</div>`;
    selectHTML += `</optgroup>`;
  }

  const isSynth = state.activeView.type === 'synthesis';
  sidebarHTML += `
    <div class="sidebar-divider"></div>
    <button
      type="button"
      class="sidebar-synthesis-btn ${isSynth ? 'active' : ''}"
      data-nav-synthesis="true"
      aria-current="${isSynth ? 'page' : 'false'}"
    >
      <span>总复盘 · Final Synthesis</span>
      <span class="mono-text" style="font-size:0.75rem;color:var(--text-muted)">→</span>
    </button>
  `;

  selectHTML += `<option value="synthesis" ${isSynth ? 'selected' : ''}>总复盘 · Final Synthesis</option>`;

  sidebar.innerHTML = sidebarHTML;
  mobileSelect.innerHTML = selectHTML;

  sidebar.querySelectorAll('[data-nav-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setActiveView({ type: 'unit', id: btn.dataset.navUnit });
    });
  });

  const synthBtn = sidebar.querySelector('[data-nav-synthesis]');
  if (synthBtn) {
    synthBtn.addEventListener('click', () => {
      setActiveView({ type: 'synthesis', id: null });
    });
  }
}

/* ==========================================================================
   Rendering: Active Workspace (Unit View & Final Synthesis View)
   ========================================================================== */

function renderWorkspace() {
  const main = document.getElementById('workspace-main');
  if (state.activeView.type === 'synthesis') {
    renderSynthesisView(main);
    return;
  }

  const found = findUnitById(state.activeView.id) || getAllUnits()[0];
  if (!found) {
    main.innerHTML = '<div class="panel-card">未找到可用单元，请检查 plan.json。</div>';
    return;
  }

  state.activeView = { type: 'unit', id: found.unit.id };
  renderUnitView(main, found.stage, found.unit);
}

function renderUnitView(container, stage, unit) {
  const stageDates = generateDateRange(stage.startDate, stage.endDate);
  const stageStats = computeStatsForDates(stageDates);
  const stageDone = isStageCompleted(stage);
  const stageData = getStageData(stage.id);

  const unitDates = generateDateRange(unit.startDate, unit.endDate);
  const unitStats = computeStatsForDates(unitDates);
  const unitData = getUnitData(unit.id);
  const today = getTodayISO();

  const allUnits = getAllUnits();
  const currentIdx = allUnits.findIndex((item) => item.unit.id === unit.id);
  const prevItem = currentIdx > 0 ? allUnits[currentIdx - 1] : null;
  const nextItem = currentIdx < allUnits.length - 1 ? allUnits[currentIdx + 1] : null;

  const baseMoods = state.plan.defaultMoods || DEFAULT_MOODS;
  const allMoods = [...new Set([...baseMoods, ...(unitData.customMoods || [])])];

  const booksHTML = (unit.books || [])
    .map(
      (b) => `
      <div class="book-chip">
        <span class="book-title">《${escapeHTML(b.title)}》</span>
        ${b.author ? `<span class="book-author">${escapeHTML(b.author)}</span>` : ''}
      </div>`
    )
    .join('');

  const breakdownHTML = (unit.breakdown || [])
    .map((line) => `<li>${escapeHTML(line)}</li>`)
    .join('');

  const tipsHTML = (unit.linkTips || [])
    .map((tip) => `<li>${escapeHTML(tip)}</li>`)
    .join('');

  const bubblesHTML = unitDates
    .map((iso) => {
      const m = Number(state.userData.dailyLogs[iso] || 0);
      const checked = m > 0;
      return `
        <button
          type="button"
          class="unit-day-bubble ${checked ? 'checked' : ''} ${iso === today ? 'is-today' : ''}"
          data-bubble-date="${iso}"
          aria-pressed="${checked ? 'true' : 'false'}"
          title="${iso}：${checked ? `已读 ${m} 分钟` : '点击打卡'}"
        >
          <span class="bubble-date">${formatShortMD(iso)}</span>
          <span class="bubble-min">${checked ? `${m}m` : '—'}</span>
        </button>
      `;
    })
    .join('');

  const moodsHTML = allMoods
    .map((mood) => {
      const active = (unitData.moods || []).includes(mood);
      return `
        <button
          type="button"
          class="mood-pill ${active ? 'active' : ''}"
          data-mood="${escapeHTML(mood)}"
          aria-pressed="${active ? 'true' : 'false'}"
        >
          ${escapeHTML(mood)}
        </button>
      `;
    })
    .join('');

  const questionsHTML = (unit.guidingQuestions || [])
    .map((q, idx) => {
      const ans = unitData.questionAnswers?.[String(idx)] || '';
      return `
        <div class="question-card">
          <div class="question-prompt">
            <span class="question-index">Q${idx + 1}</span>
            <span>${escapeHTML(q)}</span>
          </div>
          <label class="sr-only" for="q-answer-${idx}">问题 ${idx + 1} 的思考记录</label>
          <textarea
            id="q-answer-${idx}"
            class="textarea-control textarea-sm"
            data-question-idx="${idx}"
            placeholder="选填：写下一两句即兴思考或关键词……"
          >${escapeHTML(ans)}</textarea>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <!-- Stage Context, Milestone & Stage-Level Export Bar -->
    <div class="panel-card stage-bar">
      <div class="stage-bar-top">
        <div class="stage-bar-title-group">
          <div class="stage-eyebrow">
            <span class="mono-text">${escapeHTML(stage.code)}</span>
            <span>·</span>
            <span class="mono-text">${escapeHTML(stage.startDate)} – ${escapeHTML(stage.endDate)}</span>
            <span class="stage-done-badge ${stageDone ? 'completed' : ''}">
              ${stageDone ? '✓ 阶段通关' : `${stageStats.daysCompleted}/${stageStats.totalDays} 天 · ${stageStats.totalHours.toFixed(1)}h`}
            </span>
          </div>
          <h2 class="stage-heading">${escapeHTML(stage.title)}</h2>
          ${stage.theme ? `<p class="stage-theme-text">${escapeHTML(stage.theme)}</p>` : ''}
        </div>

        <div class="stage-actions">
          <button id="stage-export-md-btn" class="btn btn-sm btn-primary" type="button">
            下载本阶段阅读记录 (.md)
          </button>
          <button id="stage-export-print-btn" class="btn btn-sm btn-secondary" type="button">
            打印本阶段 / PDF
          </button>
        </div>
      </div>

      <div class="stage-user-row">
        <div class="field-group">
          <label class="field-label" for="stage-takeaway-input">
            本阶段一句话总结（用户填写）
          </label>
          <input
            id="stage-takeaway-input"
            class="input-control"
            type="text"
            value="${escapeHTML(stageData.takeaway)}"
            placeholder="例如：把市场史和个人意义放在同一张坐标纸上后，视野开阔了许多。"
          />
        </div>
        <div class="field-group">
          <label class="field-label" for="stage-milestone-date">阶段达成日期</label>
          <input
            id="stage-milestone-date"
            class="input-control mono-text"
            type="date"
            value="${escapeHTML(stageData.milestoneDate)}"
          />
        </div>
      </div>
    </div>

    <!-- Active Unit Card -->
    <article class="panel-card">
      <div class="unit-header">
        <div class="unit-title-block">
          <div class="unit-meta-pills">
            <span class="pill pill-solid pill-mono">${escapeHTML(unit.code)}</span>
            <span class="pill pill-mono">${escapeHTML(unit.startDate)} – ${escapeHTML(unit.endDate)} (${unitDates.length}天)</span>
            ${unit.dimension ? `<span class="pill">${escapeHTML(unit.dimension)}</span>` : ''}
            ${unit.difficulty ? `<span class="pill pill-mono">难度 ${escapeHTML(unit.difficulty)}</span>` : ''}
            <span class="pill pill-mono">已打卡 ${unitStats.daysCompleted}/${unitStats.totalDays}d · ${unitStats.totalHours.toFixed(1)}h</span>
          </div>
          <h2 class="unit-heading">${escapeHTML(unit.title)}</h2>
        </div>

        <div class="unit-export-actions">
          <button id="unit-export-md-btn" class="btn btn-xs btn-secondary" type="button">导出本单元 .md</button>
          <button id="unit-export-print-btn" class="btn btn-xs btn-ghost" type="button">打印本单元</button>
        </div>
      </div>

      <!-- Reference Template Content -->
      <div class="section-divider-head">
        <span class="section-label">书目、节奏拆解与关联提示</span>
        <span class="section-origin-tag">参考模板 · 来自 data/plan.json</span>
      </div>

      <div class="reference-box">
        <div class="book-list">${booksHTML}</div>
        ${
          breakdownHTML
            ? `<div class="ref-sub-block">
                <div class="ref-sub-title">阅读拆解</div>
                <ul class="ref-list">${breakdownHTML}</ul>
              </div>`
            : ''
        }
        ${
          tipsHTML
            ? `<div class="ref-sub-block">
                <div class="ref-sub-title">跨书 / 公开课关联提示</div>
                <ul class="ref-list">${tipsHTML}</ul>
              </div>`
            : ''
        }
      </div>

      <!-- Unit Daily Check-In Bubbles -->
      <div class="section-divider-head">
        <span class="section-label">本单元每日打卡气泡</span>
        <span class="section-origin-tag">与顶部矩阵实时同步</span>
      </div>
      <div class="unit-bubbles-wrap" id="unit-bubbles-wrap">${bubblesHTML}</div>

      <!-- User-Fillable Fields -->
      <div class="section-divider-head">
        <span class="section-label">我的阅读记录与复盘</span>
        <span class="section-origin-tag">用户填写 · 自动保存至本地</span>
      </div>

      <div class="user-fields-grid">
        <div class="status-meta-row">
          <div class="field-group">
            <label class="field-label" for="unit-status-select">单元状态</label>
            <select id="unit-status-select" class="select-control">
              <option value="not_started" ${unitData.status === 'not_started' ? 'selected' : ''}>未开始</option>
              <option value="in_progress" ${unitData.status === 'in_progress' ? 'selected' : ''}>进行中</option>
              <option value="completed" ${unitData.status === 'completed' ? 'selected' : ''}>已完成</option>
              <option value="custom" ${unitData.status === 'custom' ? 'selected' : ''}>自定义状态</option>
            </select>
          </div>

          <div class="field-group">
            <label class="field-label" for="unit-completed-date">实际完成日期</label>
            <input
              id="unit-completed-date"
              class="input-control mono-text"
              type="date"
              value="${escapeHTML(unitData.completedDate)}"
            />
          </div>

          <div class="field-group ${unitData.status === 'custom' ? '' : 'hidden'}" id="custom-status-wrap">
            <label class="field-label" for="unit-custom-status">自定义状态文本</label>
            <input
              id="unit-custom-status"
              class="input-control"
              type="text"
              value="${escapeHTML(unitData.customStatus)}"
              placeholder="例如：跳读精要 / 二刷中"
            />
          </div>
        </div>

        <div class="field-group">
          <span class="field-label">
            阅读状态 / 体感标签
            <span class="field-hint">可多选或添加自定义标签</span>
          </span>
          <div class="mood-pills-row" id="mood-pills-row">
            ${moodsHTML}
            <form id="custom-tag-form" class="custom-tag-form">
              <label class="sr-only" for="custom-tag-input">添加自定义状态标签</label>
              <input
                id="custom-tag-input"
                class="custom-tag-input"
                type="text"
                maxlength="20"
                placeholder="+ 自定义标签"
              />
              <button class="btn btn-xs btn-ghost" type="submit">添加</button>
            </form>
          </div>
        </div>

        ${
          questionsHTML
            ? `<div class="field-group">
                <span class="field-label">
                  轻量化引导问题
                  <span class="field-hint">选填，不必每题都答</span>
                </span>
                <div class="questions-list">${questionsHTML}</div>
              </div>`
            : ''
        }

        <div class="field-group">
          <label class="field-label" for="unit-reflection-1">
            复盘 1 · 金句、核心概念或灵感火花
          </label>
          <textarea
            id="unit-reflection-1"
            class="textarea-control"
            placeholder="摘录最打动你的一句话、一个概念模型，或灵光一现的联想……"
          >${escapeHTML(unitData.reflection1)}</textarea>
        </div>

        <div class="field-group">
          <label class="field-label" for="unit-reflection-2">
            复盘 2 · 解释了什么现实观察，或启发了什么具体行动？
          </label>
          <textarea
            id="unit-reflection-2"
            class="textarea-control"
            placeholder="它帮你看懂了身边的哪个现象？或者打算在生活/工作中尝试什么小改变？"
          >${escapeHTML(unitData.reflection2)}</textarea>
        </div>

        <div class="field-group">
          <label class="field-label" for="unit-reward-input">
            通关小奖励 / 里程碑记录
          </label>
          <input
            id="unit-reward-input"
            class="input-control"
            type="text"
            value="${escapeHTML(unitData.reward)}"
            placeholder="例如：喝一杯手冲咖啡 / 去散步一小时 / 买一本心仪的新书"
          />
        </div>
      </div>

      <!-- Prev / Next Unit Navigation -->
      <div class="unit-nav-footer">
        ${
          prevItem
            ? `<button id="prev-unit-btn" class="btn btn-sm btn-ghost" type="button">← ${escapeHTML(prevItem.unit.code)} ${escapeHTML(prevItem.unit.title)}</button>`
            : `<span></span>`
        }
        ${
          nextItem
            ? `<button id="next-unit-btn" class="btn btn-sm btn-secondary" type="button">${escapeHTML(nextItem.unit.code)} ${escapeHTML(nextItem.unit.title)} →</button>`
            : `<button id="goto-synthesis-btn" class="btn btn-sm btn-primary" type="button">前往总复盘 · Final Synthesis →</button>`
        }
      </div>
    </article>
  `;

  bindUnitViewEvents(stage, unit, prevItem, nextItem);
}

function bindUnitViewEvents(stage, unit, prevItem, nextItem) {
  const stageData = getStageData(stage.id);
  const unitData = getUnitData(unit.id);

  // Stage takeaway & milestone date
  const stageTakeaway = document.getElementById('stage-takeaway-input');
  stageTakeaway.addEventListener('input', () => {
    stageData.takeaway = stageTakeaway.value;
    saveUserData();
  });

  const stageDate = document.getElementById('stage-milestone-date');
  stageDate.addEventListener('change', () => {
    stageData.milestoneDate = stageDate.value;
    saveUserData();
  });

  // Stage Exports
  document.getElementById('stage-export-md-btn').addEventListener('click', () => {
    downloadMarkdown('stage', { stage });
  });
  document.getElementById('stage-export-print-btn').addEventListener('click', () => {
    printSummary('stage', { stage });
  });

  // Unit Exports
  document.getElementById('unit-export-md-btn').addEventListener('click', () => {
    downloadMarkdown('unit', { stage, unit });
  });
  document.getElementById('unit-export-print-btn').addEventListener('click', () => {
    printSummary('unit', { stage, unit });
  });

  // Unit daily bubbles
  document.querySelectorAll('[data-bubble-date]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      handleDateCellClick(btn.dataset.bubbleDate, e.shiftKey);
    });
  });

  // Status & completion date
  const statusSelect = document.getElementById('unit-status-select');
  const customWrap = document.getElementById('custom-status-wrap');
  const completedDateInput = document.getElementById('unit-completed-date');

  statusSelect.addEventListener('change', () => {
    unitData.status = statusSelect.value;
    customWrap.classList.toggle('hidden', unitData.status !== 'custom');
    if (unitData.status === 'completed' && !unitData.completedDate) {
      unitData.completedDate = getTodayISO();
      completedDateInput.value = unitData.completedDate;
    }
    saveUserData();
    renderSidebar();
  });

  document.getElementById('unit-custom-status').addEventListener('input', (e) => {
    unitData.customStatus = e.target.value;
    saveUserData();
  });

  completedDateInput.addEventListener('change', (e) => {
    unitData.completedDate = e.target.value;
    saveUserData();
  });

  // Mood pills
  document.querySelectorAll('[data-mood]').forEach((pill) => {
    pill.addEventListener('click', () => {
      const mood = pill.dataset.mood;
      const idx = unitData.moods.indexOf(mood);
      if (idx >= 0) {
        unitData.moods.splice(idx, 1);
      } else {
        unitData.moods.push(mood);
      }
      saveUserData();
      pill.classList.toggle('active');
      pill.setAttribute('aria-pressed', pill.classList.contains('active') ? 'true' : 'false');
    });
  });

  // Custom mood tag form
  document.getElementById('custom-tag-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('custom-tag-input');
    const tag = input.value.trim();
    if (!tag) return;
    if (!unitData.customMoods.includes(tag)) unitData.customMoods.push(tag);
    if (!unitData.moods.includes(tag)) unitData.moods.push(tag);
    saveUserData();
    renderWorkspace();
  });

  // Guiding question answers
  document.querySelectorAll('[data-question-idx]').forEach((ta) => {
    ta.addEventListener('input', () => {
      unitData.questionAnswers[ta.dataset.questionIdx] = ta.value;
      saveUserData();
    });
  });

  // Reflections & reward
  document.getElementById('unit-reflection-1').addEventListener('input', (e) => {
    unitData.reflection1 = e.target.value;
    saveUserData();
  });

  document.getElementById('unit-reflection-2').addEventListener('input', (e) => {
    unitData.reflection2 = e.target.value;
    saveUserData();
  });

  document.getElementById('unit-reward-input').addEventListener('input', (e) => {
    unitData.reward = e.target.value;
    saveUserData();
  });

  // Prev / Next buttons
  const prevBtn = document.getElementById('prev-unit-btn');
  if (prevBtn && prevItem) {
    prevBtn.addEventListener('click', () => setActiveView({ type: 'unit', id: prevItem.unit.id }));
  }
  const nextBtn = document.getElementById('next-unit-btn');
  if (nextBtn && nextItem) {
    nextBtn.addEventListener('click', () => setActiveView({ type: 'unit', id: nextItem.unit.id }));
  }
  const gotoSynth = document.getElementById('goto-synthesis-btn');
  if (gotoSynth) {
    gotoSynth.addEventListener('click', () => setActiveView({ type: 'synthesis', id: null }));
  }
}

function renderSynthesisView(container) {
  const synth = state.userData.synthesis;
  const stats = computeStatsForDates(state.allDates);

  // Collect all book titles from plan as datalist suggestions
  const allBookTitles = [];
  for (const stage of state.plan.stages) {
    for (const unit of stage.units) {
      for (const b of unit.books || []) {
        allBookTitles.push(b.title);
      }
    }
  }

  const datalistOptions = allBookTitles
    .map((t) => `<option value="${escapeHTML(t)}"></option>`)
    .join('');

  const topBooksHTML = synth.topBooks
    .map(
      (item, idx) => `
      <div class="top-book-row">
        <div class="rank-badge">#${idx + 1}</div>
        <div>
          <label class="sr-only" for="top-book-title-${idx}">第 ${idx + 1} 本最具影响力的书</label>
          <input
            id="top-book-title-${idx}"
            class="input-control"
            type="text"
            list="plan-books-datalist"
            value="${escapeHTML(item.title)}"
            placeholder="选择或输入书名"
          />
        </div>
        <div>
          <label class="sr-only" for="top-book-reason-${idx}">入选理由</label>
          <input
            id="top-book-reason-${idx}"
            class="input-control"
            type="text"
            value="${escapeHTML(item.reason)}"
            placeholder="它改变了你什么想法、视角或习惯？"
          />
        </div>
      </div>
    `
    )
    .join('');

  const stageRowsHTML = state.plan.stages
    .map((stage) => {
      const sDates = generateDateRange(stage.startDate, stage.endDate);
      const sStats = computeStatsForDates(sDates);
      const sData = getStageData(stage.id);
      return `
        <tr>
          <td class="mono-text" style="white-space:nowrap">${escapeHTML(stage.code)} · ${escapeHTML(stage.title)}</td>
          <td class="mono-text" style="white-space:nowrap">${sStats.daysCompleted}/${sStats.totalDays}d (${sStats.totalHours.toFixed(1)}h)</td>
          <td class="mono-text" style="white-space:nowrap">${escapeHTML(sData.milestoneDate || '—')}</td>
          <td>${escapeHTML(sData.takeaway || '—')}</td>
        </tr>
      `;
    })
    .join('');

  container.innerHTML = `
    <article class="panel-card">
      <div class="unit-header">
        <div class="unit-title-block">
          <div class="unit-meta-pills">
            <span class="pill pill-solid">Final Synthesis</span>
            <span class="pill pill-mono">${stats.daysCompleted} / ${stats.totalDays} 天 · ${stats.totalHours.toFixed(1)} h</span>
          </div>
          <h2 class="unit-heading">总复盘 · 起点与通关后的视角对照</h2>
        </div>

        <div class="unit-export-actions">
          <button id="synth-export-md-btn" class="btn btn-sm btn-primary" type="button">导出完整归档 (.md)</button>
          <button id="synth-export-print-btn" class="btn btn-sm btn-secondary" type="button">黑白打印 / PDF</button>
        </div>
      </div>

      <div class="section-divider-head">
        <span class="section-label">起点视角 vs. 通关后视角</span>
        <span class="section-origin-tag">用户填写 · 自动保存至本地</span>
      </div>

      <div class="perspective-grid">
        <div class="field-group">
          <label class="field-label" for="synth-start-perspective">
            起点视角（计划开始时）
          </label>
          <textarea
            id="synth-start-perspective"
            class="textarea-control"
            style="min-height:110px"
            placeholder="开始这段阅读前，你最关心哪些问题？对世界、工作或幸福有什么困惑或直觉？"
          >${escapeHTML(synth.startPerspective)}</textarea>
        </div>

        <div class="field-group">
          <label class="field-label" for="synth-finish-perspective">
            通关后视角（完成计划后）
          </label>
          <textarea
            id="synth-finish-perspective"
            class="textarea-control"
            style="min-height:110px"
            placeholder="读完这几个阶段后，哪些原本模糊的问题变清晰了？哪些旧看法被刷新了？"
          >${escapeHTML(synth.finishPerspective)}</textarea>
        </div>
      </div>

      <div class="section-divider-head">
        <span class="section-label">Top 3 最具影响力的书</span>
        <span class="section-origin-tag">可从本计划书单选择或自由输入</span>
      </div>
      <datalist id="plan-books-datalist">${datalistOptions}</datalist>
      <div class="top-books-list">${topBooksHTML}</div>

      <div class="section-divider-head">
        <span class="section-label">写给未来自己的结语</span>
      </div>
      <div class="field-group">
        <label class="sr-only" for="synth-closing-note">写给未来自己的结语</label>
        <textarea
          id="synth-closing-note"
          class="textarea-control"
          style="min-height:100px"
          placeholder="留给半年或一年后的自己一段话：下一轮阅读计划想探索什么方向？"
        >${escapeHTML(synth.closingNote)}</textarea>
      </div>

      <div class="section-divider-head">
        <span class="section-label">各阶段里程碑一览</span>
      </div>
      <div style="overflow-x:auto">
        <table class="stage-overview-table">
          <thead>
            <tr>
              <th>阶段</th>
              <th>打卡进度</th>
              <th>达成日期</th>
              <th>一句话总结</th>
            </tr>
          </thead>
          <tbody>${stageRowsHTML}</tbody>
        </table>
      </div>
    </article>
  `;

  document.getElementById('synth-export-md-btn').addEventListener('click', () => {
    downloadMarkdown('full');
  });
  document.getElementById('synth-export-print-btn').addEventListener('click', () => {
    printSummary('full');
  });

  document.getElementById('synth-start-perspective').addEventListener('input', (e) => {
    synth.startPerspective = e.target.value;
    saveUserData();
  });
  document.getElementById('synth-finish-perspective').addEventListener('input', (e) => {
    synth.finishPerspective = e.target.value;
    saveUserData();
  });
  document.getElementById('synth-closing-note').addEventListener('input', (e) => {
    synth.closingNote = e.target.value;
    saveUserData();
  });

  synth.topBooks.forEach((item, idx) => {
    document.getElementById(`top-book-title-${idx}`).addEventListener('input', (e) => {
      item.title = e.target.value;
      saveUserData();
    });
    document.getElementById(`top-book-reason-${idx}`).addEventListener('input', (e) => {
      item.reason = e.target.value;
      saveUserData();
    });
  });
}

function setActiveView(view) {
  state.activeView = view;
  try {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_VIEW, JSON.stringify(view));
  } catch {
    // ignore
  }
  renderMatrix();
  renderSidebar();
  renderWorkspace();
}

function renderAllDynamic() {
  renderKPIs();
  renderMatrix();
  renderSidebar();
  renderWorkspace();
}

/* ==========================================================================
   Built-in Focus Timer
   ========================================================================== */

function formatTimerClock(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function playSubtleChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(528, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.9);
  } catch {
    // ignore audio restrictions
  }
}

function updateTimerUI() {
  const display = document.getElementById('timer-display');
  const toggleBtn = document.getElementById('timer-toggle-btn');
  const checkinBtn = document.getElementById('timer-checkin-btn');
  const widget = document.querySelector('.timer-widget');

  const clock = formatTimerClock(state.timer.remainingSeconds);
  display.textContent = clock;
  toggleBtn.textContent = state.timer.running ? '暂停' : state.timer.completed ? '重来' : '开始';
  widget.classList.toggle('running', state.timer.running);

  // Show one-click check-in button when finished OR when user has read >= 1 minute
  const showCheckin = state.timer.completed || state.timer.elapsedSeconds >= 60;
  checkinBtn.classList.toggle('hidden', !showCheckin);

  if (state.timer.running) {
    document.title = `${clock} · ${state.plan?.title || 'Reading Log'}`;
  } else if (state.plan) {
    document.title = state.plan.title;
  }
}

function toggleTimer() {
  if (state.timer.running) {
    clearInterval(state.timer.intervalId);
    state.timer.intervalId = null;
    state.timer.running = false;
    updateTimerUI();
    return;
  }

  if (state.timer.completed || state.timer.remainingSeconds <= 0) {
    state.timer.remainingSeconds = state.timer.targetMinutes * 60;
    state.timer.elapsedSeconds = 0;
    state.timer.completed = false;
  }

  state.timer.running = true;
  state.timer.intervalId = setInterval(() => {
    state.timer.remainingSeconds -= 1;
    state.timer.elapsedSeconds += 1;
    if (state.timer.remainingSeconds <= 0) {
      state.timer.remainingSeconds = 0;
      state.timer.running = false;
      state.timer.completed = true;
      clearInterval(state.timer.intervalId);
      state.timer.intervalId = null;
      playSubtleChime();
      showToast('专注阅读完成！点击「打卡今日」记录本次阅读。');
    }
    updateTimerUI();
  }, 1000);
  updateTimerUI();
}

function resetTimer() {
  clearInterval(state.timer.intervalId);
  state.timer.intervalId = null;
  state.timer.running = false;
  state.timer.completed = false;
  state.timer.elapsedSeconds = 0;
  state.timer.remainingSeconds = state.timer.targetMinutes * 60;
  updateTimerUI();
}

function handleTimerCheckIn() {
  const loggedMinutes = state.timer.completed
    ? state.timer.targetMinutes
    : Math.max(1, Math.round(state.timer.elapsedSeconds / 60));

  const today = getTodayISO();
  let targetDate = today;
  let note = '';

  if (today < state.plan.startDate || today > state.plan.endDate) {
    // Pick first unchecked date in active unit, or plan startDate
    const activeUnit =
      state.activeView.type === 'unit' ? findUnitById(state.activeView.id)?.unit : null;
    const candidateDates = activeUnit
      ? generateDateRange(activeUnit.startDate, activeUnit.endDate)
      : state.allDates;
    targetDate =
      candidateDates.find((d) => !state.userData.dailyLogs[d]) || candidateDates[0] || state.plan.startDate;
    note = `（今日不在计划范围内，已记入 ${targetDate}）`;
  }

  const prev = Number(state.userData.dailyLogs[targetDate] || 0);
  state.userData.dailyLogs[targetDate] = prev + loggedMinutes;
  state.selectedDate = targetDate;
  saveUserData();
  resetTimer();
  renderAllDynamic();
  showToast(`已打卡 ${targetDate}：+${loggedMinutes} 分钟${note}`);
}

/* ==========================================================================
   Export Engine: Markdown (Obsidian-ready) & Printable Monochrome Summary
   ========================================================================== */

function getStatusLabel(unitData) {
  switch (unitData.status) {
    case 'completed':
      return '已完成';
    case 'in_progress':
      return '进行中';
    case 'custom':
      return unitData.customStatus || '自定义';
    default:
      return '未开始';
  }
}

function renderUnitMarkdown(unit) {
  const unitDates = generateDateRange(unit.startDate, unit.endDate);
  const uStats = computeStatsForDates(unitDates);
  const uData = getUnitData(unit.id);

  const lines = [];
  lines.push(`### ${unit.code} · ${unit.title}`);
  lines.push('');
  lines.push(`- **计划日期**：${unit.startDate} – ${unit.endDate}（已打卡 ${uStats.daysCompleted}/${uStats.totalDays} 天，累计 ${uStats.totalHours.toFixed(1)}h）`);
  lines.push(`- **状态**：${getStatusLabel(uData)}${uData.completedDate ? `（完成于 ${uData.completedDate}）` : ''}`);
  if (unit.difficulty || unit.dimension) {
    lines.push(`- **属性**：${[unit.dimension, unit.difficulty ? `难度 ${unit.difficulty}` : ''].filter(Boolean).join(' · ')}`);
  }
  if (uData.moods?.length) {
    lines.push(`- **阅读状态**：${uData.moods.map((m) => `\`${m}\``).join(' ')}`);
  }

  if (unit.books?.length) {
    const bookLinks = unit.books
      .map((b) => `[[${b.wikiLink || b.title}]]${b.author ? `（${b.author}）` : ''}`)
      .join('、');
    lines.push(`- **书目**：${bookLinks}`);
  }

  if (unit.guidingQuestions?.length) {
    lines.push('');
    lines.push('#### 引导问题与思考');
    unit.guidingQuestions.forEach((q, idx) => {
      const ans = (uData.questionAnswers?.[String(idx)] || '').trim();
      lines.push(`${idx + 1}. **${q}**`);
      if (ans) {
        lines.push(`   > ${ans.replace(/\n/g, '\n   > ')}`);
      }
    });
  }

  if (uData.reflection1?.trim()) {
    lines.push('');
    lines.push('#### 金句 / 核心概念 / 灵感火花');
    lines.push(uData.reflection1.trim());
  }

  if (uData.reflection2?.trim()) {
    lines.push('');
    lines.push('#### 现实观察 / 启发与行动');
    lines.push(uData.reflection2.trim());
  }

  if (uData.reward?.trim()) {
    lines.push('');
    lines.push(`- **通关小奖励**：${uData.reward.trim()}`);
  }

  lines.push('');
  return lines.join('\n');
}

function buildMarkdown(scope, context = {}) {
  const plan = state.plan;
  let dates = state.allDates;
  let stageLabel = 'All Stages';
  let dateRange = `${plan.startDate} to ${plan.endDate}`;
  let tags = ['reading-log'];
  let heading = plan.title;

  if (scope === 'stage' && context.stage) {
    dates = generateDateRange(context.stage.startDate, context.stage.endDate);
    stageLabel = `${context.stage.code} · ${context.stage.title}`;
    dateRange = `${context.stage.startDate} to ${context.stage.endDate}`;
    tags.push(context.stage.id);
    heading = `${plan.title} — ${stageLabel}`;
  } else if (scope === 'unit' && context.unit && context.stage) {
    dates = generateDateRange(context.unit.startDate, context.unit.endDate);
    stageLabel = `${context.stage.code} · ${context.stage.title}`;
    dateRange = `${context.unit.startDate} to ${context.unit.endDate}`;
    tags.push(context.stage.id, context.unit.id);
    heading = `${context.unit.code} · ${context.unit.title}`;
  }

  const stats = computeStatsForDates(dates);

  const lines = [
    '---',
    `plan: "${plan.title.replace(/"/g, '\\"')}"`,
    `scope: "${scope}"`,
    `stage: "${stageLabel.replace(/"/g, '\\"')}"`,
    `date_range: "${dateRange}"`,
    `days_completed: ${stats.daysCompleted}`,
    `total_days: ${stats.totalDays}`,
    `total_hours: ${Number(stats.totalHours.toFixed(2))}`,
    `exported_at: "${new Date().toISOString()}"`,
    'tags:',
    ...tags.map((t) => `  - ${t}`),
    '---',
    '',
    `# ${heading}`,
    '',
    `> 打卡进度：**${stats.daysCompleted} / ${stats.totalDays} 天**（${stats.percent.toFixed(1)}%） · 累计阅读：**${stats.totalHours.toFixed(1)} 小时**`,
    ''
  ];

  if (scope === 'unit' && context.unit) {
    lines.push(renderUnitMarkdown(context.unit));
  } else if (scope === 'stage' && context.stage) {
    const sData = getStageData(context.stage.id);
    lines.push(`## ${context.stage.code} · ${context.stage.title}`);
    if (context.stage.theme) lines.push(`> ${context.stage.theme}`);
    lines.push('');
    if (sData.milestoneDate) lines.push(`- **阶段达成日期**：${sData.milestoneDate}`);
    if (sData.takeaway?.trim()) lines.push(`- **本阶段一句话总结**：${sData.takeaway.trim()}`);
    lines.push('');
    for (const u of context.stage.units) {
      lines.push(renderUnitMarkdown(u));
    }
  } else {
    // Full plan
    for (const stage of plan.stages) {
      const sDates = generateDateRange(stage.startDate, stage.endDate);
      const sStats = computeStatsForDates(sDates);
      const sData = getStageData(stage.id);
      lines.push(`## ${stage.code} · ${stage.title}（${sStats.daysCompleted}/${sStats.totalDays}天 · ${sStats.totalHours.toFixed(1)}h）`);
      if (stage.theme) lines.push(`> ${stage.theme}`);
      lines.push('');
      if (sData.milestoneDate) lines.push(`- **阶段达成日期**：${sData.milestoneDate}`);
      if (sData.takeaway?.trim()) lines.push(`- **本阶段一句话总结**：${sData.takeaway.trim()}`);
      lines.push('');
      for (const u of stage.units) {
        lines.push(renderUnitMarkdown(u));
      }
    }

    // Final Synthesis
    const synth = state.userData.synthesis;
    lines.push('## 总复盘 · Final Synthesis');
    lines.push('');
    if (synth.startPerspective?.trim()) {
      lines.push('### 起点视角');
      lines.push(synth.startPerspective.trim());
      lines.push('');
    }
    if (synth.finishPerspective?.trim()) {
      lines.push('### 通关后视角');
      lines.push(synth.finishPerspective.trim());
      lines.push('');
    }
    const filledTopBooks = synth.topBooks.filter((b) => b.title.trim() || b.reason.trim());
    if (filledTopBooks.length) {
      lines.push('### Top 3 最具影响力的书');
      filledTopBooks.forEach((b, i) => {
        const title = b.title.trim() ? `[[${b.title.trim()}]]` : '（未填书名）';
        lines.push(`${i + 1}. ${title}${b.reason.trim() ? ` — ${b.reason.trim()}` : ''}`);
      });
      lines.push('');
    }
    if (synth.closingNote?.trim()) {
      lines.push('### 写给未来自己的结语');
      lines.push(synth.closingNote.trim());
      lines.push('');
    }
  }

  return lines.join('\n');
}

function triggerFileDownload(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function downloadMarkdown(scope, context = {}) {
  const md = buildMarkdown(scope, context);
  const today = getTodayISO();
  let filename = `reading-log-full-${today}.md`;
  if (scope === 'stage' && context.stage) {
    filename = `reading-log-${context.stage.id}-${today}.md`;
  } else if (scope === 'unit' && context.unit) {
    filename = `reading-log-${context.unit.id}-${today}.md`;
  }
  triggerFileDownload(filename, md, 'text/markdown;charset=utf-8');
  showToast(`已导出 ${filename}`);
}

function renderUnitPrintHTML(unit) {
  const uDates = generateDateRange(unit.startDate, unit.endDate);
  const uStats = computeStatsForDates(uDates);
  const uData = getUnitData(unit.id);

  const booksText = (unit.books || [])
    .map((b) => `《${b.title}》${b.author ? `（${b.author}）` : ''}`)
    .join(' · ');

  const qaHTML = (unit.guidingQuestions || [])
    .map((q, idx) => {
      const ans = (uData.questionAnswers?.[String(idx)] || '').trim();
      return `
        <li>
          <div>${escapeHTML(q)}</div>
          ${ans ? `<div class="print-answer">${escapeHTML(ans)}</div>` : ''}
        </li>
      `;
    })
    .join('');

  return `
    <div class="print-unit">
      <div class="print-unit-head">
        <div class="print-unit-title">${escapeHTML(unit.code)} · ${escapeHTML(unit.title)}</div>
        <div class="print-meta mono-text">
          ${escapeHTML(unit.startDate)}–${escapeHTML(unit.endDate)} · ${uStats.daysCompleted}/${uStats.totalDays}d (${uStats.totalHours.toFixed(1)}h) · ${escapeHTML(getStatusLabel(uData))}
        </div>
      </div>

      ${booksText ? `<div class="print-meta"><strong>书目：</strong>${escapeHTML(booksText)}</div>` : ''}
      ${uData.moods?.length ? `<div class="print-meta"><strong>状态标签：</strong>${escapeHTML(uData.moods.join(' / '))}</div>` : ''}
      ${uData.completedDate ? `<div class="print-meta"><strong>完成日期：</strong>${escapeHTML(uData.completedDate)}</div>` : ''}

      ${
        qaHTML
          ? `<div class="print-block">
              <div class="print-block-label">引导问题</div>
              <ol class="print-qa-list">${qaHTML}</ol>
            </div>`
          : ''
      }

      ${
        uData.reflection1?.trim()
          ? `<div class="print-block">
              <div class="print-block-label">金句 / 核心概念 / 灵感火花</div>
              <div class="print-text">${escapeHTML(uData.reflection1.trim())}</div>
            </div>`
          : ''
      }

      ${
        uData.reflection2?.trim()
          ? `<div class="print-block">
              <div class="print-block-label">现实观察 / 启发与行动</div>
              <div class="print-text">${escapeHTML(uData.reflection2.trim())}</div>
            </div>`
          : ''
      }

      ${
        uData.reward?.trim()
          ? `<div class="print-block">
              <div class="print-block-label">通关小奖励</div>
              <div class="print-text">${escapeHTML(uData.reward.trim())}</div>
            </div>`
          : ''
      }
    </div>
  `;
}

function printSummary(scope, context = {}) {
  const root = document.getElementById('print-root');
  const plan = state.plan;

  let dates = state.allDates;
  let subtitle = `${plan.startDate} – ${plan.endDate} · 完整阅读归档`;
  let bodyHTML = '';

  if (scope === 'unit' && context.unit && context.stage) {
    dates = generateDateRange(context.unit.startDate, context.unit.endDate);
    subtitle = `${context.stage.code} ${context.stage.title} · ${context.unit.code} 单元归档`;
    bodyHTML = renderUnitPrintHTML(context.unit);
  } else if (scope === 'stage' && context.stage) {
    dates = generateDateRange(context.stage.startDate, context.stage.endDate);
    subtitle = `${context.stage.code} · ${context.stage.title}（${context.stage.startDate} – ${context.stage.endDate}）`;
    const sData = getStageData(context.stage.id);
    bodyHTML = `
      <div class="print-stage">
        ${sData.takeaway?.trim() ? `<div class="print-block"><div class="print-block-label">阶段一句话总结</div><div class="print-text">${escapeHTML(sData.takeaway.trim())}</div></div>` : ''}
        ${sData.milestoneDate ? `<div class="print-meta" style="margin-top:4pt"><strong>阶段达成日期：</strong>${escapeHTML(sData.milestoneDate)}</div>` : ''}
        <div style="margin-top:8pt">${context.stage.units.map(renderUnitPrintHTML).join('')}</div>
      </div>
    `;
  } else {
    // Full plan
    bodyHTML = plan.stages
      .map((stage) => {
        const sDates = generateDateRange(stage.startDate, stage.endDate);
        const sStats = computeStatsForDates(sDates);
        const sData = getStageData(stage.id);
        return `
          <div class="print-stage">
            <div class="print-stage-head">
              <div class="print-stage-title">${escapeHTML(stage.code)} · ${escapeHTML(stage.title)}</div>
              <div class="print-meta">
                ${escapeHTML(stage.startDate)} – ${escapeHTML(stage.endDate)} · ${sStats.daysCompleted}/${sStats.totalDays} 天 (${sStats.totalHours.toFixed(1)}h)
                ${sData.milestoneDate ? ` · 达成：${escapeHTML(sData.milestoneDate)}` : ''}
              </div>
              ${sData.takeaway?.trim() ? `<div class="print-text" style="margin-top:3pt">总结：${escapeHTML(sData.takeaway.trim())}</div>` : ''}
            </div>
            ${stage.units.map(renderUnitPrintHTML).join('')}
          </div>
        `;
      })
      .join('');

    const synth = state.userData.synthesis;
    const filledTop = synth.topBooks.filter((b) => b.title.trim() || b.reason.trim());
    bodyHTML += `
      <div class="print-stage">
        <div class="print-stage-head">
          <div class="print-stage-title">总复盘 · Final Synthesis</div>
        </div>
        ${synth.startPerspective?.trim() ? `<div class="print-block"><div class="print-block-label">起点视角</div><div class="print-text">${escapeHTML(synth.startPerspective.trim())}</div></div>` : ''}
        ${synth.finishPerspective?.trim() ? `<div class="print-block"><div class="print-block-label">通关后视角</div><div class="print-text">${escapeHTML(synth.finishPerspective.trim())}</div></div>` : ''}
        ${
          filledTop.length
            ? `<div class="print-block">
                <div class="print-block-label">Top 3 最具影响力的书</div>
                <table class="print-table">
                  <thead><tr><th>#</th><th>书名</th><th>入选理由</th></tr></thead>
                  <tbody>
                    ${filledTop.map((b, i) => `<tr><td>${i + 1}</td><td>${escapeHTML(b.title || '—')}</td><td>${escapeHTML(b.reason || '—')}</td></tr>`).join('')}
                  </tbody>
                </table>
              </div>`
            : ''
        }
        ${synth.closingNote?.trim() ? `<div class="print-block"><div class="print-block-label">写给未来自己的结语</div><div class="print-text">${escapeHTML(synth.closingNote.trim())}</div></div>` : ''}
      </div>
    `;
  }

  const stats = computeStatsForDates(dates);
  root.innerHTML = `
    <div class="print-header">
      <div class="print-title">${escapeHTML(plan.title)}</div>
      <div class="print-subtitle">${escapeHTML(subtitle)}</div>
      <div class="print-kpi-row">
        <span>打卡：${stats.daysCompleted} / ${stats.totalDays} 天 (${stats.percent.toFixed(1)}%)</span>
        <span>累计：${stats.totalHours.toFixed(1)} 小时</span>
        <span>打印日期：${getTodayISO()}</span>
      </div>
    </div>
    ${bodyHTML}
  `;

  window.print();
}

/* ==========================================================================
   JSON Backup / Plan Import / GitHub Gist Sync
   ========================================================================== */

function downloadCurrentPlanJSON() {
  const filename = `${state.plan.id || 'plan'}.json`;
  triggerFileDownload(filename, JSON.stringify(state.plan, null, 2), 'application/json;charset=utf-8');
  showToast(`已下载 ${filename}`);
}

function downloadFullBackupJSON() {
  const payload = {
    exportVersion: '1.0',
    exportedAt: new Date().toISOString(),
    planId: state.plan.id,
    isCustomPlan: state.isCustomPlan,
    customPlan: state.isCustomPlan ? state.plan : null,
    userData: state.userData
  };
  const filename = `reading-tracker-backup-${getTodayISO()}.json`;
  triggerFileDownload(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  showToast(`已导出完整备份 ${filename}`);
}

function setInlineStatus(id, message, type = '') {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = message;
  el.className = `inline-status ${type}`;
}

function loadGistConfig() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.GIST_CONFIG) || '{}');
  } catch {
    return {};
  }
}

function saveGistConfig(cfg) {
  localStorage.setItem(STORAGE_KEYS.GIST_CONFIG, JSON.stringify(cfg));
}

async function gistPush() {
  const token = document.getElementById('gist-token-input').value.trim();
  let gistId = document.getElementById('gist-id-input').value.trim();
  if (!token) {
    setInlineStatus('gist-status', '请先填写 GitHub Personal Access Token（需具备 gist 权限）。', 'err');
    return;
  }

  saveGistConfig({ token, gistId });
  setInlineStatus('gist-status', '正在推送至 GitHub Gist…');

  const payload = {
    syncVersion: '1.0',
    syncedAt: new Date().toISOString(),
    planId: state.plan.id,
    isCustomPlan: state.isCustomPlan,
    customPlan: state.isCustomPlan ? state.plan : null,
    userData: state.userData
  };

  try {
    const endpoint = gistId
      ? `https://api.github.com/gists/${encodeURIComponent(gistId)}`
      : 'https://api.github.com/gists';
    const method = gistId ? 'PATCH' : 'POST';

    const res = await fetch(endpoint, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        description: `Reading Tracker Sync (${state.plan.title})`,
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(payload, null, 2)
          }
        }
      })
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 140)}`);
    }

    const data = await res.json();
    gistId = data.id;
    document.getElementById('gist-id-input').value = gistId;
    saveGistConfig({ token, gistId, lastSync: new Date().toISOString() });
    setInlineStatus('gist-status', `推送成功！Gist ID: ${gistId}`, 'ok');
    showToast('已同步推送至 GitHub Gist');
  } catch (err) {
    setInlineStatus('gist-status', `推送失败：${err.message}`, 'err');
  }
}

async function gistPull() {
  const token = document.getElementById('gist-token-input').value.trim();
  const gistId = document.getElementById('gist-id-input').value.trim();
  if (!token || !gistId) {
    setInlineStatus('gist-status', '拉取需要同时填写 Token 和 Gist ID。', 'err');
    return;
  }

  saveGistConfig({ token, gistId });
  setInlineStatus('gist-status', '正在从 GitHub Gist 拉取…');

  try {
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json'
      }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const file = data.files?.[GIST_FILENAME];
    if (!file || !file.content) {
      throw new Error(`Gist 中未找到 ${GIST_FILENAME}`);
    }
    const parsed = JSON.parse(file.content);
    applyImportedBackup(parsed);
    saveGistConfig({ token, gistId, lastSync: new Date().toISOString() });
    setInlineStatus('gist-status', `拉取成功！（云端更新时间：${parsed.syncedAt || '未知'}）`, 'ok');
    showToast('已从 GitHub Gist 恢复数据');
  } catch (err) {
    setInlineStatus('gist-status', `拉取失败：${err.message}`, 'err');
  }
}

function applyImportedBackup(parsed) {
  if (!parsed || typeof parsed !== 'object' || !parsed.userData) {
    throw new Error('备份文件格式无效（缺少 userData）。');
  }
  if (parsed.customPlan) {
    const err = validatePlan(parsed.customPlan);
    if (err) throw new Error(`备份中的自定义计划无效：${err}`);
    localStorage.setItem(STORAGE_KEYS.CUSTOM_PLAN, JSON.stringify(parsed.customPlan));
    state.isCustomPlan = true;
    indexPlan(parsed.customPlan);
  }
  const targetPlanId = state.plan.id;
  localStorage.setItem(
    STORAGE_KEYS.USER_DATA_PREFIX + targetPlanId,
    JSON.stringify({ ...parsed.userData, planId: targetPlanId })
  );
  state.userData = loadUserData(targetPlanId);
  renderHeaderMeta();
  renderAllDynamic();
}

/* ==========================================================================
   Theme & Toast
   ========================================================================== */

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const icon = document.getElementById('theme-icon');
  if (icon) icon.textContent = theme === 'dark' ? '☀' : '◐';
}

function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.THEME);
  if (saved === 'dark' || saved === 'light') {
    applyTheme(saved);
    return;
  }
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyTheme(prefersDark ? 'dark' : 'light');
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  localStorage.setItem(STORAGE_KEYS.THEME, next);
  applyTheme(next);
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

/* ==========================================================================
   Global Event Bindings & Bootstrap
   ========================================================================== */

function bindGlobalEvents() {
  // Theme toggle
  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);

  // Template badge opens settings modal
  document.getElementById('template-badge').addEventListener('click', openSettingsModal);

  // Focus Timer
  const timerMinInput = document.getElementById('timer-minutes-input');
  timerMinInput.addEventListener('change', () => {
    const val = Math.max(1, Math.min(240, Number(timerMinInput.value) || 30));
    timerMinInput.value = String(val);
    state.timer.targetMinutes = val;
    if (!state.timer.running) {
      state.timer.remainingSeconds = val * 60;
      state.timer.elapsedSeconds = 0;
      state.timer.completed = false;
      updateTimerUI();
    }
  });
  document.getElementById('timer-toggle-btn').addEventListener('click', toggleTimer);
  document.getElementById('timer-reset-btn').addEventListener('click', resetTimer);
  document.getElementById('timer-checkin-btn').addEventListener('click', handleTimerCheckIn);

  // Export dropdown menu
  const exportBtn = document.getElementById('export-menu-btn');
  const exportMenu = document.getElementById('export-menu');
  exportBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = exportMenu.classList.toggle('hidden');
    exportBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
  });
  document.addEventListener('click', (e) => {
    if (!exportMenu.contains(e.target) && e.target !== exportBtn) {
      exportMenu.classList.add('hidden');
      exportBtn.setAttribute('aria-expanded', 'false');
    }
  });

  document.getElementById('export-full-md-btn').addEventListener('click', () => {
    exportMenu.classList.add('hidden');
    downloadMarkdown('full');
  });
  document.getElementById('export-full-print-btn').addEventListener('click', () => {
    exportMenu.classList.add('hidden');
    printSummary('full');
  });
  document.getElementById('export-backup-json-btn').addEventListener('click', () => {
    exportMenu.classList.add('hidden');
    downloadFullBackupJSON();
  });
  document.getElementById('export-plan-template-btn').addEventListener('click', () => {
    exportMenu.classList.add('hidden');
    downloadCurrentPlanJSON();
  });

  // Inline Date Editor Bar
  document.querySelectorAll('.quick-min-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.selectedDate) return;
      state.userData.dailyLogs[state.selectedDate] = Number(btn.dataset.min);
      saveUserData();
      renderAllDynamic();
    });
  });

  document.getElementById('editor-minutes-input').addEventListener('change', (e) => {
    if (!state.selectedDate) return;
    const m = Math.max(0, Math.min(600, Number(e.target.value) || 0));
    if (m <= 0) {
      delete state.userData.dailyLogs[state.selectedDate];
    } else {
      state.userData.dailyLogs[state.selectedDate] = m;
    }
    saveUserData();
    renderAllDynamic();
  });

  document.getElementById('editor-uncheck-btn').addEventListener('click', () => {
    if (!state.selectedDate) return;
    delete state.userData.dailyLogs[state.selectedDate];
    saveUserData();
    renderAllDynamic();
  });

  document.getElementById('editor-close-btn').addEventListener('click', () => {
    state.selectedDate = null;
    renderMatrix();
  });

  // Mobile nav select
  document.getElementById('mobile-unit-select').addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'synthesis') {
      setActiveView({ type: 'synthesis', id: null });
    } else if (val.startsWith('unit:')) {
      setActiveView({ type: 'unit', id: val.slice(5) });
    }
  });

  // Settings Modal
  const modal = document.getElementById('settings-modal');
  document.getElementById('settings-btn').addEventListener('click', openSettingsModal);
  document.getElementById('settings-close-btn').addEventListener('click', closeSettingsModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeSettingsModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeSettingsModal();
    }
  });

  // Plan import / export / reset
  document.getElementById('modal-download-plan-btn').addEventListener('click', downloadCurrentPlanJSON);
  document.getElementById('import-plan-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const err = validatePlan(parsed);
      if (err) throw new Error(err);
      parsed.isReferenceTemplate = false;
      localStorage.setItem(STORAGE_KEYS.CUSTOM_PLAN, JSON.stringify(parsed));
      state.isCustomPlan = true;
      indexPlan(parsed);
      state.userData = loadUserData(state.plan.id);
      state.selectedDate = null;
      const firstUnit = getAllUnits()[0]?.unit;
      state.activeView = firstUnit ? { type: 'unit', id: firstUnit.id } : { type: 'synthesis', id: null };
      renderHeaderMeta();
      renderAllDynamic();
      setInlineStatus('plan-import-status', `已载入自定义计划：${state.plan.title}`, 'ok');
      showToast('自定义 plan.json 已导入');
    } catch (err) {
      setInlineStatus('plan-import-status', `导入失败：${err.message}`, 'err');
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('reset-plan-btn').addEventListener('click', async () => {
    try {
      localStorage.removeItem(STORAGE_KEYS.CUSTOM_PLAN);
      const defPlan = await fetchDefaultPlan();
      state.isCustomPlan = false;
      indexPlan(defPlan);
      state.userData = loadUserData(state.plan.id);
      state.selectedDate = null;
      const firstUnit = getAllUnits()[0]?.unit;
      state.activeView = firstUnit ? { type: 'unit', id: firstUnit.id } : { type: 'synthesis', id: null };
      renderHeaderMeta();
      renderAllDynamic();
      setInlineStatus('plan-import-status', '已恢复默认参考模板计划。', 'ok');
      showToast('已恢复默认参考模板');
    } catch (err) {
      setInlineStatus('plan-import-status', `恢复失败：${err.message}`, 'err');
    }
  });

  // Progress backup / restore / clear
  document.getElementById('modal-export-json-btn').addEventListener('click', downloadFullBackupJSON);
  document.getElementById('import-backup-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      applyImportedBackup(parsed);
      setInlineStatus('backup-status', '备份恢复成功！', 'ok');
      showToast('已恢复个人阅读记录');
    } catch (err) {
      setInlineStatus('backup-status', `恢复失败：${err.message}`, 'err');
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('clear-progress-btn').addEventListener('click', () => {
    if (!window.confirm('确定清空当前计划在本地的所有打卡与复盘记录吗？此操作无法撤销。')) return;
    state.userData = createEmptyUserData(state.plan.id);
    state.selectedDate = null;
    saveUserData();
    renderAllDynamic();
    setInlineStatus('backup-status', '已清空当前计划的本地记录。', 'ok');
    showToast('本地进度已清空');
  });

  // Gist Sync controls
  document.getElementById('gist-save-config-btn').addEventListener('click', () => {
    const token = document.getElementById('gist-token-input').value.trim();
    const gistId = document.getElementById('gist-id-input').value.trim();
    saveGistConfig({ token, gistId });
    setInlineStatus('gist-status', '凭证已保存至本机 localStorage。', 'ok');
  });
  document.getElementById('gist-push-btn').addEventListener('click', gistPush);
  document.getElementById('gist-pull-btn').addEventListener('click', gistPull);
  document.getElementById('gist-clear-config-btn').addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEYS.GIST_CONFIG);
    document.getElementById('gist-token-input').value = '';
    document.getElementById('gist-id-input').value = '';
    setInlineStatus('gist-status', '已清除本机保存的 Gist 凭证。', 'ok');
  });
}

function openSettingsModal() {
  const cfg = loadGistConfig();
  document.getElementById('gist-token-input').value = cfg.token || '';
  document.getElementById('gist-id-input').value = cfg.gistId || '';
  if (cfg.lastSync) {
    setInlineStatus('gist-status', `上次同步：${new Date(cfg.lastSync).toLocaleString()}`);
  } else {
    setInlineStatus('gist-status', '');
  }
  setInlineStatus('plan-import-status', '');
  setInlineStatus('backup-status', '');
  document.getElementById('settings-modal').classList.remove('hidden');
}

function closeSettingsModal() {
  document.getElementById('settings-modal').classList.add('hidden');
}

async function init() {
  initTheme();
  bindGlobalEvents();

  try {
    const savedCustom = localStorage.getItem(STORAGE_KEYS.CUSTOM_PLAN);
    if (savedCustom) {
      const parsed = JSON.parse(savedCustom);
      const err = validatePlan(parsed);
      if (!err) {
        state.isCustomPlan = true;
        indexPlan(parsed);
      }
    }

    if (!state.plan) {
      const defPlan = await fetchDefaultPlan();
      state.isCustomPlan = false;
      indexPlan(defPlan);
    }

    state.userData = loadUserData(state.plan.id);

    // Sync timer default with plan daily target
    const targetMin = state.plan.dailyTargetMinutes || 30;
    state.timer.targetMinutes = targetMin;
    state.timer.remainingSeconds = targetMin * 60;
    document.getElementById('timer-minutes-input').value = String(targetMin);
    updateTimerUI();

    // Choose initial active view: saved view > today's unit > first unit
    let initialView = null;
    try {
      const savedView = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACTIVE_VIEW) || 'null');
      if (savedView?.type === 'synthesis') {
        initialView = savedView;
      } else if (savedView?.type === 'unit' && findUnitById(savedView.id)) {
        initialView = savedView;
      }
    } catch {
      // ignore
    }

    if (!initialView) {
      const todayMapped = state.dateToUnitMap.get(getTodayISO());
      if (todayMapped) {
        initialView = { type: 'unit', id: todayMapped.unit.id };
      } else {
        const first = getAllUnits()[0];
        initialView = first ? { type: 'unit', id: first.unit.id } : { type: 'synthesis', id: null };
      }
    }

    state.activeView = initialView;
    renderHeaderMeta();
    renderAllDynamic();
  } catch (err) {
    document.getElementById('workspace-main').innerHTML = `
      <div class="panel-card">
        <h2 style="margin-bottom:8px">加载计划失败</h2>
        <p style="color:var(--text-secondary)">${escapeHTML(err.message)}</p>
        <p style="color:var(--text-muted);font-size:0.85rem;margin-top:8px">
          请通过本地静态服务器（例如 <code>python3 -m http.server 8080</code>）或 GitHub Pages 打开，避免浏览器阻止 <code>file://</code> 读取 <code>data/plan.json</code>。
        </p>
      </div>
    `;
    console.error(err);
  }
}

init();
