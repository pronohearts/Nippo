/**
 * Nippo Web - Frontend Logic
 */

// --- State Management ---
let nippoData = [];
let dailyMetaData = {};
let chartInstance = null;
let pendingDeletedTaskIds = new Set();

// --- Constants ---
const STORAGE_KEYS = {
    tasks: 'nippo_db',
    dailyMeta: 'nippo_daily_meta'
};
const WORKER_COOKIE_KEY = 'nippo_worker';
const SUPPORTED_TABS = new Set(['register-tab', 'view-tab', 'analysis-tab']);

// --- DOM Elements ---
const tabs = document.querySelectorAll('.nav-item');
const tabContents = document.querySelectorAll('.tab-content');
const updateListContainer = document.getElementById('update-list-container');
const nippoList = document.getElementById('nippo-list');
const toastContainer = document.getElementById('toast-container');
const pageTitle = document.getElementById('page-title');
const todayTaskEditorList = document.getElementById('today-task-editor-list');
const tomorrowTaskEditorList = document.getElementById('tomorrow-task-editor-list');
const loadingModal = document.getElementById('loading-modal');
const viewNippoBlocks = document.getElementById('view-nippo-blocks');

// Statistics elements
const statTotalEst = document.getElementById('stat-total-est');
const statTotalAct = document.getElementById('stat-total-act');
const statDiffAct = document.getElementById('stat-diff-act');

// --- Initialization ---
document.addEventListener('DOMContentLoaded', async () => {
    showLoadingModal();

    const today = getTodayLocalISODate();
    const savedWorker = getWorkerCookie();
    const regDateInput = document.getElementById('reg-date');
    const regWorkerInput = document.getElementById('reg-worker');
    const viewDateFilter = document.getElementById('view-date-filter');

    if (regDateInput) regDateInput.value = today;
    if (viewDateFilter) viewDateFilter.value = today;

    try {
        loadDailyMetaFromLocalStorage();
        await loadData();
        if (regWorkerInput && savedWorker) {
            regWorkerInput.value = savedWorker;
        }

        renderRegisterPanel();
        renderNippoList();
        renderUpdateList();
        updateAnalysis();

        setupEventListeners();
        applyInitialTabFromUrl();
    } catch (error) {
        console.error('Initialization failed:', error);
        showToast('初期化に失敗しました');
    } finally {
        hideLoadingModal();
    }
});

function showLoadingModal() {
    if (loadingModal) {
        loadingModal.classList.add('is-visible');
        loadingModal.setAttribute('aria-hidden', 'false');
    }
    document.body.classList.add('is-loading');
}

function hideLoadingModal() {
    if (loadingModal) {
        loadingModal.classList.remove('is-visible');
        loadingModal.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('is-loading');
}

function getTodayLocalISODate() {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().split('T')[0];
}

function generateRandomId() {
    return Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
}

function getRegisterContext() {
    const date = document.getElementById('reg-date')?.value || '';
    const worker = (document.getElementById('reg-worker')?.value || '').trim();
    return { date, worker };
}

const jpHolidayCache = {};

function parseISODateLocal(dateText) {
    if (!dateText) return null;
    const d = new Date(`${dateText}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
}

function formatDateToISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function toJpDateLabel(dateText) {
    return dateText ? dateText.replace(/-/g, '/') : '';
}

function getNextBusinessDateString(baseDateText) {
    const base = parseISODateLocal(baseDateText);
    if (!base) return '';

    const next = new Date(base);
    next.setDate(next.getDate() + 1);

    while (isWeekend(next) || isJapaneseHoliday(next)) {
        next.setDate(next.getDate() + 1);
    }

    return formatDateToISO(next);
}

function isWeekend(dateObj) {
    const day = dateObj.getDay();
    return day === 0 || day === 6;
}

function isJapaneseHoliday(dateObj) {
    const holidays = getJapaneseHolidaySet(dateObj.getFullYear());
    return holidays.has(formatDateToISO(dateObj));
}

function getJapaneseHolidaySet(year) {
    if (jpHolidayCache[year]) {
        return jpHolidayCache[year];
    }

    const holidaySet = new Set();
    const add = (month, day) => {
        holidaySet.add(formatDateToISO(new Date(year, month - 1, day)));
    };

    // Fixed holidays
    add(1, 1);   // New Year's Day
    add(2, 11);  // National Foundation Day
    if (year >= 2020) add(2, 23); // Emperor's Birthday (Reiwa)
    add(4, 29);  // Showa Day
    add(5, 3);   // Constitution Memorial Day
    add(5, 4);   // Greenery Day
    add(5, 5);   // Children's Day
    if (year === 2020) add(8, 10); // Mountain Day (special)
    else if (year === 2021) add(8, 8); // Mountain Day (special)
    else if (year >= 2016) add(8, 11); // Mountain Day
    add(11, 3);  // Culture Day
    add(11, 23); // Labor Thanksgiving Day
    if (year >= 1989 && year <= 2018) add(12, 23); // Emperor's Birthday (Heisei)

    // Happy Monday holidays
    add(1, year >= 2000 ? nthWeekdayOfMonth(year, 1, 1, 2) : 15); // Coming of Age Day

    if (year === 2020) add(7, 23);
    else if (year === 2021) add(7, 22);
    else if (year >= 2003) add(7, nthWeekdayOfMonth(year, 7, 1, 3));
    else if (year >= 1996) add(7, 20);

    add(9, year >= 2003 ? nthWeekdayOfMonth(year, 9, 1, 3) : 15); // Respect for the Aged Day

    if (year === 2020) add(7, 24);
    else if (year === 2021) add(7, 23);
    else add(10, year >= 2000 ? nthWeekdayOfMonth(year, 10, 1, 2) : 10); // Sports Day

    // Equinoxes
    add(3, getVernalEquinoxDay(year));
    add(9, getAutumnEquinoxDay(year));

    // Substitute holiday (holiday on Sunday -> next non-holiday)
    const holidayDates = Array.from(holidaySet).sort();
    holidayDates.forEach(iso => {
        const d = parseISODateLocal(iso);
        if (!d || d.getDay() !== 0) return;
        const substitute = new Date(d);
        do {
            substitute.setDate(substitute.getDate() + 1);
        } while (holidaySet.has(formatDateToISO(substitute)));
        holidaySet.add(formatDateToISO(substitute));
    });

    // Citizen's holiday: weekday between two holidays
    const cursor = new Date(year, 0, 2);
    while (cursor.getFullYear() === year) {
        const current = formatDateToISO(cursor);
        const prev = new Date(cursor);
        prev.setDate(prev.getDate() - 1);
        const next = new Date(cursor);
        next.setDate(next.getDate() + 1);
        if (!holidaySet.has(current)
            && !isWeekend(cursor)
            && holidaySet.has(formatDateToISO(prev))
            && holidaySet.has(formatDateToISO(next))) {
            holidaySet.add(current);
        }
        cursor.setDate(cursor.getDate() + 1);
    }

    jpHolidayCache[year] = holidaySet;
    return holidaySet;
}

function nthWeekdayOfMonth(year, month, weekday, nth) {
    const firstDay = new Date(year, month - 1, 1).getDay();
    const offset = (weekday - firstDay + 7) % 7;
    return 1 + offset + (nth - 1) * 7;
}

function getVernalEquinoxDay(year) {
    return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

function getAutumnEquinoxDay(year) {
    return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

function getDailyMetaKey(date, worker) {
    return `${date}__${worker}`;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

async function loadData() {
    // 1. Try Google Sheets
    if (typeof SYNC_CONFIG !== 'undefined' && SYNC_CONFIG.enabled) {
        try {
            const remoteData = await loadFromGSheets();
            if (remoteData) {
                nippoData = remoteData;
                mergeDailyMetaFromTaskRows(nippoData);
                saveToLocalStorage();
                saveDailyMetaToLocalStorage();
                updateFiltersAndSuggestions();
                return;
            }
        } catch (e) {
            console.error('GSheets load failed:', e);
        }
    }

    // 2. Fallback to LocalStorage
    loadFromLocalStorage();
    mergeDailyMetaFromTaskRows(nippoData);
    updateFiltersAndSuggestions();
}

function setupEventListeners() {
    // Tab Switching
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const tabId = tab.getAttribute('data-tab');
            switchTab(tabId);
        });
    });

    window.addEventListener('hashchange', () => {
        const hashTabId = getTabIdFromHash();
        if (hashTabId) {
            switchTab(hashTabId, { updateHash: false });
        }
    });

    // Register Context Change
    const regDateInput = document.getElementById('reg-date');
    const regWorkerInput = document.getElementById('reg-worker');
    if (regDateInput) {
        regDateInput.addEventListener('change', () => {
            renderRegisterPanel();
        });
    }
    if (regWorkerInput) {
        regWorkerInput.addEventListener('change', () => {
            const worker = regWorkerInput.value.trim();
            if (worker) setWorkerCookie(worker);
            renderRegisterPanel();
        });
    }

    // Task Editor (Today)
    const addTodayTaskBtn = document.getElementById('add-today-task-btn');
    if (addTodayTaskBtn) {
        addTodayTaskBtn.addEventListener('click', () => {
            addTaskEditorRow('today');
        });
    }

    if (todayTaskEditorList) {
        todayTaskEditorList.addEventListener('click', async event => {
            const button = event.target.closest('.task-delete-btn');
            if (!button) return;
            const row = button.closest('.task-edit-row');
            if (!row) return;
            handleDeleteTaskRow(row, 'today');
        });
    }

    // Task Editor (Tomorrow)
    const addTomorrowTaskBtn = document.getElementById('add-tomorrow-task-btn');
    if (addTomorrowTaskBtn) {
        addTomorrowTaskBtn.addEventListener('click', () => {
            addTaskEditorRow('tomorrow');
        });
    }

    if (tomorrowTaskEditorList) {
        tomorrowTaskEditorList.addEventListener('click', async event => {
            const button = event.target.closest('.task-delete-btn');
            if (!button) return;
            const row = button.closest('.task-edit-row');
            if (!row) return;
            handleDeleteTaskRow(row, 'tomorrow');
        });
    }

    // Daily Meta
    const saveDailyMetaBtn = document.getElementById('save-daily-meta-btn');
    if (saveDailyMetaBtn) {
        saveDailyMetaBtn.addEventListener('click', saveDailyReport);
    }
    const copyNippoBtn = document.getElementById('copy-nippo-btn');
    if (copyNippoBtn) {
        copyNippoBtn.addEventListener('click', copyCurrentNippoToClipboard);
    }
    if (viewNippoBlocks) {
        viewNippoBlocks.addEventListener('click', async event => {
            const button = event.target.closest('.view-copy-worker-btn');
            if (!button) return;
            await handleCopyWorkerNippo(button);
        });
    }

    // Filters
    const dateFilter = document.getElementById('view-date-filter');
    const workerFilter = document.getElementById('view-worker-filter');
    if (dateFilter) dateFilter.addEventListener('change', renderNippoList);
    if (workerFilter) workerFilter.addEventListener('change', renderNippoList);

    // Analysis Filters
    const anaDateFrom = document.getElementById('ana-date-from');
    const anaDateTo = document.getElementById('ana-date-to');
    if (anaDateFrom) anaDateFrom.addEventListener('change', updateAnalysis);
    if (anaDateTo) anaDateTo.addEventListener('change', updateAnalysis);

    const anaWorkerMulti = document.getElementById('ana-worker-multi');
    const anaProjectMulti = document.getElementById('ana-project-multi');
    if (anaWorkerMulti) {
        anaWorkerMulti.addEventListener('change', updateAnalysis);
    }
    if (anaProjectMulti) {
        anaProjectMulti.addEventListener('change', updateAnalysis);
    }
}

// --- Tab Logic ---
function switchTab(tabId, options = {}) {
    const { updateHash = true } = options;
    const activeTabButton = document.querySelector(`[data-tab="${tabId}"]`);
    const activeContent = document.getElementById(tabId);
    if (!activeTabButton || !activeContent) {
        return;
    }

    tabs.forEach(t => t.classList.remove('active'));
    tabContents.forEach(c => c.classList.remove('active'));
    activeTabButton.classList.add('active');
    activeContent.classList.add('active');

    if (activeTabButton) {
        const tabName = activeTabButton.textContent.trim();
        pageTitle.textContent = tabName;
    }

    if (tabId === 'analysis-tab') {
        updateAnalysis();
    } else if (tabId === 'register-tab') {
        renderRegisterPanel();
    }

    if (updateHash && window.location.hash !== `#${tabId}`) {
        history.replaceState(null, '', `#${tabId}`);
    }
}

function applyInitialTabFromUrl() {
    const hashTabId = getTabIdFromHash();
    if (hashTabId) {
        switchTab(hashTabId, { updateHash: false });
    }
}

function getTabIdFromHash() {
    const tabId = window.location.hash.replace('#', '').trim();
    return SUPPORTED_TABS.has(tabId) ? tabId : '';
}

// --- Register Panel Logic ---
function renderRegisterPanel() {
    if (!todayTaskEditorList || !tomorrowTaskEditorList) return;

    const { date, worker } = getRegisterContext();
    const tomorrowDate = getNextBusinessDateString(date);
    const tomorrowDateInput = document.getElementById('tomorrow-date');
    const todayDateLabel = document.getElementById('today-task-date-label');

    if (tomorrowDateInput) {
        tomorrowDateInput.value = tomorrowDate;
    }
    if (todayDateLabel) {
        todayDateLabel.textContent = date ? `${toJpDateLabel(date)} のタスク` : '';
    }

    renderDailyMetaFields(date, worker);

    renderTaskEditorByDate({
        container: todayTaskEditorList,
        date,
        worker,
        mode: 'today',
        allowActual: true
    });

    renderTaskEditorByDate({
        container: tomorrowTaskEditorList,
        date: tomorrowDate,
        worker,
        mode: 'tomorrow',
        allowActual: false
    });
}

function renderTaskEditorByDate({ container, date, worker, mode, allowActual }) {
    if (!container) return;

    if (!date || !worker) {
        container.innerHTML = `
            <div class="task-empty-state">
                作業者と日付を入力すると、${mode === 'today' ? '今日' : '明日'}のタスクを登録・更新できます。
            </div>
        `;
        return;
    }

    const contextTasks = nippoData.filter(d => d.date === date && d.worker === worker);
    if (contextTasks.length === 0) {
        container.innerHTML = buildTaskEditorRowHtml(createEmptyTask({ allowActual }), {
            isNew: true,
            allowActual,
            mode
        });
        return;
    }

    container.innerHTML = contextTasks
        .map(task => buildTaskEditorRowHtml(task, {
            isNew: false,
            allowActual,
            mode
        }))
        .join('');
}

function createEmptyTask({ allowActual }) {
    return {
        id: '',
        project: '',
        content: '',
        est: 1,
        act: allowActual ? 0 : 0
    };
}

function buildTaskEditorRowHtml(task, { isNew, allowActual, mode }) {
    const taskId = escapeHtml(task.id || '');
    const project = escapeHtml(task.project || '');
    const content = escapeHtml(task.content || '');
    const est = Number.parseFloat(task.est) || 0;
    const act = allowActual ? (Number.parseFloat(task.act) || 0) : 0;

    return `
        <div class="task-edit-row ${isNew ? 'is-new' : ''} ${mode === 'tomorrow' ? 'is-tomorrow' : ''}" data-id="${taskId}" data-mode="${mode}">
            <div class="task-field">
                <label>プロジェクト名</label>
                <input type="text" class="task-project" list="project-suggestions" value="${project}" placeholder="プロジェクト名">
            </div>
            <div class="task-field">
                <label>作業内容（タスク）</label>
                <input type="text" class="task-content" value="${content}" placeholder="タスク内容">
            </div>
            <div class="task-field">
                <label>予想工数 (h)</label>
                <input type="number" class="task-est" step="0.5" min="0" value="${est}">
            </div>
            <div class="task-field">
                <label>実績工数 (h)</label>
                <input type="number" class="task-act" step="0.5" min="0" value="${act}" ${allowActual ? '' : 'disabled'}>
            </div>
            <button type="button" class="btn secondary btn-sm task-delete-btn" title="削除" aria-label="削除">🗑</button>
        </div>
    `;
}

function addTaskEditorRow(mode) {
    const container = mode === 'tomorrow' ? tomorrowTaskEditorList : todayTaskEditorList;
    if (!container) return;

    const { date, worker } = getRegisterContext();
    const targetDate = mode === 'tomorrow' ? getNextBusinessDateString(date) : date;
    if (!targetDate || !worker) {
        showToast('先に作業者と日付を入力してください');
        return;
    }

    const emptyState = container.querySelector('.task-empty-state');
    if (emptyState) {
        emptyState.remove();
    }

    const wrapper = document.createElement('div');
    wrapper.innerHTML = buildTaskEditorRowHtml(createEmptyTask({ allowActual: mode === 'today' }), {
        isNew: true,
        allowActual: mode === 'today',
        mode
    }).trim();
    const newRow = wrapper.firstElementChild;
    if (newRow) container.appendChild(newRow);
}

function handleDeleteTaskRow(row, mode) {
    const container = mode === 'tomorrow' ? tomorrowTaskEditorList : todayTaskEditorList;
    if (!container || !row) return;

    const taskId = row.getAttribute('data-id') || '';
    if (taskId) {
        pendingDeletedTaskIds.add(taskId);
        nippoData = nippoData.filter(entry => entry.id !== taskId);
        saveToLocalStorage();
        updateFiltersAndSuggestions();
        renderNippoList();
        renderUpdateList();
        updateAnalysis();
    }

    row.remove();

    if (!container.querySelector('.task-edit-row')) {
        addTaskEditorRow(mode);
    }
}

function getTaskProgressFromDailySelection(dailyProgress) {
    if (dailyProgress === '順調') return '🟢 順調';
    if (dailyProgress === '遅れ') return '🟡 遅延';
    return '';
}

function renderDailyMetaFields(date, worker) {
    const progressEl = document.getElementById('daily-progress');
    const impressionEl = document.getElementById('daily-impression');
    const contactEl = document.getElementById('daily-contact');
    if (!progressEl || !impressionEl || !contactEl) return;

    if (!date || !worker) {
        progressEl.value = '';
        impressionEl.value = '';
        contactEl.value = '';
        return;
    }

    const meta = dailyMetaData[getDailyMetaKey(date, worker)];
    progressEl.value = meta?.progress || '';
    impressionEl.value = meta?.impression || '';
    contactEl.value = meta?.contact || '';
}

async function saveDailyReport() {
    const { date, worker } = getRegisterContext();
    const tomorrowDate = getNextBusinessDateString(date);
    const progress = document.getElementById('daily-progress')?.value || '';
    const impression = document.getElementById('daily-impression')?.value.trim() || '';
    const contact = document.getElementById('daily-contact')?.value.trim() || '';

    if (!date || !worker) {
        showToast('作業者と日付を入力してください');
        return;
    }

    if (!progress) {
        showToast('進捗は「遅れ」または「順調」を選択してください');
        return;
    }

    const todayCollected = collectTaskRowsForSave('#today-task-editor-list', true);
    const tomorrowCollected = collectTaskRowsForSave('#tomorrow-task-editor-list', false);
    if (todayCollected.hasInvalid || tomorrowCollected.hasInvalid) {
        showToast('タスクのプロジェクト名と作業内容を確認してください');
        return;
    }

    const existingById = new Map(nippoData.map(entry => [entry.id, entry]));
    const todayProgressBadge = getTaskProgressFromDailySelection(progress) || '⚪ 未着手';

    const todayEntries = todayCollected.tasks.map(task => {
        const prev = task.id ? existingById.get(task.id) : null;
        return {
            id: task.id || generateRandomId(),
            date,
            worker,
            project: task.project,
            content: task.content,
            est: task.est,
            act: task.act,
            progress: todayProgressBadge,
            remarks: prev?.remarks || '',
            dailyProgress: progress,
            impression,
            contact,
            wbs: prev?.wbs || ''
        };
    });

    const tomorrowEntries = tomorrowCollected.tasks.map(task => {
        const prev = task.id ? existingById.get(task.id) : null;
        return {
            id: task.id || generateRandomId(),
            date: tomorrowDate,
            worker,
            project: task.project,
            content: task.content,
            est: task.est,
            act: 0,
            progress: prev?.progress || '⚪ 未着手',
            remarks: prev?.remarks || '',
            dailyProgress: prev?.dailyProgress || '',
            impression: prev?.impression || '',
            contact: prev?.contact || '',
            wbs: prev?.wbs || ''
        };
    });

    nippoData = nippoData.filter(entry => {
        const isTodayContext = entry.date === date && entry.worker === worker;
        const isTomorrowContext = entry.date === tomorrowDate && entry.worker === worker;
        return !(isTodayContext || isTomorrowContext);
    });
    nippoData.push(...todayEntries, ...tomorrowEntries);

    const syncTargets = [...todayEntries, ...tomorrowEntries].filter(entry =>
        isTaskDifferentForSync(entry, existingById.get(entry.id))
    );

    dailyMetaData[getDailyMetaKey(date, worker)] = {
        date,
        worker,
        progress,
        impression,
        contact,
        updatedAt: new Date().toISOString()
    };
    setWorkerCookie(worker);

    saveDailyMetaToLocalStorage();
    saveToLocalStorage();
    updateFiltersAndSuggestions();

    const deletedTaskIds = Array.from(pendingDeletedTaskIds);

    if (typeof SYNC_CONFIG !== 'undefined' && SYNC_CONFIG.enabled) {
        showToast('同期中...');
        if (syncTargets.length > 0) {
            for (const task of syncTargets) {
                await syncToGSheets(buildTaskSyncPayload(task));
            }
        }

        if (deletedTaskIds.length > 0 && typeof syncDeleteToGSheets === 'function') {
            for (const id of deletedTaskIds) {
                await syncDeleteToGSheets(id);
            }
        }

        if (syncTargets.length === 0 && deletedTaskIds.length === 0) {
            await syncToGSheets(buildTaskSyncPayload(createMetaOnlyEntry({
                date,
                worker,
                progress,
                impression,
                contact
            })));
        }
    }
    pendingDeletedTaskIds.clear();

    renderRegisterPanel();
    renderNippoList();
    renderUpdateList();
    updateAnalysis();

    showToast('日報を更新しました');
}

function collectTaskRowsForSave(containerSelector, allowActual) {
    const rows = Array.from(document.querySelectorAll(`${containerSelector} .task-edit-row`));
    const tasks = [];
    let hasInvalid = false;

    rows.forEach(row => {
        const id = row.getAttribute('data-id') || '';
        const project = row.querySelector('.task-project')?.value.trim() || '';
        const content = row.querySelector('.task-content')?.value.trim() || '';
        const est = parseFloat(row.querySelector('.task-est')?.value) || 0;
        const act = allowActual ? (parseFloat(row.querySelector('.task-act')?.value) || 0) : 0;

        if (!project && !content) {
            return;
        }
        if (!project || !content) {
            hasInvalid = true;
            return;
        }

        tasks.push({ id, project, content, est, act });
    });

    return { tasks, hasInvalid };
}

function isTaskDifferentForSync(nextEntry, prevEntry) {
    if (!prevEntry) return true;

    const keys = [
        'date',
        'worker',
        'project',
        'content',
        'est',
        'act',
        'progress',
        'remarks',
        'dailyProgress',
        'impression',
        'contact',
        'wbs'
    ];

    return keys.some(key => {
        const nextVal = (nextEntry?.[key] ?? '').toString();
        const prevVal = (prevEntry?.[key] ?? '').toString();
        return nextVal !== prevVal;
    });
}

async function copyCurrentNippoToClipboard() {
    const { date, worker } = getRegisterContext();
    if (!date || !worker) {
        showToast('日付と作業者を入力してください');
        return;
    }

    const tomorrowDate = getNextBusinessDateString(date);
    const todayTasks = collectRegisterInputTasks('#today-task-editor-list', true);
    const tomorrowTasks = collectRegisterInputTasks('#tomorrow-task-editor-list', false);
    const progress = document.getElementById('daily-progress')?.value || '';
    const impression = document.getElementById('daily-impression')?.value.trim() || '';
    const contact = document.getElementById('daily-contact')?.value.trim() || '';

    const reportText = buildNippoCopyText({
        date,
        tomorrowDate,
        worker,
        todayTasks,
        tomorrowTasks,
        progress,
        impression,
        contact
    });

    const copied = await copyTextToClipboard(reportText);
    if (copied) {
        showToast('日報テキストをコピーしました');
    } else {
        showToast('コピーに失敗しました');
    }
}

async function handleCopyWorkerNippo(button) {
    const block = button.closest('.view-nippo-block');
    const textElement = block?.querySelector('.view-nippo-block-text');
    const reportText = textElement?.textContent || '';
    const worker = button.getAttribute('data-worker') || '';
    if (!reportText) {
        showToast('コピーできる日報がありません');
        return;
    }

    const copied = await copyTextToClipboard(reportText);
    if (copied) {
        showToast(`${worker || '作業者'}の日報テキストをコピーしました`);
    } else {
        showToast('コピーに失敗しました');
    }
}

function collectRegisterInputTasks(containerSelector, allowActual) {
    const rows = Array.from(document.querySelectorAll(`${containerSelector} .task-edit-row`));
    return rows
        .map(row => ({
            project: row.querySelector('.task-project')?.value.trim() || '',
            content: row.querySelector('.task-content')?.value.trim() || '',
            est: parseFloat(row.querySelector('.task-est')?.value) || 0,
            act: allowActual ? (parseFloat(row.querySelector('.task-act')?.value) || 0) : 0
        }))
        .filter(task => task.project || task.content || task.est > 0 || task.act > 0);
}

function buildNippoCopyText({ date, tomorrowDate, worker, todayTasks, tomorrowTasks, progress, impression, contact }) {
    const reportDate = toJpDateLabel(date);
    const tomorrowDateLabel = toJpDateLabel(tomorrowDate);
    const resultTasks = todayTasks.filter(task => task.act > 0);
    const plannedTasks = todayTasks.filter(task => task.est > 0);
    const nextTasks = tomorrowTasks.filter(task => task.est > 0);

    return [
        `【日報】${reportDate} ${worker}`,
        '',
        '【作業結果】',
        buildTaskSectionText(resultTasks, 'act'),
        '',
        '【作業予定】',
        buildTaskSectionText(plannedTasks, 'est'),
        '',
        `【明日のタスク】${tomorrowDateLabel ? `（${tomorrowDateLabel}）` : ''}`,
        buildTaskSectionText(nextTasks, 'est'),
        '',
        '【状況/所感】',
        `　進捗：${formatDailyProgressLabel(progress)}`,
        `　所感：${impression || 'なし'}`,
        '',
        '【連絡事項】',
        `　${contact || 'なし'}`,
        '',
        '【WBS】',
        '　なし'
    ].join('\n');
}

function getViewFilterContext() {
    return {
        date: document.getElementById('view-date-filter')?.value || '',
        worker: document.getElementById('view-worker-filter')?.value || 'all'
    };
}

function renderViewNippoPreview() {
    if (!viewNippoBlocks) return;

    viewNippoBlocks.innerHTML = '';

    const { date, worker } = getViewFilterContext();
    if (!date) {
        viewNippoBlocks.appendChild(buildViewMessageElement('日付を選択してください。'));
        return;
    }

    const reports = buildViewNippoReports();
    if (!reports.length) {
        viewNippoBlocks.appendChild(buildViewMessageElement(
            worker === 'all'
                ? '指定日の日報データがありません。'
                : '指定条件の日報データがありません。'
        ));
        return;
    }

    reports.forEach(report => {
        const block = document.createElement('section');
        block.className = 'view-nippo-block';

        const header = document.createElement('div');
        header.className = 'view-nippo-block-header';

        const title = document.createElement('h4');
        title.className = 'view-nippo-block-title';
        title.textContent = report.worker;

        const copyButton = document.createElement('button');
        copyButton.type = 'button';
        copyButton.className = 'btn secondary btn-sm view-copy-worker-btn';
        copyButton.textContent = '日報をコピー';
        copyButton.setAttribute('data-worker', report.worker);

        const text = document.createElement('pre');
        text.className = 'view-nippo-block-text';
        text.textContent = report.text;

        header.appendChild(title);
        header.appendChild(copyButton);
        block.appendChild(header);
        block.appendChild(text);
        viewNippoBlocks.appendChild(block);
    });
}

function buildViewNippoReports() {
    const { date, worker } = getViewFilterContext();
    if (!date) return [];

    const workers = getViewWorkersForDate(date, worker);
    return workers
        .map(workerName => ({
            worker: workerName,
            text: buildStoredNippoTextForWorker(date, workerName)
        }))
        .filter(report => report.text);
}

function buildViewMessageElement(message) {
    const p = document.createElement('p');
    p.className = 'view-nippo-empty';
    p.textContent = message;
    return p;
}

function getViewWorkersForDate(date, workerFilter) {
    if (workerFilter && workerFilter !== 'all') {
        return [workerFilter];
    }

    const workers = new Set();
    nippoData
        .filter(entry => entry.date === date && entry.worker)
        .forEach(entry => workers.add(entry.worker));

    Object.values(dailyMetaData).forEach(meta => {
        if (meta?.date === date && meta.worker) {
            workers.add(meta.worker);
        }
    });

    return Array.from(workers).sort((a, b) => a.localeCompare(b, 'ja'));
}

function buildStoredNippoTextForWorker(date, worker) {
    if (!date || !worker) return '';

    const tomorrowDate = getNextBusinessDateString(date);
    const todayEntries = nippoData.filter(entry => entry.date === date && entry.worker === worker);
    const tomorrowEntries = nippoData.filter(entry => entry.date === tomorrowDate && entry.worker === worker);
    const meta = getDailyMetaForReport(date, worker, todayEntries);

    const hasMeta = Boolean(meta.progress || meta.impression || meta.contact);
    if (!todayEntries.length && !tomorrowEntries.length && !hasMeta) {
        return '';
    }

    const todayTasks = todayEntries
        .map(entry => ({
            project: entry.project || '',
            content: entry.content || '',
            est: Number.parseFloat(entry.est) || 0,
            act: Number.parseFloat(entry.act) || 0
        }))
        .filter(task => task.project || task.content || task.est > 0 || task.act > 0);

    const tomorrowTasks = tomorrowEntries
        .map(entry => ({
            project: entry.project || '',
            content: entry.content || '',
            est: Number.parseFloat(entry.est) || 0,
            act: Number.parseFloat(entry.act) || 0
        }))
        .filter(task => task.project || task.content || task.est > 0);

    return buildNippoCopyText({
        date,
        tomorrowDate,
        worker,
        todayTasks,
        tomorrowTasks,
        progress: meta.progress,
        impression: meta.impression,
        contact: meta.contact
    });
}

function getDailyMetaForReport(date, worker, todayEntries) {
    const localMeta = dailyMetaData[getDailyMetaKey(date, worker)] || {};
    const progressFromTasks = todayEntries
        .map(entry => entry.dailyProgress || entry.daily_progress || normalizeDailyProgressFromTaskProgress(entry.progress || ''))
        .find(Boolean) || '';
    const impressionFromTasks = todayEntries
        .map(entry => (entry.impression || '').trim())
        .find(Boolean) || '';
    const contactFromTasks = todayEntries
        .map(entry => (entry.contact || '').trim())
        .find(Boolean) || '';

    return {
        progress: localMeta.progress || progressFromTasks || '',
        impression: localMeta.impression || impressionFromTasks || '',
        contact: localMeta.contact || contactFromTasks || ''
    };
}

function buildTaskSectionText(tasks, hourField) {
    if (!tasks.length) {
        return '　なし';
    }

    const grouped = [];
    tasks.forEach(task => {
        if (!task.project || !task.content) return;
        let group = grouped.find(item => item.project === task.project);
        if (!group) {
            group = { project: task.project, tasks: [] };
            grouped.push(group);
        }
        group.tasks.push(task);
    });

    if (!grouped.length) {
        return '　なし';
    }

    const lines = [];
    grouped.forEach((group, projectIndex) => {
        lines.push(`　プロジェクト名：${group.project}`);
        group.tasks.forEach((task, taskIndex) => {
            const hours = formatHourValue(task[hourField]);
            lines.push(`　　${projectIndex + 1}-${taskIndex + 1}：${task.content}=${hours}h`);
        });
        if (projectIndex !== grouped.length - 1) {
            lines.push('');
        }
    });

    return lines.join('\n');
}

function formatHourValue(value) {
    const num = Number.parseFloat(value);
    if (!Number.isFinite(num)) return '0';
    return Number.isInteger(num) ? String(num) : String(num);
}

function formatDailyProgressLabel(progress) {
    if (progress === '順調' || progress.includes('順調')) return '🟢順調';
    if (progress === '遅れ' || progress.includes('遅延') || progress.includes('遅れ')) return '🟡遅れ';
    return '未設定';
}

async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (error) {
            console.error('Clipboard API failed:', error);
        }
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    let copied = false;
    try {
        copied = document.execCommand('copy');
    } catch (error) {
        console.error('execCommand copy failed:', error);
    }

    document.body.removeChild(textarea);
    return copied;
}

function buildTaskSyncPayload(entry) {
    const progressText = entry.progress || getTaskProgressFromDailySelection(entry.dailyProgress || '') || '⚪ 未着手';
    const dailyProgress = entry.dailyProgress || normalizeDailyProgressFromTaskProgress(progressText);
    const impression = entry.impression || '';
    const contact = entry.contact || '';
    const wbs = entry.wbs || '';

    return {
        id: entry.id || generateRandomId(),
        date: entry.date || '',
        worker: entry.worker || '',
        project: entry.project || '',
        content: entry.content || '',
        est: Number.parseFloat(entry.est) || 0,
        act: Number.parseFloat(entry.act) || 0,
        progress: progressText,
        remarks: entry.remarks || '',
        dailyProgress,
        daily_progress: dailyProgress,
        impression,
        contact,
        wbs
    };
}

function createMetaOnlyEntry({ date, worker, progress, impression, contact }) {
    return {
        id: `meta-${date}-${worker}-${Date.now()}`,
        date,
        worker,
        project: '',
        content: '',
        est: 0,
        act: 0,
        progress: getTaskProgressFromDailySelection(progress) || '',
        remarks: '',
        dailyProgress: progress,
        impression,
        contact,
        wbs: ''
    };
}

function normalizeDailyProgressFromTaskProgress(progress) {
    if (!progress) return '';
    if (progress.includes('順調')) return '順調';
    if (progress.includes('遅延') || progress.includes('遅れ')) return '遅れ';
    return '';
}

function mergeDailyMetaFromTaskRows(rows) {
    rows.forEach(row => {
        const date = row?.date || '';
        const worker = row?.worker || '';
        if (!date || !worker) return;

        const dailyProgress = row.dailyProgress || row.daily_progress || normalizeDailyProgressFromTaskProgress(row.progress || '');
        const impression = row.impression || '';
        const contact = row.contact || '';
        if (!dailyProgress && !impression && !contact) return;

        dailyMetaData[getDailyMetaKey(date, worker)] = {
            date,
            worker,
            progress: dailyProgress,
            impression,
            contact,
            updatedAt: new Date().toISOString()
        };
    });
}

// --- Data Logic: Update Progress ---
function renderUpdateList() {
    const today = getTodayLocalISODate();
    const todaysTasks = nippoData.filter(d => d.date === today && d.progress !== '⚫ 完了');

    if (!updateListContainer) return;

    if (todaysTasks.length === 0) {
        updateListContainer.innerHTML = `
            <div class="empty-state">
                <p>更新が必要な本日の予定はありません。</p>
            </div>
        `;
        return;
    }

    updateListContainer.innerHTML = todaysTasks.map(task => `
        <div class="update-row" data-id="${task.id}">
            <div class="update-row-info">
                <span class="badge project-badge">${task.project}</span>
                <p class="task-content"><strong>${task.content}</strong></p>
                <p class="task-meta">予定: ${task.est}h | 作業者: ${task.worker}</p>
            </div>
            <div class="update-row-inputs">
                <div class="inp-grp">
                    <label>実績 (h)</label>
                    <input type="number" class="upd-act" step="0.5" value="${task.act}" min="0">
                </div>
                <div class="inp-grp">
                    <label>進捗</label>
                    <select class="upd-progress">
                        <option value="⚪ 未着手" ${task.progress === '⚪ 未着手' ? 'selected' : ''}>⚪ 未着手</option>
                        <option value="🟡 遅延" ${task.progress === '🟡 遅延' ? 'selected' : ''}>🟡 遅延</option>
                        <option value="🟢 順調" ${task.progress === '🟢 順調' ? 'selected' : ''}>🟢 順調</option>
                        <option value="⚫ 完了" ${task.progress === '⚫ 完了' ? 'selected' : ''}>⚫ 完了</option>
                    </select>
                </div>
                <div class="inp-grp full">
                    <label>備考</label>
                    <input type="text" class="upd-remarks" value="${task.remarks || ''}" placeholder="一言メモ">
                </div>
                <button class="btn primary btn-sm" onclick="handleUpdate('${task.id}')">更新</button>
            </div>
        </div>
    `).join('');
}

async function handleUpdate(id) {
    const row = document.querySelector(`.update-row[data-id="${id}"]`);
    if (!row) return;

    const actValue = parseFloat(row.querySelector('.upd-act').value) || 0;
    const progressValue = row.querySelector('.upd-progress').value;
    const remarksValue = row.querySelector('.upd-remarks').value;

    const index = nippoData.findIndex(d => d.id === id);
    if (index !== -1) {
        nippoData[index].act = actValue;
        nippoData[index].progress = progressValue;
        nippoData[index].remarks = remarksValue;
        const meta = dailyMetaData[getDailyMetaKey(nippoData[index].date, nippoData[index].worker)] || {};
        nippoData[index].dailyProgress = meta.progress || nippoData[index].dailyProgress || normalizeDailyProgressFromTaskProgress(progressValue);
        nippoData[index].impression = meta.impression || nippoData[index].impression || '';
        nippoData[index].contact = meta.contact || nippoData[index].contact || '';

        saveToLocalStorage();

        if (typeof SYNC_CONFIG !== 'undefined' && SYNC_CONFIG.enabled) {
            showToast('同期中...');
            await syncToGSheets(buildTaskSyncPayload(nippoData[index]));
        }

        showToast('更新しました！');
        renderRegisterPanel();
        renderUpdateList();
        renderNippoList();
        updateAnalysis();
    }
}

// Make globally accessible for inline onclick
window.handleUpdate = handleUpdate;

// --- Persistence ---
function loadFromLocalStorage() {
    const saved = localStorage.getItem(STORAGE_KEYS.tasks);
    if (!saved) return;

    try {
        const rawData = JSON.parse(saved);
        if (!Array.isArray(rawData)) return;

        const mapping = {
            ID: 'id',
            日付: 'date',
            作業者: 'worker',
            プロジェクト名: 'project',
            作業内容: 'content',
            予想工数: 'est',
            実績工数: 'act',
            進捗: 'progress',
            備考: 'remarks',
            '進捗（日付単位）': 'dailyProgress',
            日付進捗: 'dailyProgress',
            所感: 'impression',
            連絡事項: 'contact',
            WBS: 'wbs'
        };

        nippoData = rawData.map((row, idx) => {
            const entry = {};
            for (const [jpKey, enKey] of Object.entries(mapping)) {
                const val = row[jpKey] !== undefined ? row[jpKey] : row[enKey];
                entry[enKey] = val !== undefined ? val : '';
            }
            entry.id = entry.id || `legacy-${idx}`;
            entry.est = parseFloat(entry.est) || 0;
            entry.act = parseFloat(entry.act) || 0;
            entry.progress = entry.progress || '⚪ 未着手';
            entry.remarks = entry.remarks || '';
            entry.dailyProgress = entry.dailyProgress || normalizeDailyProgressFromTaskProgress(entry.progress);
            entry.impression = entry.impression || '';
            entry.contact = entry.contact || '';
            entry.wbs = entry.wbs || '';
            return entry;
        });
    } catch (e) {
        console.error('Local storage parse failed:', e);
    }
}

function saveToLocalStorage() {
    localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(nippoData));
}

function loadDailyMetaFromLocalStorage() {
    const saved = localStorage.getItem(STORAGE_KEYS.dailyMeta);
    if (!saved) {
        dailyMetaData = {};
        return;
    }

    try {
        const parsed = JSON.parse(saved);
        dailyMetaData = (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (e) {
        console.error('Daily meta parse failed:', e);
        dailyMetaData = {};
    }
}

function saveDailyMetaToLocalStorage() {
    localStorage.setItem(STORAGE_KEYS.dailyMeta, JSON.stringify(dailyMetaData));
}

function setWorkerCookie(worker) {
    if (!worker) return;
    const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString();
    document.cookie = `${WORKER_COOKIE_KEY}=${encodeURIComponent(worker)}; expires=${expires}; path=/; SameSite=Lax`;
}

function getWorkerCookie() {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (const c of cookies) {
        const cookie = c.trim();
        if (cookie.startsWith(`${WORKER_COOKIE_KEY}=`)) {
            return decodeURIComponent(cookie.substring(WORKER_COOKIE_KEY.length + 1));
        }
    }
    return '';
}

function updateFiltersAndSuggestions() {
    const workers = [...new Set(nippoData.map(d => d.worker))].filter(Boolean).sort();
    const projects = [...new Set(nippoData.map(d => d.project))].filter(Boolean).sort();

    // Suggestions
    const wList = document.getElementById('worker-suggestions');
    if (wList) wList.innerHTML = workers.map(w => `<option value="${escapeHtml(w)}">`).join('');

    const pList = document.getElementById('project-suggestions');
    if (pList) pList.innerHTML = projects.map(p => `<option value="${escapeHtml(p)}">`).join('');

    // Multi-select for Analysis
    renderMultiSelect('ana-worker-multi', workers);
    renderMultiSelect('ana-project-multi', projects);

    // Filter selectors
    const wFilter = document.getElementById('view-worker-filter');
    if (wFilter) {
        const current = wFilter.value;
        wFilter.innerHTML = '<option value="all">全員</option>' +
            workers.map(w => `<option value="${escapeHtml(w)}" ${w === current ? 'selected' : ''}>${escapeHtml(w)}</option>`).join('');
        wFilter.value = current || 'all';
    }
}

function renderMultiSelect(containerId, items) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const checkedItems = Array.from(container.querySelectorAll('input:checked')).map(i => i.value);

    container.innerHTML = items.map(item => `
        <label class="multi-select-item">
            <input type="checkbox" value="${escapeHtml(item)}" ${checkedItems.includes(item) ? 'checked' : ''}>
            <span>${escapeHtml(item)}</span>
        </label>
    `).join('');
}

// --- Render Logic ---
function renderNippoList() {
    const { date: dateFilter, worker: workerFilter } = getViewFilterContext();

    const filtered = nippoData.filter(d => {
        const matchDate = !dateFilter || d.date === dateFilter;
        const matchWorker = workerFilter === 'all' || d.worker === workerFilter;
        return matchDate && matchWorker;
    });

    if (nippoList) {
        nippoList.innerHTML = filtered.length > 0
            ? filtered.map(d => `
            <tr>
                <td style="font-family: monospace; font-size: 11px; color: var(--text-muted)">${escapeHtml(d.id)}</td>
                <td>${escapeHtml(d.date)}</td>
                <td>${escapeHtml(d.worker)}</td>
                <td style="font-weight:600">${escapeHtml(d.project)}</td>
                <td>${escapeHtml(d.content)}</td>
                <td>${d.est}</td>
                <td>${d.act}</td>
                <td class="status-cell">${getProgressBadge(d.progress || '⚪ 未着手')}</td>
                <td style="color:var(--text-muted); font-size:12px">${escapeHtml(d.remarks || '-')}</td>
            </tr>
        `).join('')
            : '<tr><td colspan="9" style="text-align:center; padding:40px; color:var(--text-muted)">データがありません</td></tr>';
    }

    renderViewNippoPreview();
}

function getProgressBadge(progress) {
    let color = '#95a5a6';
    if (progress.includes('順調')) color = '#2ecc71';
    if (progress.includes('遅延') || progress.includes('遅れ')) color = '#f1c40f';
    if (progress.includes('完了')) color = '#34495e';

    return `<span style="color:${color}; font-weight:700">${escapeHtml(progress)}</span>`;
}

// --- Analysis Logic ---
function updateAnalysis() {
    const statEst = statTotalEst;
    const statAct = statTotalAct;
    const statDiff = statDiffAct;

    const dateFrom = document.getElementById('ana-date-from')?.value;
    const dateTo = document.getElementById('ana-date-to')?.value;
    const selectedWorkers = Array.from(document.querySelectorAll('#ana-worker-multi input:checked')).map(i => i.value);
    const selectedProjects = Array.from(document.querySelectorAll('#ana-project-multi input:checked')).map(i => i.value);

    const filteredData = nippoData.filter(d => {
        const matchDateFrom = !dateFrom || d.date >= dateFrom;
        const matchDateTo = !dateTo || d.date <= dateTo;
        const matchWorker = selectedWorkers.length === 0 || selectedWorkers.includes(d.worker);
        const matchProject = selectedProjects.length === 0 || selectedProjects.includes(d.project);
        return matchDateFrom && matchDateTo && matchWorker && matchProject;
    });

    if (filteredData.length === 0) {
        if (statEst) statEst.textContent = '0.0 h';
        if (statAct) statAct.textContent = '0.0 h';
        if (statDiff) statDiff.textContent = '0.0 h';
        if (statDiff) statDiff.className = 'stat-value highlight';
        renderChart({});
        return;
    }

    const projAgg = {};
    let totalEst = 0;
    let totalAct = 0;

    filteredData.forEach(d => {
        const est = parseFloat(d.est) || 0;
        const act = parseFloat(d.act) || 0;
        const pName = d.project || '未分類';

        totalEst += est;
        totalAct += act;

        if (!projAgg[pName]) projAgg[pName] = { est: 0, act: 0 };
        projAgg[pName].est += est;
        projAgg[pName].act += act;
    });

    if (statEst) statEst.textContent = `${totalEst.toFixed(1)} h`;
    if (statAct) statAct.textContent = `${totalAct.toFixed(1)} h`;

    if (statDiff) {
        const diff = totalEst - totalAct;
        statDiff.textContent = `${diff >= 0 ? '+' : ''}${diff.toFixed(1)} h`;
        statDiff.style.color = diff < 0 ? '#e74c3c' : '#2ecc71';
    }

    renderChart(projAgg);
}

function renderChart(aggData) {
    const canvas = document.getElementById('project-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const labels = Object.keys(aggData);
    const estData = labels.map(l => aggData[l].est);
    const actData = labels.map(l => aggData[l].act);

    if (chartInstance) chartInstance.destroy();

    chartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: '予想工数 (h)',
                    data: estData,
                    backgroundColor: 'rgba(52, 152, 219, 0.3)',
                    borderColor: 'rgba(52, 152, 219, 0.8)',
                    borderWidth: 1
                },
                {
                    label: '実績工数 (h)',
                    data: actData,
                    backgroundColor: 'rgba(46, 204, 113, 0.6)',
                    borderColor: 'rgba(46, 204, 113, 1)',
                    borderWidth: 1
                }
            ]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom' }
            },
            scales: {
                x: { beginAtZero: true }
            }
        }
    });
}

// --- UI Helpers ---
function showToast(message) {
    if (!toastContainer) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    toastContainer.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}
