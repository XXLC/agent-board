import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AgySource } from '../lib/agy.mjs';
import { ROOTS, Scanner } from '../lib/scanner.mjs';

const execFileAsync = promisify(execFile);

const base = 1_793_577_600_000;
function integer(value) {
  const out = [];
  do { out.push(value % 128 | (value >= 128 ? 128 : 0)); value = Math.floor(value / 128); } while (value);
  return Buffer.from(out);
}
const field = (value, tag = 10) => {
  const bytes = Buffer.from(value);
  return Buffer.concat([Buffer.from([tag]), integer(bytes.length), bytes]);
};
const timestamp = time => Buffer.concat([Buffer.from([8]), integer(Math.floor(time / 1000))]);

async function temporary(t) {
  const root = path.resolve('.cache');
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(path.join(root, 'agy-orca-tổng-hợp-'));
  t.after(async () => { assert.ok(dir.startsWith(root + path.sep)); await rm(dir, { recursive: true }); });
  return dir;
}

function database(file, options = {}) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE trajectory_meta (trajectory_id TEXT);
    CREATE TABLE gen_metadata (idx INTEGER, data BLOB, size INTEGER);
    CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, status INTEGER, metadata BLOB, step_payload BLOB);`);
  db.prepare('INSERT INTO trajectory_meta VALUES (?)').run(options.id || path.basename(file, '.db'));
  if (options.workspace) {
    db.exec('CREATE TABLE trajectory_metadata_blob (data BLOB)');
    db.prepare('INSERT INTO trajectory_metadata_blob VALUES (?)').run(field(field(options.workspace)));
  }
  const model = options.model ?? 'claude-opus-5-5-high';
  const data = field(model);
  db.prepare('INSERT INTO gen_metadata VALUES (?, ?, ?)').run(0, data, data.length);
  const steps = options.steps || [
    { time: base, type: 14, status: 3, text: options.prompt || 'Kiểm tra phiên tổng hợp' },
    { time: base + 30_000, type: 15, status: options.status ?? 3 },
  ];
  const insert = db.prepare('INSERT INTO steps VALUES (?, ?, ?, ?, ?)');
  steps.forEach((step, i) => insert.run(i, step.type, step.status, field(timestamp(step.time)), field(step.text || '')));
  db.close();
}

test('Đọc đồng thời gốc agy chuẩn và gốc Orca; giữ đúng lane, model, workspace, trạng thái chạy và cache', async t => {
  const dir = await temporary(t);
  const claude = path.join(dir, 'claude'), codex = path.join(dir, 'codex');
  const agy = path.join(dir, 'agy'), primary = path.join(agy, 'conversations');
  const agyOrca = path.join(dir, 'orca', 'agy-sessions');
  const orcaConv = path.join(agyOrca, 'phiên-orca-1', 'conversations');
  await Promise.all([claude, codex, primary, orcaConv].map(p => mkdir(p, { recursive: true })));

  const workspace = 'D:/Workspace/DuAnA';
  const slug = 'd--Workspace-DuAnA';
  await mkdir(path.join(claude, slug));
  await writeFile(path.join(claude, slug, 'phiên.jsonl'), JSON.stringify({
    type: 'user', cwd: workspace, timestamp: new Date(base).toISOString(), message: { content: 'Dữ liệu tổng hợp' },
  }) + '\n');

  database(path.join(primary, 'chuẩn.db'), { id: 'id-chuẩn', model: 'claude-opus-5-5-high' });
  const orcaFile = path.join(orcaConv, 'orca.db');
  database(orcaFile, {
    id: 'id-orca', model: 'gemini-4-neon-medium', workspace,
    status: 2, prompt: 'Kiểm tra phiên Orca tổng hợp',
  });
  const before = await readFile(orcaFile), info = await stat(orcaFile);

  const scanner = new Scanner({ claude, codex, agy, agyOrca });
  t.after(() => scanner.stop());
  await scanner.refresh(true);

  const runsNow = scanner.runs(Date.now());
  const stdRun = runsNow.find(r => r.id === 'agy:id-chuẩn');
  const orcaRun = runsNow.find(r => r.id === 'agy:id-orca');
  assert.ok(stdRun, 'Phải có run từ gốc agy chuẩn');
  assert.ok(orcaRun, 'Phải có run từ gốc Orca');
  assert.equal(orcaRun.lane, 'Argon');
  assert.equal(orcaRun.model, 'gemini-4-neon-medium');
  assert.equal(orcaRun.source, 'agy-db');
  assert.equal(orcaRun.workspace, workspace);
  assert.equal(orcaRun.projectKey, slug);
  assert.equal(orcaRun.running, true);
  assert.equal(orcaRun.end, null);
  assert.equal(orcaRun.prompt, 'Kiểm tra phiên Orca tổng hợp');

  const runsLater = scanner.runs(Date.now() + 91_000);
  const orcaLater = runsLater.find(r => r.id === 'agy:id-orca');
  assert.equal(orcaLater.running, false);
  assert.equal(orcaLater.end, base + 30_000);

  // Chỉ đọc: không làm đổi nội dung hay mtime tệp Orca; lượt sau dùng lại cache.
  assert.deepEqual(await readFile(orcaFile), before);
  assert.equal((await stat(orcaFile)).mtimeMs, info.mtimeMs);
  assert.equal(scanner.scan.agy.errors, 0);
  assert.equal(scanner.scan.agy.conversationsRead, 2);
  assert.equal(scanner.scan.agy.parsedFiles, 2);
  await scanner.refresh();
  assert.equal(scanner.scan.agy.parsedFiles, 0);
});

test('Gốc Orca thiếu không gây lỗi và không xóa cache gốc chuẩn; gốc chuẩn lỗi vẫn giữ errors = 1', async t => {
  const dir = await temporary(t);
  const primary = path.join(dir, 'chuẩn');
  await mkdir(primary, { recursive: true });
  database(path.join(primary, 'một.db'), { id: 'id-một' });
  const missingOrca = path.join(dir, 'không-tồn-tại');

  const source = new AgySource(primary, missingOrca);
  t.after(() => source.stop());
  await source.refresh();
  assert.equal(source.statistics.errors, 0);
  assert.equal(source.statistics.conversationsRead, 1);
  assert.equal(source.statistics.parsedFiles, 1);
  const expectedRuns = source.runs(base + 86_400_000);

  // Lượt hai khi gốc phụ vẫn thiếu: giữ nguyên cache gốc chuẩn, không đọc lại.
  await source.refresh();
  assert.equal(source.statistics.errors, 0);
  assert.equal(source.statistics.parsedFiles, 0);
  assert.equal(source.statistics.conversationsRead, 1);

  // So khớp từng trường với nguồn chỉ có một gốc chuẩn (cổng hồi quy).
  const single = new AgySource(primary);
  t.after(() => single.stop());
  await single.refresh();
  assert.deepEqual(expectedRuns, single.runs(base + 86_400_000));

  // Gốc chuẩn không tồn tại và gốc phụ rỗng: giữ nguyên hành vi errors = 1.
  const broken = new AgySource(path.join(dir, 'chuẩn-thiếu'), '');
  t.after(() => broken.stop());
  await broken.refresh();
  assert.equal(broken.statistics.errors, 1);
  assert.deepEqual(broken.runs(), []);
});

test('Trùng trajectory_id giữa hai gốc chỉ giữ một run theo mtime mới hơn và tự phục hồi khi xóa bản mới', async t => {
  const dir = await temporary(t);
  const primary = path.join(dir, 'chuẩn');
  const orcaRoot = path.join(dir, 'orca-sessions');
  const orcaConv = path.join(orcaRoot, 'phiên-1', 'conversations');
  await Promise.all([mkdir(primary, { recursive: true }), mkdir(orcaConv, { recursive: true })]);

  const primaryFile = path.join(primary, 'trùng.db');
  const orcaFile = path.join(orcaConv, 'trùng.db');
  database(primaryFile, { id: 'id-trùng', model: 'claude-opus-5-5-high', prompt: 'Bản gốc chuẩn cũ hơn' });
  database(orcaFile, { id: 'id-trùng', model: 'claude-sonnet-5-5-high', prompt: 'Bản Orca mới hơn' });

  const tOld = new Date(base + 120_000);
  const tNew = new Date(base + 240_000);
  await utimes(primaryFile, tOld, tOld);
  await utimes(orcaFile, tNew, tNew);

  const source = new AgySource(primary, orcaRoot);
  t.after(() => source.stop());
  await source.refresh();
  let runs = source.runs(base + 86_400_000);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].id, 'agy:id-trùng');
  assert.equal(runs[0].model, 'claude-sonnet-5-5-high');
  assert.equal(runs[0].prompt, 'Bản Orca mới hơn');

  // Chiều ngược lại: gốc chuẩn có mtime mới hơn thì chọn gốc chuẩn.
  const tNewer = new Date(base + 360_000);
  await utimes(primaryFile, tNewer, tNewer);
  await source.refresh();
  runs = source.runs(base + 86_400_000);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].model, 'claude-opus-5-5-high');
  assert.equal(runs[0].prompt, 'Bản gốc chuẩn cũ hơn');

  // Xóa bản ở gốc chuẩn: bản ở Orca còn trong cache lập tức lên thay mà không cần đọc lại.
  await rm(primaryFile);
  await source.refresh();
  assert.equal(source.statistics.parsedFiles, 0);
  runs = source.runs(base + 86_400_000);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].model, 'claude-sonnet-5-5-high');
});

test('Bỏ qua tệp lạ, conversation_summaries.db, thư mục cấm, lồng sâu hơn một cấp và obsolete/legacy dưới gốc Orca', async t => {
  const dir = await temporary(t);
  const primary = path.join(dir, 'chuẩn');
  const orcaRoot = path.join(dir, 'orca-sessions');
  const goodConv = path.join(orcaRoot, 'nhánh-1', 'conversations');
  const deepConv = path.join(orcaRoot, 'nhánh-1', 'lồng', 'conversations');
  const nestedInConv = path.join(goodConv, 'con');
  const legacyConv = path.join(orcaRoot, 'legacy-phiên', 'conversations');
  const brainDir = path.join(orcaRoot, 'nhánh-1', 'brain');
  await Promise.all([primary, goodConv, deepConv, nestedInConv, legacyConv, brainDir]
    .map(p => mkdir(p, { recursive: true })));

  // Chỉ đúng một tệp hợp lệ.
  database(path.join(goodConv, 'hợp-lệ.db'), { id: 'id-hợp-lệ', model: 'gemini-4-carbon-medium' });

  // Các tệp lạ / cấm / sai cấp đều phải bị bỏ qua, không mở đọc và không gây lỗi.
  await writeFile(path.join(orcaRoot, 'conversation_summaries.db'), 'không phải sqlite');
  await writeFile(path.join(orcaRoot, 'agent-session-domain.db'), 'không phải sqlite');
  await writeFile(path.join(orcaRoot, 'nhánh-1', 'conversation_summaries.db'), 'không phải sqlite');
  await writeFile(path.join(goodConv, 'conversation_summaries.db'), 'không phải sqlite');
  await writeFile(path.join(goodConv, 'ghi-chú.txt'), 'văn bản');
  await writeFile(path.join(goodConv, 'bí-mật.enc'), 'nhị phân');
  await writeFile(path.join(goodConv, 'obsolete-cũ.db'), 'không phải sqlite');
  await writeFile(path.join(goodConv, 'legacy-cũ.db'), 'không phải sqlite');
  database(path.join(deepConv, 'lồng-sâu.db'), { id: 'id-lồng-sâu' });
  database(path.join(nestedInConv, 'con-trực-tiếp.db'), { id: 'id-con' });
  database(path.join(legacyConv, 'cũ.db'), { id: 'id-legacy' });
  database(path.join(brainDir, 'não.db'), { id: 'id-brain' });

  const source = new AgySource(primary, orcaRoot);
  t.after(() => source.stop());
  await source.refresh();

  assert.equal(source.statistics.errors, 0);
  assert.equal(source.statistics.totalFiles, 1);
  assert.equal(source.statistics.conversationsRead, 1);
  const runs = source.runs(base + 86_400_000);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].id, 'agy:id-hợp-lệ');
  assert.equal(runs[0].model, 'gemini-4-carbon-medium');
});

test('ROOTS.agyOrca suy từ biến APPDATA và là chuỗi rỗng nếu không có APPDATA', async () => {
  const expected = (process.env.APPDATA || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  assert.equal(ROOTS.agyOrca, expected ? `${expected}/orca/agy-sessions` : '');
  const env = { ...process.env };
  delete env.APPDATA;
  const { stdout } = await execFileAsync(process.execPath, [
    '--disable-warning=ExperimentalWarning',
    '--input-type=module',
    '-e',
    "import { ROOTS } from './lib/scanner.mjs'; console.log(JSON.stringify(ROOTS.agyOrca));",
  ], { env });
  assert.equal(stdout.trim(), '""');
});
