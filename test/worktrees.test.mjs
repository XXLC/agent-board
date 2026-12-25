import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseGitdirRepo, resolveOrcaWorktree } from '../lib/worktrees.mjs';
import { projectCatalog, projectResolver, resolveCrossProject, resolveProject, slugOf } from '../lib/projects.mjs';

async function temporaryRoot(t) {
  const cache = path.resolve('.cache');
  await mkdir(cache, { recursive: true });
  const root = await mkdtemp(path.join(cache, 'worktree-tổng-hợp-'));
  t.after(async () => {
    assert.ok(root.startsWith(cache + path.sep));
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

const slash = value => value.replace(/\\/g, '/');

test('1. Cwd Codex, agy và Codewhale ở worktree còn trên đĩa gộp về project DuAnA', async t => {
  const tmp = await temporaryRoot(t);
  const repoA = path.join(tmp, 'DuAnA');
  const worktree = path.join(tmp, 'orca', 'workspaces', 'DuAnA', 'nhanh-1');
  const subDir = path.join(worktree, 'src', 'con');
  await mkdir(repoA, { recursive: true });
  await mkdir(subDir, { recursive: true });
  await writeFile(path.join(worktree, '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/nhanh-1\n`);

  const options = { home: tmp };
  const catalog = projectCatalog([
    { source: 'claude', projectKey: slugOf(repoA), cwds: [slash(repoA)] },
  ], options);
  const resolve = projectResolver(catalog, options);

  const codex = resolve({ source: 'codex-rollout', lane: 'Codex', project: worktree });
  assert.equal(codex.projectKey, slugOf(repoA));
  assert.equal(codex.projectLabel, 'DuAnA');
  assert.equal(codex.outsideClaude, false);

  const agy = resolve({ source: 'agy-db', lane: 'Argon', workspace: slash(subDir).toUpperCase() });
  assert.equal(agy.projectKey, slugOf(repoA));
  assert.equal(agy.projectLabel, 'DuAnA');

  const cw = resolve({ source: 'codewhale-session', lane: 'DeepSeek', workspace: worktree });
  assert.equal(cw.projectKey, slugOf(repoA));
  assert.equal(cw.projectLabel, 'DuAnA');

  // Thử tiêm trực tiếp workspacesRoot và đường dẫn dùng dấu gạch chéo ngược.
  const wsDirect = projectResolver(catalog, { workspacesRoot: path.join(tmp, 'orca', 'workspaces') });
  assert.equal(wsDirect({ source: 'codex-rollout', project: worktree.replace(/\//g, '\\') }).projectKey, slugOf(repoA));

  // Repo chưa có dự án Claude vẫn gộp về dự án ngoài Claude của repo gốc thay vì tách theo worktree.
  const outsideResolve = projectResolver([], options);
  const outside = outsideResolve({ source: 'codex-rollout', lane: 'Codex', project: worktree });
  assert.equal(outside.outsideClaude, true);
  assert.equal(outside.projectLabel, 'DuAnA');
  assert.equal(outside.projectPath, slash(repoA));
  assert.equal(outside.projectKey, 'ngoài-claude:' + slash(repoA).toLowerCase());
});

test('2. Phiên Claude có slug riêng ở worktree gộp về project repo chính và giữ cwd gốc', async t => {
  const tmp = await temporaryRoot(t);
  const repoA = path.join(tmp, 'DuAnA');
  const worktree = path.join(tmp, 'orca', 'workspaces', 'DuAnA', 'nhanh-1');
  await mkdir(repoA, { recursive: true });
  await mkdir(worktree, { recursive: true });
  await writeFile(path.join(worktree, '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/nhanh-1\n`);

  const mainKey = slugOf(repoA);
  const wtKey = slugOf(worktree);
  assert.notEqual(mainKey, wtKey);

  const options = { home: tmp };
  const catalog = projectCatalog([
    { source: 'claude', projectKey: mainKey, cwds: [slash(repoA)] },
    { source: 'claude', projectKey: wtKey, cwds: [slash(worktree)] },
  ], options);

  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].projectKey, mainKey);
  assert.equal(catalog[0].projectLabel, 'DuAnA');

  const resolve = projectResolver(catalog, options);
  const claudeRun = { source: 'claude-session', projectKey: wtKey, project: slash(worktree), workspace: slash(worktree) };
  const merged = { ...claudeRun, ...resolve(claudeRun) };
  assert.equal(merged.projectKey, mainKey);
  assert.equal(merged.projectLabel, 'DuAnA');
  assert.equal(merged.project, slash(worktree));
  assert.equal(merged.workspace, slash(worktree));

  // Gọi trực tiếp resolveProject (không qua projectResolver) cũng tra được bí danh slug worktree.
  const direct = resolveProject({ projectKey: wtKey }, catalog);
  assert.equal(direct.projectKey, mainKey);
  assert.equal(direct.projectLabel, 'DuAnA');
});

test('3. Worktree đã xóa: gộp theo tên khi duy nhất, không gộp khi trùng tên lá hoặc không khớp', async t => {
  const tmp = await temporaryRoot(t);
  const options = { home: tmp };
  const deletedA = path.join(tmp, 'orca', 'workspaces', 'DuAnA', 'nhanh-cu');
  const deletedDup = path.join(tmp, 'orca', 'workspaces', 'DuAnTrung', 'nhanh-cu');
  const deletedUnknown = path.join(tmp, 'orca', 'workspaces', 'KhongTonTai', 'nhanh-cu');

  const catalog = projectCatalog([
    { source: 'claude', projectKey: 'd--DuAnA', cwds: ['D:/Nhom1/DuAnA'] },
    { source: 'claude', projectKey: 'd--Nhom1-DuAnTrung', cwds: ['D:/Nhom1/DuAnTrung'] },
    { source: 'claude', projectKey: 'd--Nhom2-DuAnTrung', cwds: ['D:/Nhom2/DuAnTrung'] },
    { source: 'claude', projectKey: slugOf(deletedA), cwds: [slash(deletedA)] },
  ], options);

  // Phiên Claude của worktree đã xóa có đúng 1 repo khớp tên lá -> gộp về d--DuAnA.
  assert.equal(catalog.some(p => p.projectKey === slugOf(deletedA)), false);
  const resolve = projectResolver(catalog, options);
  assert.equal(resolve({ projectKey: slugOf(deletedA) }).projectKey, 'd--DuAnA');

  // Cwd Codex/agy của worktree đã xóa khớp duy nhất (không phân biệt hoa thường) -> gộp.
  const uniqueHit = resolve({ source: 'codex-rollout', lane: 'Codex', project: path.join(tmp, 'orca', 'workspaces', 'duana', 'nhanh-xoa') });
  assert.equal(uniqueHit.projectKey, 'd--DuAnA');
  assert.equal(uniqueHit.outsideClaude, false);

  // Có 2 project cùng tên lá DuAnTrung -> không đoán, giữ (không rõ).
  const dupMiss = resolve({ source: 'agy-db', lane: 'Argon', workspace: deletedDup });
  assert.equal(dupMiss.projectKey, '(không rõ)');
  assert.equal(dupMiss.unknownReason, 'cwd không khớp thư mục nào');

  // Không có project nào khớp tên lá -> không đoán, giữ (không rõ).
  const noneMiss = resolve({ source: 'codex-rollout', lane: 'Codex', project: deletedUnknown });
  assert.equal(noneMiss.projectKey, '(không rõ)');
});

test('4. crossProject false giữa repo gốc và worktree của nó, true giữa hai repo khác nhau', async t => {
  const tmp = await temporaryRoot(t);
  const repoA = path.join(tmp, 'DuAnA');
  const repoB = path.join(tmp, 'DuAnB');
  const wtA1 = path.join(tmp, 'orca', 'workspaces', 'DuAnA', 'nhanh-1');
  const wtA2 = path.join(tmp, 'orca', 'workspaces', 'DuAnA', 'nhanh-2');
  const wtB1 = path.join(tmp, 'orca', 'workspaces', 'DuAnB', 'nhanh-1');
  for (const dir of [repoA, repoB, wtA1, wtA2, wtB1]) await mkdir(dir, { recursive: true });
  await writeFile(path.join(wtA1, '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/nhanh-1\n`);
  await writeFile(path.join(wtA2, '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/nhanh-2\n`);
  await writeFile(path.join(wtB1, '.git'), `gitdir: ${slash(repoB)}/.git/worktrees/nhanh-1\n`);

  const keyA = slugOf(repoA), keyB = slugOf(repoB), wtKeyA1 = slugOf(wtA1);
  const options = { home: tmp };
  const catalog = projectCatalog([
    { source: 'claude', projectKey: keyA, cwds: [slash(repoA)] },
    { source: 'claude', projectKey: keyB, cwds: [slash(repoB)] },
    { source: 'claude', projectKey: wtKeyA1, cwds: [slash(wtA1)] },
  ], options);
  const resolve = projectResolver(catalog, options);

  // Repo gốc -> worktree của chính nó (agy, codex, claude-tool -C): không phải chéo dự án.
  for (const run of [
    { projectKey: keyA, lane: 'Argon', source: 'agy-db', workspace: wtA1 },
    { projectKey: keyA, lane: 'Codex', source: 'codex-rollout', project: wtA1 },
    { projectKey: keyA, lane: 'Codex', source: 'claude-tool', project: wtA1, commandProject: wtA1 },
    // Worktree -> repo gốc và worktree -> worktree khác cùng repo.
    { projectKey: wtKeyA1, lane: 'Codex', source: 'codex-rollout', project: repoA },
    { projectKey: wtKeyA1, lane: 'Argon', source: 'agy-db', workspace: wtA2 },
  ]) {
    const cross = resolveCrossProject(run, resolve);
    assert.equal(cross.eligible, true);
    assert.equal(cross.crossProject, false);
    assert.equal('workProjectKey' in cross, false);
  }

  // Giữa hai repo khác nhau (kể cả qua worktree của repo kia): vẫn là crossProject true.
  const aToB = resolveCrossProject({ projectKey: keyA, lane: 'Argon', source: 'agy-db', workspace: wtB1 }, resolve);
  assert.equal(aToB.crossProject, true);
  assert.equal(aToB.workProjectKey, keyB);
  assert.equal(aToB.workProjectLabel, 'DuAnB');

  const wtAToB = resolveCrossProject({ projectKey: wtKeyA1, lane: 'Codex', source: 'codex-rollout', project: repoB }, resolve);
  assert.equal(wtAToB.crossProject, true);
  assert.equal(wtAToB.workProjectKey, keyB);
});

test('5. Allowlist và bảo mật: chỉ đọc .git hợp lệ dưới gốc Orca, từ chối liên kết/thư mục/>4096/gitdir xấu', async t => {
  const tmp = await temporaryRoot(t);
  const repoA = path.join(tmp, 'DuAnA');
  const wsRoot = path.join(tmp, 'orca', 'workspaces');
  await mkdir(repoA, { recursive: true });
  await mkdir(wsRoot, { recursive: true });

  const options = { home: tmp };
  const keyA = slugOf(repoA);
  const catalog = projectCatalog([{ source: 'claude', projectKey: keyA, cwds: [slash(repoA)] }], options);

  // 5a. .git ngoài gốc Orca (thư mục khác hoặc tiền tố giả workspaces2) KHÔNG bao giờ bị đọc.
  const outsideA = path.join(tmp, 'ngoai', 'DuAnA', 'nhanh-1');
  const fakeSibling = path.join(tmp, 'orca', 'workspaces2', 'DuAnA', 'nhanh-1');
  for (const dir of [outsideA, fakeSibling]) {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/nhanh-1\n`);
    assert.equal(resolveOrcaWorktree(dir, catalog, options), null);
    const resolved = resolveProject({ source: 'codex-rollout', project: dir }, catalog, options);
    assert.equal(resolved.outsideClaude, true);
    assert.notEqual(resolved.projectKey, keyA);
  }

  // 5b. .git nằm sâu quá 2 cấp dưới gốc workspaces không được đọc.
  const nestedWt = path.join(wsRoot, 'DuAnA', 'nhanh-khong-git');
  const nestedDeep = path.join(nestedWt, 'cap-3');
  await mkdir(nestedDeep, { recursive: true });
  await writeFile(path.join(nestedDeep, '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/cap-3\n`);
  assert.equal(resolveOrcaWorktree(nestedDeep, catalog, options), null);

  // 5c. .git là thư mục -> bỏ qua, giữ hành vi cũ (không rơi sang dự phòng theo tên).
  const dirGitWt = path.join(wsRoot, 'DuAnA', 'nhanh-thu-muc');
  await mkdir(path.join(dirGitWt, '.git'), { recursive: true });
  assert.equal(resolveOrcaWorktree(dirGitWt, catalog, options), null);
  assert.equal(resolveProject({ source: 'codex-rollout', project: dirGitWt }, catalog, options).outsideClaude, true);

  // 5d. Đường dẫn chứa liên kết (thư mục worktree, thư mục cha <repo>, hoặc chính .git là junction/symlink) bị chặn.
  const realTarget = path.join(tmp, 'dich-that');
  await mkdir(realTarget, { recursive: true });
  await writeFile(path.join(realTarget, '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/lien-ket\n`);
  const linkWt = path.join(wsRoot, 'DuAnA', 'nhanh-lien-ket');
  await symlink(realTarget, linkWt, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(resolveOrcaWorktree(linkWt, catalog, options), null);

  const realRepoGroup = path.join(tmp, 'nhom-that');
  await mkdir(path.join(realRepoGroup, 'nhanh-cha'), { recursive: true });
  await writeFile(path.join(realRepoGroup, 'nhanh-cha', '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/nhanh-cha\n`);
  const linkRepoGroup = path.join(wsRoot, 'DuAnChaLienKet');
  await symlink(realRepoGroup, linkRepoGroup, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(resolveOrcaWorktree(path.join(linkRepoGroup, 'nhanh-cha'), catalog, options), null);

  const gitJunctionWt = path.join(wsRoot, 'DuAnA', 'nhanh-git-junction');
  await mkdir(gitJunctionWt, { recursive: true });
  await symlink(realTarget, path.join(gitJunctionWt, '.git'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(resolveOrcaWorktree(gitJunctionWt, catalog, options), null);

  // Thử thêm liên kết tệp .git nếu hệ điều hành cho phép tạo symlink tệp không cần quyền quản trị.
  const fileLinkWt = path.join(wsRoot, 'DuAnA', 'nhanh-lien-ket-tep');
  await mkdir(fileLinkWt, { recursive: true });
  const realGitFile = path.join(tmp, 'git-that.txt');
  await writeFile(realGitFile, `gitdir: ${slash(repoA)}/.git/worktrees/lien-ket-tep\n`);
  try {
    await symlink(realGitFile, path.join(fileLinkWt, '.git'), 'file');
    assert.equal(resolveOrcaWorktree(fileLinkWt, catalog, options), null);
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes(error?.code)) throw error;
  }

  // 5e. .git vượt 4096 byte bị bỏ qua; đúng 4096 byte vẫn hợp lệ.
  const bigWt = path.join(wsRoot, 'DuAnA', 'nhanh-qua-lon');
  await mkdir(bigWt, { recursive: true });
  const validLine = `gitdir: ${slash(repoA)}/.git/worktrees/bien\n`;
  await writeFile(path.join(bigWt, '.git'), validLine + 'a'.repeat(4097 - Buffer.byteLength(validLine)));
  assert.equal(resolveOrcaWorktree(bigWt, catalog, options), null);

  const exactWt = path.join(wsRoot, 'DuAnA', 'nhanh-dung-4096');
  await mkdir(exactWt, { recursive: true });
  await writeFile(path.join(exactWt, '.git'), validLine + 'a'.repeat(4096 - Buffer.byteLength(validLine)));
  assert.equal(resolveOrcaWorktree(exactWt, catalog, options)?.repoPath, slash(repoA));

  // 5f. gitdir không khớp .../.git/worktrees/<tên> bị bỏ qua.
  for (const [name, content] of [
    ['nhanh-sai-1', `gitdir: ${slash(repoA)}/.git\n`],
    ['nhanh-sai-2', `gitdir: ${slash(repoA)}/.git/modules/con\n`],
    ['nhanh-sai-3', `gitdir: ${slash(repoA)}/.git/worktrees/a/b\n`],
    ['nhanh-sai-4', `khong-phai-gitdir: ${slash(repoA)}/.git/worktrees/a\n`],
    ['nhanh-sai-5', 'gitdir: //may-chu/chia-se/DuAnA/.git/worktrees/a\n'],
  ]) {
    const wt = path.join(wsRoot, 'DuAnA', name);
    await mkdir(wt, { recursive: true });
    await writeFile(path.join(wt, '.git'), content);
    assert.equal(resolveOrcaWorktree(wt, catalog, options), null, name);
  }

  // 5g. gitdir tương đối hợp lệ ra ngoài worktree -> chấp nhận; trỏ ngược vào trong worktree -> từ chối.
  const relOkWt = path.join(wsRoot, 'DuAnA', 'nhanh-tuong-doi');
  await mkdir(relOkWt, { recursive: true });
  await writeFile(path.join(relOkWt, '.git'), 'gitdir: ../../../../DuAnA/.git/worktrees/nhanh-tuong-doi\n');
  assert.equal(resolveOrcaWorktree(relOkWt, catalog, options)?.repoPath, slash(repoA));

  const relSelfWt = path.join(wsRoot, 'DuAnA', 'nhanh-tu-tro');
  await mkdir(relSelfWt, { recursive: true });
  await writeFile(path.join(relSelfWt, '.git'), 'gitdir: .git/worktrees/gia\n');
  assert.equal(resolveOrcaWorktree(relSelfWt, catalog, options), null);
  assert.equal(parseGitdirRepo('gitdir: ./thu-muc-con/.git/worktrees/gia', slash(relSelfWt)), '');
});

test('Bộ nhớ đệm worktree chỉ sống trong một projectResolver, không giữ kết quả qua lượt quét', async t => {
  const tmp = await temporaryRoot(t);
  const repoA = path.join(tmp, 'DuAnA');
  const worktree = path.join(tmp, 'orca', 'workspaces', 'DuAnA', 'nhanh-cache');
  await mkdir(repoA, { recursive: true });
  await mkdir(worktree, { recursive: true });
  await writeFile(path.join(worktree, '.git'), `gitdir: ${slash(repoA)}/.git/worktrees/nhanh-cache\n`);

  const options = { home: tmp };
  const keyA = slugOf(repoA);
  const catalog = projectCatalog([{ source: 'claude', projectKey: keyA, cwds: [slash(repoA)] }], options);

  const firstResolver = projectResolver(catalog, options);
  assert.equal(firstResolver({ source: 'codex-rollout', project: worktree }).projectKey, keyA);

  // Đổi nội dung .git sang không hợp lệ: resolver cũ vẫn dùng đệm trong cùng lượt dựng, resolver mới đọc lại đĩa.
  await writeFile(path.join(worktree, '.git'), 'gitdir: khong-hop-le\n');
  assert.equal(firstResolver({ source: 'codex-rollout', project: worktree }).projectKey, keyA);
  const secondResolver = projectResolver(catalog, options);
  assert.equal(secondResolver({ source: 'codex-rollout', project: worktree }).outsideClaude, true);
});
