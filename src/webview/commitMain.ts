import type {
  CommitDoubleClickAction,
  CommitFromWebview,
  CommitHistoryItem,
  CommitRepoSummary,
  CommitToWebview,
  CommitViewPersistedState,
  LastCommitInfo,
  WorkingFileChange,
} from '../types';
import { fileIcon, folderIconPair } from './icons';

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

// ---------- DOM 引用 ----------
const repoSelectEl = must<HTMLSelectElement>('repo-select');
const branchBadgeEl = must<HTMLSpanElement>('branch-badge');
const changesPaneEl = must<HTMLElement>('changes-pane');
const commitPaneEl = must<HTMLElement>('commit-pane');
const splitterEl = must<HTMLDivElement>('h-splitter');
const chkAmendEl = must<HTMLInputElement>('chk-amend');
const amendTargetEl = must<HTMLSpanElement>('amend-target');
const selectedCountEl = must<HTMLSpanElement>('selected-count');
const inlineBannerEl = must<HTMLDivElement>('inline-banner');
const commitMsgEl = must<HTMLTextAreaElement>('commit-msg');
const btnRefresh = must<HTMLButtonElement>('btn-refresh');
const btnRollback = must<HTMLButtonElement>('btn-rollback');
const btnDiff = must<HTMLButtonElement>('btn-diff');
const btnStash = must<HTMLButtonElement>('btn-stash');
const btnViewOpts = must<HTMLButtonElement>('btn-view-opts');
const btnExpand = must<HTMLButtonElement>('btn-expand');
const btnCollapse = must<HTMLButtonElement>('btn-collapse');
const btnHistory = must<HTMLButtonElement>('btn-history');
const btnCommit = must<HTMLButtonElement>('btn-commit');
const btnCommitPush = must<HTMLButtonElement>('btn-commit-push');
const btnOptions = must<HTMLButtonElement>('btn-options');

const viewOptsPopover = must<HTMLDivElement>('view-opts-popover');
const historyPopover = must<HTMLDivElement>('history-popover');
const historyListEl = must<HTMLDivElement>('history-list');
const optionsPopover = must<HTMLDivElement>('options-popover');

const optGroupDir = must<HTMLInputElement>('opt-group-dir');
const optSingleDiff = must<HTMLInputElement>('opt-single-diff');
const optDblDiff = must<HTMLInputElement>('opt-dbl-diff');
const optDblSource = must<HTMLInputElement>('opt-dbl-source');
const optCheckAll = must<HTMLButtonElement>('opt-check-all');
const optUncheckAll = must<HTMLButtonElement>('opt-uncheck-all');

const optAuthor = must<HTMLInputElement>('opt-author');
const optSignoff = must<HTMLInputElement>('opt-signoff');
const optRunHooks = must<HTMLInputElement>('opt-run-hooks');
const optClearMsg = must<HTMLInputElement>('opt-clear-msg');

// ---------- 视图状态 ----------
let repos: Array<{ root: string; name: string }> = [];
let repo: CommitRepoSummary | null = null;
let changes: WorkingFileChange[] = [];
let lastCommit: LastCommitInfo | null = null;
let busy = false;
let selectedFilePath = '';
let savedDraftBeforeAmend = '';
let contextMenu: HTMLDivElement | null = null;
let bannerTimer: ReturnType<typeof setTimeout> | undefined;
let syncTimer: ReturnType<typeof setTimeout> | undefined;

/** 折叠状态：默认展开 Changes；Unversioned Files 仅在无 tracked changes 时默认展开 */
const collapsedGroups = new Set<string>(['unversioned']);
const collapsedDirs = new Set<string>();
let hasReceivedInitialState = false;

let persisted: CommitViewPersistedState = {
  message: '',
  amend: false,
  signoff: false,
  author: '',
  runHooks: true,
  clearAfterCommit: true,
  groupByDirectory: false,
  singleClickDiff: true,
  doubleClickAction: 'diff',
  uncheckedChanges: [],
  checkedUnversioned: [],
};

// ---------- 初始化事件 ----------
setupHorizontalSplitter();
bindToolbarEvents();
bindCommitEvents();
bindPopoverEvents();
post({ type: 'ready' });

// ========== 扩展消息处理 ==========

window.addEventListener('message', (ev: MessageEvent) => {
  const msg = ev.data as CommitToWebview;

  switch (msg.type) {
    case 'state': {
      repos = msg.repos;
      repo = msg.repo;
      changes = msg.changes;
      lastCommit = msg.lastCommit;
      persisted = { ...msg.persisted };

      // 首次加载时如果 Changes 为空但有未跟踪文件，自动展开 Unversioned Files 方便直接勾选
      if (!hasReceivedInitialState) {
        hasReceivedInitialState = true;
        const hasTracked = changes.some((c) => !c.unversioned);
        const hasUnversioned = changes.some((c) => c.unversioned);
        if (!hasTracked && hasUnversioned) {
          collapsedGroups.delete('unversioned');
        }
      }

      if (selectedFilePath && !changes.some((c) => c.path === selectedFilePath)) {
        selectedFilePath = '';
      }

      applyPersistedToControls();
      renderHeader();
      renderChangesTree();
      updateActionState();
      break;
    }

    case 'history':
      renderHistoryList(msg.items);
      break;

    case 'busy':
      busy = msg.busy;
      if (msg.busy && msg.label) {
        showBanner('info', msg.label, false);
      }
      updateActionState();
      break;

    case 'commitResult':
      busy = false;
      if (msg.ok) {
        if (msg.clearMessage) {
          commitMsgEl.value = '';
          persisted.message = '';
          savedDraftBeforeAmend = '';
        }
        if (persisted.amend) {
          persisted.amend = false;
          chkAmendEl.checked = false;
        }
        scheduleSyncState(true);
        showBanner('info', msg.message, true);
      } else {
        showBanner('error', msg.message, false);
      }
      updateActionState();
      break;

    case 'selectFile': {
      selectedFilePath = msg.file;
      highlightSelectedRow();
      const row = Array.from(changesPaneEl.querySelectorAll<HTMLElement>('.cg-file')).find(
        (el) => el.dataset.path === msg.file,
      );
      if (row) {
        row.scrollIntoView({ block: 'nearest' });
      }
      updateActionState();
      break;
    }

    case 'notice':
      showBanner(msg.kind, msg.text, msg.kind === 'info');
      break;
  }
});

// ========== 状态同步与勾选计算 ==========

function isChecked(item: WorkingFileChange): boolean {
  if (item.unversioned) {
    return persisted.checkedUnversioned.includes(item.path);
  }
  return !persisted.uncheckedChanges.includes(item.path);
}

function setChecked(item: WorkingFileChange, checked: boolean): void {
  if (item.unversioned) {
    const set = new Set(persisted.checkedUnversioned);
    if (checked) set.add(item.path);
    else set.delete(item.path);
    persisted.checkedUnversioned = Array.from(set);
  } else {
    const set = new Set(persisted.uncheckedChanges);
    if (checked) set.delete(item.path);
    else set.add(item.path);
    persisted.uncheckedChanges = Array.from(set);
  }
}

function setManyChecked(items: WorkingFileChange[], checked: boolean): void {
  for (const item of items) setChecked(item, checked);
  scheduleSyncState(true);
  renderChangesTree();
  updateActionState();
}

function checkedChanges(): WorkingFileChange[] {
  return changes.filter(isChecked);
}

function scheduleSyncState(immediate = false): void {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = undefined;
  }
  const send = (): void => {
    post({ type: 'syncState', state: { ...persisted } });
  };
  if (immediate) {
    send();
  } else {
    syncTimer = setTimeout(send, 200);
  }
}

function applyPersistedToControls(): void {
  if (document.activeElement !== commitMsgEl && commitMsgEl.value !== persisted.message) {
    commitMsgEl.value = persisted.message;
  }
  chkAmendEl.checked = persisted.amend && Boolean(repo?.hasHead);
  chkAmendEl.disabled = !repo?.hasHead;

  optGroupDir.checked = persisted.groupByDirectory;
  optSingleDiff.checked = persisted.singleClickDiff;
  optDblDiff.checked = persisted.doubleClickAction === 'diff';
  optDblSource.checked = persisted.doubleClickAction === 'source';

  if (document.activeElement !== optAuthor) {
    optAuthor.value = persisted.author;
  }
  optSignoff.checked = persisted.signoff;
  optRunHooks.checked = persisted.runHooks;
  optClearMsg.checked = persisted.clearAfterCommit;

  const hasCustomOpts =
    Boolean(persisted.author.trim()) || persisted.signoff || !persisted.runHooks;
  btnOptions.classList.toggle('has-active-opts', hasCustomOpts);
}

// ========== 顶部栏渲染 ==========

function renderHeader(): void {
  if (repos.length > 1) {
    repoSelectEl.classList.remove('hidden');
    repoSelectEl.innerHTML = repos
      .map(
        (r) =>
          `<option value="${escAttr(r.root)}"${r.root === repo?.root ? ' selected' : ''}>${esc(r.name)}</option>`,
      )
      .join('');
  } else {
    repoSelectEl.classList.add('hidden');
  }

  if (!repo) {
    branchBadgeEl.textContent = '无仓库';
    branchBadgeEl.classList.remove('merging');
    return;
  }

  const track =
    repo.ahead || repo.behind
      ? ` ${repo.ahead ? `↑${repo.ahead}` : ''}${repo.behind ? `↓${repo.behind}` : ''}`
      : '';
  branchBadgeEl.textContent = repo.isMerging
    ? `${repo.branch} (MERGING)`
    : `${repo.branch}${track}`;
  branchBadgeEl.classList.toggle('merging', repo.isMerging);
  branchBadgeEl.title = repo.upstream
    ? `${repo.branch} → ${repo.upstream}`
    : `${repo.branch}（未关联上游分支）`;
}

// ========== 变更列表 / 目录树渲染 ==========

interface DirTreeNode {
  type: 'dir';
  name: string;
  key: string;
  children: Array<DirTreeNode | FileTreeLeaf>;
}

interface FileTreeLeaf {
  type: 'file';
  name: string;
  change: WorkingFileChange;
}

function renderChangesTree(): void {
  if (!repo) {
    changesPaneEl.innerHTML = `<div class="empty-state">当前工作区未发现 Git 仓库</div>`;
    return;
  }

  if (changes.length === 0) {
    changesPaneEl.innerHTML = `<div class="empty-state">
      <div>没有本地更改</div>
      <div class="empty-sub">修改或新建文件后将自动显示在此处</div>
    </div>`;
    return;
  }

  const tracked = changes.filter((c) => !c.unversioned);
  const unversioned = changes.filter((c) => c.unversioned);

  let html = '';
  if (tracked.length > 0) {
    html += renderGroup('changes', 'Changes', tracked, false);
  }
  if (unversioned.length > 0) {
    html += renderGroup('unversioned', 'Unversioned Files', unversioned, true);
  }

  changesPaneEl.innerHTML = html;

  // HTML 属性无法表达 indeterminate，必须在挂载后设置三态复选框
  applyTriStateCheckboxes(tracked, unversioned);
}

function renderGroup(
  groupId: 'changes' | 'unversioned',
  title: string,
  items: WorkingFileChange[],
  isUnversioned: boolean,
): string {
  const collapsed = collapsedGroups.has(groupId);
  const countLabel = items.length === 1 ? '1 file' : `${items.length} files`;
  const body = collapsed
    ? ''
    : `<div class="cg-children ${persisted.groupByDirectory ? 'cg-tree-mode' : 'cg-flat-mode'}">${
        persisted.groupByDirectory
          ? renderDirectoryNodes(buildDirTree(items, groupId), groupId)
          : items.map((item) => renderFileRow(item, true)).join('')
      }</div>`;

  return `<div class="cg-group" data-group="${groupId}">
    <div class="cg-header" data-group-header="${groupId}">
      <span class="cg-twist">${collapsed ? '▸' : '▾'}</span>
      <input type="checkbox" class="cg-chk" data-group-chk="${groupId}" />
      <span class="cg-title${isUnversioned ? ' unversioned-title' : ''}">${esc(title)}</span>
      <span class="cg-count">${countLabel}</span>
    </div>
    ${body}
  </div>`;
}

function buildDirTree(items: WorkingFileChange[], groupId: string): Array<DirTreeNode | FileTreeLeaf> {
  const root: DirTreeNode = { type: 'dir', name: '', key: groupId, children: [] };

  for (const item of items) {
    const parts = item.path.split('/');
    let cursor = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (i === parts.length - 1) {
        cursor.children.push({ type: 'file', name: part, change: item });
      } else {
        const key = `${groupId}:${parts.slice(0, i + 1).join('/')}`;
        let dir = cursor.children.find(
          (n): n is DirTreeNode => n.type === 'dir' && n.name === part,
        );
        if (!dir) {
          dir = { type: 'dir', name: part, key, children: [] };
          cursor.children.push(dir);
        }
        cursor = dir;
      }
    }
  }

  return sortTreeNodes(root.children).map(foldSingleChain);
}

function foldSingleChain(node: DirTreeNode | FileTreeLeaf): DirTreeNode | FileTreeLeaf {
  if (node.type === 'file') return node;
  let name = node.name;
  let key = node.key;
  let children = sortTreeNodes(node.children).map(foldSingleChain);
  while (children.length === 1 && children[0].type === 'dir') {
    const only = children[0];
    name = `${name}/${only.name}`;
    key = only.key;
    children = only.children;
  }
  return { type: 'dir', name, key, children };
}

function sortTreeNodes(
  nodes: Array<DirTreeNode | FileTreeLeaf>,
): Array<DirTreeNode | FileTreeLeaf> {
  return nodes.slice().sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

function renderDirectoryNodes(
  nodes: Array<DirTreeNode | FileTreeLeaf>,
  groupId: string,
): string {
  return nodes
    .map((node) => {
      if (node.type === 'file') {
        return renderFileRow(node.change, false);
      }
      const collapsed = collapsedDirs.has(node.key);
      const icons = folderIconPair(node.name.split('/').pop() ?? node.name);
      const fileCount = countTreeFiles(node);
      const childrenHtml = collapsed
        ? ''
        : `<div class="cg-tree-children">${renderDirectoryNodes(node.children, groupId)}</div>`;

      return `<div class="cg-dir" data-dir-key="${escAttr(node.key)}">
        <div class="cg-dir-row" data-dir-toggle="${escAttr(node.key)}">
          <span class="cg-twist">${collapsed ? '▸' : '▾'}</span>
          <input type="checkbox" class="cg-chk" data-dir-chk="${escAttr(node.key)}" />
          <span class="cg-icon">${collapsed ? icons.closed : icons.open}</span>
          <span class="cg-name">${esc(node.name)}</span>
          <span class="cg-count">${fileCount}</span>
        </div>
        ${childrenHtml}
      </div>`;
    })
    .join('');
}

function renderFileRow(item: WorkingFileChange, showDirPath: boolean): string {
  const slashIdx = item.path.lastIndexOf('/');
  const fileName = slashIdx >= 0 ? item.path.slice(slashIdx + 1) : item.path;
  const dirPath = slashIdx >= 0 ? item.path.slice(0, slashIdx) : '';
  const statusClass = item.status === '?' ? 'st-Q' : `st-${item.status}`;
  const statusLetter = item.status === '?' ? 'U' : item.status;
  const checked = isChecked(item);
  const selected = item.path === selectedFilePath;
  const renameHint = item.oldPath ? ` ← ${item.oldPath}` : '';

  return `<div class="cg-file ${statusClass}${selected ? ' selected' : ''}" data-path="${escAttr(item.path)}" title="${escAttr(item.path + renameHint)}">
    <input type="checkbox" class="cg-chk" data-file-chk="${escAttr(item.path)}"${checked ? ' checked' : ''} />
    <span class="cg-status">${statusLetter}</span>
    <span class="cg-icon">${fileIcon(fileName)}</span>
    <span class="cg-name">${esc(fileName)}</span>
    ${showDirPath && dirPath ? `<span class="cg-dir-path">${esc(dirPath)}</span>` : ''}
    <span class="cg-row-actions">
      <button class="row-act" data-row-act="diff" data-path="${escAttr(item.path)}" title="查看差异">
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2.5" width="12" height="11" rx="1.4"/><line x1="8" y1="2.5" x2="8" y2="13.5"/></svg>
      </button>
      <button class="row-act" data-row-act="${item.unversioned ? 'delete' : 'rollback'}" data-path="${escAttr(item.path)}" title="${item.unversioned ? '删除未跟踪文件' : '回滚更改'}">
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5.2 4.5 2.5 7l2.7 2.5"/><path d="M3 7h6.3a3.7 3.7 0 0 1 0 7.4H6.5"/></svg>
      </button>
    </span>
  </div>`;
}

function applyTriStateCheckboxes(
  tracked: WorkingFileChange[],
  unversioned: WorkingFileChange[],
): void {
  applyTriStateToInput(
    changesPaneEl.querySelector<HTMLInputElement>('[data-group-chk="changes"]'),
    tracked,
  );
  applyTriStateToInput(
    changesPaneEl.querySelector<HTMLInputElement>('[data-group-chk="unversioned"]'),
    unversioned,
  );

  if (persisted.groupByDirectory) {
    changesPaneEl.querySelectorAll<HTMLInputElement>('[data-dir-chk]').forEach((input) => {
      const key = input.dataset.dirChk ?? '';
      const items = itemsForDirKey(key);
      applyTriStateToInput(input, items);
    });
  }
}

function applyTriStateToInput(input: HTMLInputElement | null, items: WorkingFileChange[]): void {
  if (!input) return;
  const checkedCount = items.filter(isChecked).length;
  input.checked = items.length > 0 && checkedCount === items.length;
  input.indeterminate = checkedCount > 0 && checkedCount < items.length;
}

function itemsForDirKey(key: string): WorkingFileChange[] {
  const colonIdx = key.indexOf(':');
  if (colonIdx < 0) return [];
  const groupId = key.slice(0, colonIdx);
  const dirPrefix = `${key.slice(colonIdx + 1)}/`;
  const wantUnversioned = groupId === 'unversioned';
  return changes.filter(
    (c) => c.unversioned === wantUnversioned && c.path.startsWith(dirPrefix),
  );
}

function countTreeFiles(node: DirTreeNode | FileTreeLeaf): number {
  if (node.type === 'file') return 1;
  return node.children.reduce((sum, child) => sum + countTreeFiles(child), 0);
}

// ========== 底部按钮与提示状态 ==========

function updateActionState(): void {
  const checked = checkedChanges();
  const canAmendOnly = persisted.amend && Boolean(repo?.hasHead);
  const hasSelection = checked.length > 0;

  if (changes.length > 0) {
    selectedCountEl.textContent = `${checked.length}/${changes.length} files`;
  } else {
    selectedCountEl.textContent = '';
  }

  if (persisted.amend && lastCommit) {
    amendTargetEl.textContent = `${lastCommit.shortHash} ${lastCommit.subject}`;
    amendTargetEl.title = `将修改提交 ${lastCommit.shortHash}：${lastCommit.subject}`;
    amendTargetEl.classList.remove('hidden');
  } else {
    amendTargetEl.textContent = '';
    amendTargetEl.classList.add('hidden');
  }

  btnCommit.textContent = persisted.amend ? 'Amend Commit' : 'Commit';
  btnCommitPush.textContent = persisted.amend ? 'Amend and Push...' : 'Commit and Push...';

  const commitDisabled = busy || !repo || (!hasSelection && !canAmendOnly);
  btnCommit.disabled = commitDisabled;
  btnCommitPush.disabled = commitDisabled;

  const targetPaths = actionTargetPaths();
  btnRollback.disabled = busy || !repo || targetPaths.length === 0;
  btnStash.disabled = busy || !repo || changes.length === 0;
  btnDiff.disabled = !repo || (!selectedFilePath && checked.length === 0 && changes.length === 0);
}

/** 顶部工具栏操作（Rollback / Stash）优先作用于已勾选文件，若无勾选则作用于当前高亮行 */
function actionTargetPaths(): string[] {
  const checked = checkedChanges().map((c) => c.path);
  if (checked.length > 0) return checked;
  return selectedFilePath ? [selectedFilePath] : [];
}

function showBanner(kind: 'info' | 'warning' | 'error', text: string, autoHide: boolean): void {
  if (bannerTimer) {
    clearTimeout(bannerTimer);
    bannerTimer = undefined;
  }
  inlineBannerEl.textContent = text;
  inlineBannerEl.className = `inline-banner ${kind}`;
  if (autoHide) {
    bannerTimer = setTimeout(() => {
      inlineBannerEl.classList.add('hidden');
    }, 4500);
  }
}

function hideBanner(): void {
  if (bannerTimer) {
    clearTimeout(bannerTimer);
    bannerTimer = undefined;
  }
  inlineBannerEl.classList.add('hidden');
}

// ========== 交互事件绑定 ==========

function bindToolbarEvents(): void {
  btnRefresh.addEventListener('click', () => post({ type: 'refresh' }));

  repoSelectEl.addEventListener('change', () => {
    post({ type: 'selectRepo', root: repoSelectEl.value });
  });

  btnRollback.addEventListener('click', () => {
    const paths = actionTargetPaths();
    if (paths.length === 0) return;
    post({ type: 'rollback', paths });
  });

  btnDiff.addEventListener('click', () => {
    const target =
      changes.find((c) => c.path === selectedFilePath) ?? checkedChanges()[0] ?? changes[0];
    if (target) openFileDiff(target);
  });

  btnStash.addEventListener('click', () => {
    const paths = checkedChanges().map((c) => c.path);
    post({ type: 'stash', paths });
  });

  btnExpand.addEventListener('click', () => {
    collapsedGroups.clear();
    collapsedDirs.clear();
    renderChangesTree();
  });

  btnCollapse.addEventListener('click', () => {
    collapsedGroups.add('changes');
    collapsedGroups.add('unversioned');
    renderChangesTree();
  });

  // 列表区事件委托
  changesPaneEl.addEventListener('click', (ev) => {
    hideContextMenu();
    const target = ev.target as HTMLElement;

    // 1. 行尾快捷按钮
    const rowAct = target.closest<HTMLElement>('[data-row-act]');
    if (rowAct) {
      ev.stopPropagation();
      const filePath = rowAct.dataset.path ?? '';
      const item = changes.find((c) => c.path === filePath);
      if (!item) return;
      if (rowAct.dataset.rowAct === 'diff') {
        openFileDiff(item);
      } else if (rowAct.dataset.rowAct === 'delete') {
        post({ type: 'deleteUnversioned', paths: [item.path] });
      } else {
        post({ type: 'rollback', paths: [item.path] });
      }
      return;
    }

    // 2. 分组复选框
    const groupChk = target.closest<HTMLInputElement>('[data-group-chk]');
    if (groupChk) {
      ev.stopPropagation();
      const groupId = groupChk.dataset.groupChk;
      const groupItems = changes.filter((c) =>
        groupId === 'unversioned' ? c.unversioned : !c.unversioned,
      );
      const allChecked = groupItems.length > 0 && groupItems.every(isChecked);
      setManyChecked(groupItems, !allChecked);
      return;
    }

    // 3. 目录复选框
    const dirChk = target.closest<HTMLInputElement>('[data-dir-chk]');
    if (dirChk) {
      ev.stopPropagation();
      const key = dirChk.dataset.dirChk ?? '';
      const dirItems = itemsForDirKey(key);
      const allChecked = dirItems.length > 0 && dirItems.every(isChecked);
      setManyChecked(dirItems, !allChecked);
      return;
    }

    // 4. 文件复选框
    const fileChk = target.closest<HTMLInputElement>('[data-file-chk]');
    if (fileChk) {
      ev.stopPropagation();
      const filePath = fileChk.dataset.fileChk ?? '';
      const item = changes.find((c) => c.path === filePath);
      if (!item) return;
      setChecked(item, fileChk.checked);
      hideBanner();
      scheduleSyncState(true);
      applyTriStateCheckboxes(
        changes.filter((c) => !c.unversioned),
        changes.filter((c) => c.unversioned),
      );
      updateActionState();
      return;
    }

    // 5. 分组折叠/展开
    const groupHeader = target.closest<HTMLElement>('[data-group-header]');
    if (groupHeader) {
      const groupId = groupHeader.dataset.groupHeader ?? '';
      if (collapsedGroups.has(groupId)) collapsedGroups.delete(groupId);
      else collapsedGroups.add(groupId);
      renderChangesTree();
      return;
    }

    // 6. 目录折叠/展开
    const dirToggle = target.closest<HTMLElement>('[data-dir-toggle]');
    if (dirToggle) {
      const key = dirToggle.dataset.dirToggle ?? '';
      if (collapsedDirs.has(key)) collapsedDirs.delete(key);
      else collapsedDirs.add(key);
      renderChangesTree();
      return;
    }

    // 7. 文件行选中（可选单击预览 Diff）
    const fileRow = target.closest<HTMLElement>('.cg-file');
    if (fileRow?.dataset.path) {
      selectedFilePath = fileRow.dataset.path;
      highlightSelectedRow();
      updateActionState();
      const item = changes.find((c) => c.path === selectedFilePath);
      if (item && persisted.singleClickDiff) {
        openFileDiff(item);
      }
    }
  });

  changesPaneEl.addEventListener('dblclick', (ev) => {
    const target = ev.target as HTMLElement;
    if (target.closest('input') || target.closest('button')) return;
    const fileRow = target.closest<HTMLElement>('.cg-file');
    if (!fileRow?.dataset.path) return;
    const item = changes.find((c) => c.path === fileRow.dataset.path);
    if (!item) return;
    if (persisted.doubleClickAction === 'source') {
      post({ type: 'openSource', file: item.path });
    } else {
      openFileDiff(item);
    }
  });

  // 右键菜单
  changesPaneEl.addEventListener('contextmenu', (ev) => {
    const target = ev.target as HTMLElement;
    const fileRow = target.closest<HTMLElement>('.cg-file');
    if (fileRow?.dataset.path) {
      const item = changes.find((c) => c.path === fileRow.dataset.path);
      if (!item) return;
      ev.preventDefault();
      selectedFilePath = item.path;
      highlightSelectedRow();
      showFileContextMenu(ev.clientX, ev.clientY, item);
      return;
    }

    const groupHeader = target.closest<HTMLElement>('[data-group-header]');
    if (groupHeader?.dataset.groupHeader) {
      ev.preventDefault();
      showGroupContextMenu(
        ev.clientX,
        ev.clientY,
        groupHeader.dataset.groupHeader as 'changes' | 'unversioned',
      );
    }
  });
}

function bindCommitEvents(): void {
  chkAmendEl.addEventListener('change', () => {
    const nextAmend = chkAmendEl.checked;
    persisted.amend = nextAmend;
    if (nextAmend) {
      savedDraftBeforeAmend = commitMsgEl.value;
      if (lastCommit && (!commitMsgEl.value.trim() || commitMsgEl.value === savedDraftBeforeAmend)) {
        commitMsgEl.value = lastCommit.message;
        persisted.message = lastCommit.message;
      }
    } else if (lastCommit && commitMsgEl.value === lastCommit.message) {
      commitMsgEl.value = savedDraftBeforeAmend;
      persisted.message = savedDraftBeforeAmend;
    }
    hideBanner();
    scheduleSyncState(true);
    updateActionState();
  });

  commitMsgEl.addEventListener('input', () => {
    persisted.message = commitMsgEl.value;
    hideBanner();
    scheduleSyncState(false);
  });

  // Cmd/Ctrl + Enter 提交；Cmd/Ctrl + Shift + Enter 提交并推送
  commitMsgEl.addEventListener('keydown', (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
      ev.preventDefault();
      triggerCommit(ev.shiftKey);
    }
  });

  btnCommit.addEventListener('click', () => triggerCommit(false));
  btnCommitPush.addEventListener('click', () => triggerCommit(true));
}

function triggerCommit(push: boolean): void {
  if (busy || !repo) return;

  const message = commitMsgEl.value.trim();
  const paths = checkedChanges().map((c) => c.path);

  if (!persisted.amend && paths.length === 0) {
    showBanner('warning', '请先勾选至少一个要提交的文件', false);
    return;
  }

  if (!message) {
    showBanner('warning', '请填写提交信息 (Specify commit message)', false);
    commitMsgEl.focus();
    return;
  }

  hideBanner();
  post({
    type: 'commit',
    paths,
    message,
    options: {
      amend: persisted.amend,
      signoff: persisted.signoff,
      author: persisted.author.trim(),
      noVerify: !persisted.runHooks,
      push,
    },
  });
}

function openFileDiff(item: WorkingFileChange): void {
  post({
    type: 'openDiff',
    file: item.path,
    oldPath: item.oldPath,
    status: item.status,
    unversioned: item.unversioned,
  });
}

function highlightSelectedRow(): void {
  changesPaneEl.querySelectorAll<HTMLElement>('.cg-file').forEach((el) => {
    el.classList.toggle('selected', el.dataset.path === selectedFilePath);
  });
}

// ========== 弹层（视图选项 / 提交历史 / 齿轮选项） ==========

function bindPopoverEvents(): void {
  btnViewOpts.addEventListener('click', (ev) => {
    ev.stopPropagation();
    togglePopover(viewOptsPopover, btnViewOpts, 'below');
  });

  btnHistory.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const opening = historyPopover.classList.contains('hidden');
    togglePopover(historyPopover, btnHistory, 'above');
    if (opening) {
      historyListEl.innerHTML = `<div class="empty-state" style="padding:10px">加载中…</div>`;
      post({ type: 'requestHistory' });
    }
  });

  btnOptions.addEventListener('click', (ev) => {
    ev.stopPropagation();
    togglePopover(optionsPopover, btnOptions, 'above');
  });

  optGroupDir.addEventListener('change', () => {
    persisted.groupByDirectory = optGroupDir.checked;
    scheduleSyncState(true);
    renderChangesTree();
  });

  optSingleDiff.addEventListener('change', () => {
    persisted.singleClickDiff = optSingleDiff.checked;
    scheduleSyncState(true);
  });

  const onDblChange = (): void => {
    const val: CommitDoubleClickAction = optDblSource.checked ? 'source' : 'diff';
    persisted.doubleClickAction = val;
    scheduleSyncState(true);
  };
  optDblDiff.addEventListener('change', onDblChange);
  optDblSource.addEventListener('change', onDblChange);

  optCheckAll.addEventListener('click', () => {
    setManyChecked(changes, true);
    closeAllPopovers();
  });

  optUncheckAll.addEventListener('click', () => {
    setManyChecked(changes, false);
    closeAllPopovers();
  });

  optAuthor.addEventListener('input', () => {
    persisted.author = optAuthor.value;
    applyPersistedToControls();
    scheduleSyncState(false);
  });

  optSignoff.addEventListener('change', () => {
    persisted.signoff = optSignoff.checked;
    applyPersistedToControls();
    scheduleSyncState(true);
  });

  optRunHooks.addEventListener('change', () => {
    persisted.runHooks = optRunHooks.checked;
    applyPersistedToControls();
    scheduleSyncState(true);
  });

  optClearMsg.addEventListener('change', () => {
    persisted.clearAfterCommit = optClearMsg.checked;
    scheduleSyncState(true);
  });

  // 阻止弹层内部点击冒泡导致误关闭
  [viewOptsPopover, historyPopover, optionsPopover].forEach((pop) => {
    pop.addEventListener('click', (ev) => ev.stopPropagation());
  });

  document.addEventListener('click', () => {
    closeAllPopovers();
    hideContextMenu();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      closeAllPopovers();
      hideContextMenu();
    }
  });
}

function togglePopover(
  popover: HTMLDivElement,
  anchor: HTMLElement,
  placement: 'above' | 'below',
): void {
  const wasHidden = popover.classList.contains('hidden');
  closeAllPopovers();
  hideContextMenu();
  if (!wasHidden) return;

  popover.classList.remove('hidden');
  const aRect = anchor.getBoundingClientRect();
  const pRect = popover.getBoundingClientRect();

  const left = clamp(aRect.left, 6, Math.max(6, window.innerWidth - pRect.width - 6));
  const top =
    placement === 'below'
      ? Math.min(aRect.bottom + 4, window.innerHeight - pRect.height - 6)
      : Math.max(6, aRect.top - pRect.height - 4);

  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

function closeAllPopovers(): void {
  viewOptsPopover.classList.add('hidden');
  historyPopover.classList.add('hidden');
  optionsPopover.classList.add('hidden');
}

function renderHistoryList(items: CommitHistoryItem[]): void {
  if (items.length === 0) {
    historyListEl.innerHTML = `<div class="empty-state" style="padding:10px">暂无提交历史</div>`;
    return;
  }

  historyListEl.innerHTML = items
    .map(
      (item, idx) => `<div class="history-item" data-hist-idx="${idx}" title="${escAttr(item.message)}">
        <span class="history-subject">${esc(item.subject)}</span>
        <span class="history-meta"><span>${esc(item.shortHash)}</span><span>${esc(fmtShortDate(item.date))}</span></span>
      </div>`,
    )
    .join('');

  historyListEl.querySelectorAll<HTMLElement>('.history-item').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.histIdx);
      const picked = items[idx];
      if (!picked) return;
      commitMsgEl.value = picked.message;
      persisted.message = picked.message;
      scheduleSyncState(true);
      closeAllPopovers();
      commitMsgEl.focus();
    });
  });

  // 内容加载后高度可能变化，重新定位使其贴合按钮上方
  if (!historyPopover.classList.contains('hidden')) {
    const aRect = btnHistory.getBoundingClientRect();
    const pRect = historyPopover.getBoundingClientRect();
    historyPopover.style.top = `${Math.max(6, aRect.top - pRect.height - 4)}px`;
  }
}

// ========== 右键菜单 ==========

interface CtxMenuEntry {
  label?: string;
  danger?: boolean;
  separator?: boolean;
  onClick?: () => void;
}

function showFileContextMenu(x: number, y: number, item: WorkingFileChange): void {
  const entries: CtxMenuEntry[] = [
    { label: 'Show Diff（查看差异）', onClick: () => openFileDiff(item) },
    { label: 'Jump to Source（打开源文件）', onClick: () => post({ type: 'openSource', file: item.path }) },
    { separator: true },
  ];

  if (item.unversioned) {
    entries.push({
      label: 'Delete File...（删除文件）',
      danger: true,
      onClick: () => post({ type: 'deleteUnversioned', paths: [item.path] }),
    });
    entries.push({
      label: 'Add to .gitignore',
      onClick: () => post({ type: 'addToGitignore', paths: [item.path] }),
    });
  } else {
    entries.push({
      label: 'Rollback...（回滚更改）',
      danger: true,
      onClick: () => post({ type: 'rollback', paths: [item.path] }),
    });
  }

  entries.push(
    { label: 'Stash File...（储藏更改）', onClick: () => post({ type: 'stash', paths: [item.path] }) },
    { separator: true },
    { label: 'Copy Relative Path', onClick: () => copyText(item.path) },
  );

  renderContextMenu(x, y, entries);
}

function showGroupContextMenu(x: number, y: number, groupId: 'changes' | 'unversioned'): void {
  const items = changes.filter((c) => (groupId === 'unversioned' ? c.unversioned : !c.unversioned));
  const paths = items.map((c) => c.path);
  const entries: CtxMenuEntry[] = [
    { label: 'Check All（全选本组）', onClick: () => setManyChecked(items, true) },
    { label: 'Uncheck All（取消本组）', onClick: () => setManyChecked(items, false) },
    { separator: true },
  ];

  if (groupId === 'unversioned') {
    entries.push({
      label: 'Add All to .gitignore',
      onClick: () => post({ type: 'addToGitignore', paths }),
    });
    entries.push({
      label: 'Delete All Unversioned...',
      danger: true,
      onClick: () => post({ type: 'deleteUnversioned', paths }),
    });
  } else {
    entries.push({
      label: 'Rollback Group...（回滚本组）',
      danger: true,
      onClick: () => post({ type: 'rollback', paths }),
    });
  }

  entries.push({
    label: 'Stash Group...（储藏本组）',
    onClick: () => post({ type: 'stash', paths }),
  });

  renderContextMenu(x, y, entries);
}

function renderContextMenu(x: number, y: number, entries: CtxMenuEntry[]): void {
  closeAllPopovers();
  hideContextMenu();

  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  for (const entry of entries) {
    if (entry.separator) {
      const sep = document.createElement('div');
      sep.className = 'ctx-sep';
      menu.appendChild(sep);
      continue;
    }
    const row = document.createElement('div');
    row.className = `ctx-item${entry.danger ? ' danger' : ''}`;
    row.textContent = entry.label ?? '';
    row.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hideContextMenu();
      entry.onClick?.();
    });
    menu.appendChild(row);
  }

  document.body.appendChild(menu);
  contextMenu = menu;

  const rect = menu.getBoundingClientRect();
  menu.style.left = `${clamp(x, 6, Math.max(6, window.innerWidth - rect.width - 6))}px`;
  menu.style.top = `${clamp(y, 6, Math.max(6, window.innerHeight - rect.height - 6))}px`;
}

function hideContextMenu(): void {
  contextMenu?.remove();
  contextMenu = null;
}

// ========== 上下分隔条拖动 ==========

function setupHorizontalSplitter(): void {
  splitterEl.addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    const startY = ev.clientY;
    const startH = commitPaneEl.getBoundingClientRect().height;

    const onMove = (e: MouseEvent): void => {
      const delta = startY - e.clientY;
      const nextH = clamp(startH + delta, 145, Math.max(220, window.innerHeight - 100));
      commitPaneEl.style.flexBasis = `${nextH}px`;
    };

    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.classList.remove('resizing-h');
    };

    document.body.classList.add('resizing-h');
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
}

// ========== 工具函数 ==========

function post(msg: CommitFromWebview): void {
  vscode.postMessage(msg);
}

function copyText(text: string): void {
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
    return;
  }
  legacyCopy(text);
}

function legacyCopy(text: string): void {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

function fmtShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function escAttr(s: string): string {
  return esc(s);
}

function must<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`缺少 DOM 节点: #${id}`);
  return el as T;
}
