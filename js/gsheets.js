/**
 * Nippo Web - Google Sheets Sync Logic
 */

const SYNC_CONFIG = {
    enabled: true,
    scriptUrl: 'https://script.google.com/macros/s/AKfycbxuFwDe9IVD_ZMgVQMnpKjHLgoI8ui5qRnRW-VqSCnsx8B8HPUWbiE3gT-8_RPSMxNQgQ/exec'
};

const SHEET_KEYS = [
    'id',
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

const SHEET_HEADER_MAP = {
    ID: 'id',
    id: 'id',
    日付: 'date',
    date: 'date',
    作業者: 'worker',
    worker: 'worker',
    プロジェクト名: 'project',
    project: 'project',
    作業内容: 'content',
    content: 'content',
    予想工数: 'est',
    est: 'est',
    実績工数: 'act',
    act: 'act',
    進捗: 'progress',
    progress: 'progress',
    備考: 'remarks',
    remarks: 'remarks',
    '進捗（日付単位）': 'dailyProgress',
    日付進捗: 'dailyProgress',
    dailyProgress: 'dailyProgress',
    daily_progress: 'dailyProgress',
    所感: 'impression',
    impression: 'impression',
    連絡事項: 'contact',
    contact: 'contact',
    WBS: 'wbs',
    wbs: 'wbs'
};

async function syncToGSheets(data) {
    if (!SYNC_CONFIG.enabled || !SYNC_CONFIG.scriptUrl) return;
    const payload = buildSyncPayload(data);

    try {
        await fetch(SYNC_CONFIG.scriptUrl, {
            method: 'POST',
            body: JSON.stringify(payload),
            mode: 'no-cors'
        });
        console.log('Synced to Google Sheets (no-cors)');
    } catch (error) {
        console.error('Sync failed:', error);
    }
}

async function syncDeleteToGSheets(id) {
    if (!SYNC_CONFIG.enabled || !SYNC_CONFIG.scriptUrl || !id) return;

    try {
        await fetch(SYNC_CONFIG.scriptUrl, {
            method: 'POST',
            body: JSON.stringify({
                _action: 'delete',
                id
            }),
            mode: 'no-cors'
        });
        console.log('Delete synced to Google Sheets (no-cors):', id);
    } catch (error) {
        console.error('Delete sync failed:', error);
    }
}

function buildSyncPayload(data) {
    const entry = normalizeEntry({
        ...data,
        dailyProgress: data?.dailyProgress || data?.daily_progress || ''
    });

    return {
        _action: 'upsert',
        id: entry.id || '',
        date: entry.date || '',
        worker: entry.worker || '',
        project: entry.project || '',
        content: entry.content || '',
        est: entry.est || 0,
        act: entry.act || 0,
        progress: entry.progress || '',
        remarks: entry.remarks || '',
        dailyProgress: entry.dailyProgress || '',
        daily_progress: entry.dailyProgress || '',
        impression: entry.impression || '',
        contact: entry.contact || '',
        wbs: entry.wbs || ''
    };
}

async function loadFromGSheets() {
    if (!SYNC_CONFIG.enabled || !SYNC_CONFIG.scriptUrl) {
        return null;
    }

    try {
        const response = await fetch(SYNC_CONFIG.scriptUrl);
        if (!response.ok) {
            return null;
        }

        const rawData = await response.json();
        if (!Array.isArray(rawData)) {
            return null;
        }

        if (rawData.length === 0) {
            return [];
        }

        if (Array.isArray(rawData[0])) {
            return dedupeRowsById(parseArrayRows(rawData));
        }

        return dedupeRowsById(parseObjectRows(rawData));
    } catch (error) {
        console.error('Critical load failure in gsheets.js:', error);
        return null;
    }
}

function parseArrayRows(rawData) {
    const firstRow = rawData[0] || [];
    const firstCol = String(firstRow[0] ?? '').toLowerCase();
    const secondCol = String(firstRow[1] ?? '').toLowerCase();
    const hasHeader = firstRow[0] === 'ID' || firstRow[1] === '日付' || firstCol === 'id' || secondCol === 'date';
    const dataRows = hasHeader ? rawData.slice(1) : rawData;

    return dataRows.map((row, index) => {
        const entry = {};

        if (row.length === 8) {
            // Legacy format without id
            const legacyKeys = ['date', 'worker', 'project', 'content', 'est', 'act', 'progress', 'remarks'];
            entry.id = `legacy-${index}`;
            legacyKeys.forEach((key, i) => {
                entry[key] = row[i] ?? '';
            });
            return normalizeEntry(entry);
        }

        SHEET_KEYS.forEach((key, i) => {
            entry[key] = row[i] ?? '';
        });

        if (!entry.id) {
            entry.id = `legacy-${index}`;
        }

        return normalizeEntry(entry);
    });
}

function parseObjectRows(rawData) {
    return rawData.map((row, index) => {
        const entry = {};

        Object.entries(row).forEach(([k, v]) => {
            const mappedKey = SHEET_HEADER_MAP[k];
            if (mappedKey) {
                entry[mappedKey] = v;
            }
        });

        if (!Object.keys(entry).length) {
            const keys = Object.keys(row);
            if (keys.length === 8) {
                const legacyKeys = ['date', 'worker', 'project', 'content', 'est', 'act', 'progress', 'remarks'];
                entry.id = `legacy-${index}`;
                legacyKeys.forEach((key, i) => {
                    entry[key] = row[keys[i]] ?? '';
                });
            } else {
                SHEET_KEYS.forEach((key, i) => {
                    entry[key] = row[keys[i]] ?? '';
                });
            }
        }

        if (!entry.id) {
            entry.id = `legacy-${index}`;
        }

        return normalizeEntry(entry);
    });
}

function normalizeEntry(entry) {
    const normalized = { ...entry };

    if (normalized.date) {
        try {
            const d = new Date(normalized.date);
            if (!Number.isNaN(d.getTime())) {
                const y = d.getFullYear();
                const m = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                normalized.date = `${y}-${m}-${day}`;
            }
        } catch (e) {
            // noop
        }
    }

    normalized.est = parseFloat(normalized.est) || 0;
    normalized.act = parseFloat(normalized.act) || 0;
    normalized.dailyProgress = normalized.dailyProgress || normalized.daily_progress || '';
    normalized.impression = normalized.impression || '';
    normalized.contact = normalized.contact || '';
    normalized.wbs = normalized.wbs || '';
    normalized.remarks = normalized.remarks || '';
    normalized.progress = normalized.progress || '';

    return normalized;
}

function dedupeRowsById(rows) {
    const latestById = new Map();
    const noIdRows = [];

    rows.forEach((row, index) => {
        const normalized = normalizeEntry(row);
        if (normalized.id) {
            latestById.set(normalized.id, { row: normalized, index });
        } else {
            noIdRows.push({ row: normalized, index });
        }
    });

    return [
        ...noIdRows,
        ...Array.from(latestById.values())
    ]
        .sort((a, b) => a.index - b.index)
        .map(item => item.row);
}
