export const LANE_LABELS = Object.freeze({
  Claude: 'Claude Code', Codex: 'Codex', Opus: 'Antigravity Claude', Argon: 'Gemini', DeepSeek: 'DeepSeek',
});

// Danh mục tên mã Gemini đã biết: chỉ dùng để đánh dấu model mới, không dùng để lọc.
export const KNOWN_GEMINI_FAMILIES = Object.freeze(['neon', 'carbon', 'argon', 'hydrogen', 'flash', 'pro', 'orchestrator']);
const capitalize = value => value ? `${value[0].toUpperCase()}${value.slice(1)}` : '';

export function modelLabel(rawModel) {
  const raw = typeof rawModel === 'string' ? rawModel : '';
  const label = { name: raw || 'Chưa rõ model', family: '', version: '', effort: '', raw };
  const suffix = raw.match(/-(low|medium|high|xhigh)$/);
  const base = suffix ? raw.slice(0, -suffix[0].length) : raw;
  let match = base.match(/^claude-(opus|sonnet|haiku)-(\d+(?:[-.]\d+)*)$/);
  if (match) {
    label.family = match[1]; label.version = match[2].replaceAll('-', '.');
    label.name = `${capitalize(match[1])} ${label.version}`;
    label.effort = suffix?.[1] || '';
  } else if ((match = raw.match(/^gemini-pro-orchestrator(?:-([a-z]+))?$/))) {
    label.family = 'orchestrator';
    label.name = `Gemini Orchestrator (${capitalize(match[1] || 'carbon')})`;
  } else if ((match = base.match(/^gemini-(\d+(?:[-.]\d+)*)-([a-z]+)(-lite|-tiered)?$/))) {
    label.family = match[2]; label.version = match[1].replaceAll('-', '.');
    const title = capitalize(match[2]);
    const variant = match[3] ? ` ${capitalize(match[3].slice(1))}` : '';
    label.name = match[2] === 'flash' || match[2] === 'pro'
      ? `Gemini ${label.version} ${title}${variant}`
      : `Gemini ${title}${variant}`;
    label.effort = suffix?.[1] || '';
  } else if (raw.startsWith('gpt-')) label.family = 'gpt';
  else if (raw.startsWith('deepseek-')) label.family = 'deepseek';
  return label;
}

export function isNewGeminiModel(rawModel) {
  const raw = typeof rawModel === 'string' ? rawModel : '';
  if (!/^gemini-/i.test(raw)) return false;
  const orchestrator = raw.match(/^gemini-pro-orchestrator(?:-([a-z]+))?$/);
  if (orchestrator) return Boolean(orchestrator[1] && !KNOWN_GEMINI_FAMILIES.includes(orchestrator[1]));
  const { family } = modelLabel(raw);
  return !family || !KNOWN_GEMINI_FAMILIES.includes(family);
}

export function newGeminiModels(rawIds) {
  const names = new Set();
  for (const raw of rawIds || []) {
    if (isNewGeminiModel(raw)) names.add(modelLabel(raw).name);
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'vi'));
}

export function newGeminiModelsText(rawIds) {
  const names = newGeminiModels(rawIds);
  return names.length ? `Model Gemini mới phát hiện: ${names.join(', ')}` : '';
}

// Làn agy gắn với hãng chứ không với một model: làn Gemini nhận mọi model gemini-*, làn Antigravity Claude nhận mọi model claude-*.
// Chỉ model của hãng khác mới bị ghi "model khác tên làn".
const LANE_PREFIXES = Object.freeze({ Argon: 'gemini-', Opus: 'claude-' });
export function modelFamilyLane(lane, label) {
  const key = lane === 'Argon' || lane === LANE_LABELS.Argon ? 'Argon' : lane === 'Opus' || lane === LANE_LABELS.Opus ? 'Opus' : '';
  const raw = String(label?.raw || '').toLowerCase();
  return { offLabel: Boolean(key && raw && !raw.startsWith(LANE_PREFIXES[key])) };
}

export function modelText(run, includeRaw = false) {
  const label = modelLabel(run.model);
  if (!label.raw && run.lane === 'Codex') return 'Chưa rõ model (lệnh không ghi -m, chưa ghép rollout)';
  if (!label.raw && run.lane === 'DeepSeek') return 'Chưa rõ model (lệnh không ghi -m, chưa ghép phiên)';
  const effort = run.effort || label.effort;
  return label.name + (effort ? ` · ${effort}` : '') + (includeRaw && label.raw ? ` (${label.raw})` : '');
}

export function modelNote(run) {
  const label = modelLabel(run?.model);
  const notes = [];
  if (modelFamilyLane(run?.lane, label).offLabel) notes.push('model khác tên làn');
  if (isNewGeminiModel(label.raw)) notes.push('model mới (chưa có trong danh mục)');
  return notes.join(' · ');
}

export function countModels(runs) {
  const counts = new Map();
  for (const run of runs) {
    const name = modelLabel(run.model).name;
    counts.set(name, (counts.get(name) || 0) + (run.count ?? 1));
  }
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
}

// Phiên bản mới nhất của mỗi họ model trong danh sách id thô (Opus 5.5 thắng Opus 4.8, Sonnet 5.5 thắng Sonnet 5).
// Dùng để chỉ liệt kê "số 0" cho model hiện hành, tránh làm rối bằng các model cũ đã ngừng dùng.
export function latestPerFamily(rawIds) {
  const parts = value => String(value || '').split('.').map(Number).filter(Number.isFinite);
  const newer = (a, b) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff) return diff > 0;
    }
    return false;
  };
  const best = new Map();
  for (const raw of rawIds || []) {
    if (!raw) continue;
    const { family, version } = modelLabel(raw);
    const key = family && version ? family : raw, current = best.get(key), candidate = parts(version);
    if (!current || newer(candidate, current.parts)) best.set(key, { raw, parts: candidate });
  }
  return [...best.values()].map(item => item.raw);
}

export function modelSummary(runs, unit = '') {
  return countModels(runs).map(({ name, count }) => `${name} x ${count}${unit ? ` ${unit}` : ''}`).join(' · ');
}

export function modelPrefix(raw) {
  const label = modelLabel(raw);
  const prefix = { sonnet: 'S', opus: 'O', haiku: 'H' }[label.family];
  return prefix ? `${prefix} ${label.version}` : label.name;
}

export const CROSS_PROJECT_LEGEND = 'Mũi tên nhỏ = giao chéo sang dự án khác';
export const CROSS_PROJECT_LINK_LEGEND = 'Nét cong đứt = lần giao chéo sang dự án khác';
export const CROSS_FILTER_OPTIONS = Object.freeze([
  { value: '', label: 'Tất cả' },
  { value: 'cross', label: 'Chỉ giao chéo' },
  { value: 'same', label: 'Không giao chéo' },
]);

// Đường dẫn Windows hiển thị bằng dấu gạch chéo ngược, đồng nhất với "Thư mục dự án" ở panel chi tiết.
function displayPath(value) {
  const text = String(value || '');
  return /^[A-Za-z]:[\\/]/.test(text) ? text.replace(/\//g, '\\') : text;
}

export function workProjectDisplay(run) {
  if (!run?.crossProject || !run.workProjectLabel) return '';
  return `${run.workProjectLabel}${run.workProjectOutsideClaude ? ' (ngoài Claude)' : ''}`;
}

export function crossProjectLabel(run) {
  if (!run?.crossProject) return '';
  const from = run.projectLabel || run.projectKey || 'Không rõ dự án';
  const to = workProjectDisplay(run);
  return to ? `Giao từ ${from}, làm việc ở ${to}` : '';
}

export function crossProjectCardText(run) {
  if (!run?.crossProject) return run?.projectLabel || '';
  const from = run.projectLabel || run.projectKey || 'Không rõ dự án';
  const to = workProjectDisplay(run);
  return `${from} → ${to}`;
}

export function crossProjectCardTitle(run) {
  if (!run?.crossProject) return run?.unknownReason || run?.projectLabel || '';
  return `${crossProjectLabel(run)}${run.workProjectPath ? ` (${displayPath(run.workProjectPath)})` : ''}`;
}

export function crossProjectDetailText(run) {
  if (!run?.crossProject) return '';
  const from = run.projectLabel || run.projectKey || 'Không rõ dự án';
  const to = workProjectDisplay(run);
  const pathSuffix = run.workProjectPath ? ` (${displayPath(run.workProjectPath)})` : '';
  return `Phiên Claude ở dự án ${from} giao việc cho ${modelText(run)} làm việc ở dự án ${to}${pathSuffix}`;
}

export function crossProjectBarText(run) {
  if (!run?.crossProject) return '';
  return `giao chéo sang dự án ${workProjectDisplay(run)}`;
}

export function crossProjectLeafText(run) {
  if (!run?.crossProject) return '';
  return `giao chéo: làm việc ở dự án ${workProjectDisplay(run)}`;
}

export function crossProjectLinkText(run) {
  if (!run?.crossProject) return '';
  return `giao chéo: ${crossProjectCardText(run)}`;
}

export function crossProjectActiveText(run) {
  if (!run?.crossProject) return '';
  return `đang hiện đường nối sang dự án ${workProjectDisplay(run)}`;
}

export function isBrowserFullscreen(win, scr, displayModeFullscreen = false) {
  if (displayModeFullscreen) return true;
  const iw = Number(win?.innerWidth), ih = Number(win?.innerHeight);
  const sw = Number(scr?.width), sh = Number(scr?.height);
  if (!Number.isFinite(iw) || !Number.isFinite(ih) || !Number.isFinite(sw) || !Number.isFinite(sh)) return false;
  if (iw <= 0 || ih <= 0 || sw <= 0 || sh <= 0) return false;
  return Math.abs(iw - sw) <= 2 && Math.abs(ih - sh) <= 2;
}

export function crossProjectNodeText(count) {
  return count > 0 ? `${count} lần giao chéo sang dự án khác` : '';
}

export function crossProjectFooterText(stats) {
  if (!stats || typeof stats !== 'object') return '';
  const count = stats.count ?? stats.cross ?? stats.crossProject;
  const total = stats.total ?? stats.eligible ?? stats.crossProjectTotal;
  if (count == null || total == null) return '';
  return `Giao chéo dự án: ${count}/${total} lần giao`;
}

export function matchesCrossFilter(run, filterValue = '') {
  const value = String(filterValue || '').trim();
  if (!value || value === 'all' || value === 'Tất cả') return true;
  if (value === 'cross' || value === 'only' || value === 'true' || value === 'Chỉ giao chéo') return Boolean(run?.crossProject);
  if (value === 'same' || value === 'none' || value === 'false' || value === 'Không giao chéo') return !run?.crossProject;
  return true;
}
