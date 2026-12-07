const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadSource } = require('./helpers.cjs');

function makeUri({ scheme = 'file', path = '', query = '' }) {
  const fsPath = path;
  const toString = () => `${scheme}:${path}${query ? `?${query}` : ''}`;
  return { scheme, path, query, fsPath, toString };
}

function createVscodeHarness(docContents) {
  const executedCommands = [];
  const statusMessages = [];
  const activeEditorListeners = [];
  const tabListeners = [];
  const tabGroupListeners = [];

  class Position {
    constructor(line, character) {
      this.line = line;
      this.character = character;
    }
  }
  class Range {
    constructor(startLine, startChar, endLine, endChar) {
      if (startLine instanceof Position) {
        this.start = startLine;
        this.end = startChar;
      } else {
        this.start = new Position(startLine, startChar);
        this.end = new Position(endLine, endChar);
      }
    }
  }
  class Selection {
    constructor(anchor, active) {
      this.anchor = anchor;
      this.active = active;
    }
  }

  function makeEditor(uri) {
    const text = docContents.get(uri.toString()) ?? '';
    const lineCount = text.length === 0 ? 1 : text.split(/\r?\n/).length;
    const editor = {
      document: { uri, lineCount, getText: () => text },
      selection: new Selection(new Position(0, 0), new Position(0, 0)),
      revealedRanges: [],
      revealRange(range) {
        this.revealedRanges.push(range);
      },
    };
    return editor;
  }

  const state = {
    activeTextEditor: undefined,
    visibleTextEditors: [],
    activeDiffTab: undefined,
    allGroups: [],
  };

  const panelMessages = [];
  const panelListeners = {};
  const disposable = { dispose() {} };
  const panel = {
    visible: true,
    viewColumn: 2,
    webview: {
      cspSource: 'test',
      asWebviewUri: (uri) => uri,
      postMessage: async (msg) => {
        panelMessages.push(msg);
        return true;
      },
      onDidReceiveMessage: () => disposable,
    },
    onDidChangeViewState: (fn) => {
      panelListeners.viewState = fn;
      return disposable;
    },
    onDidDispose: (fn) => {
      panelListeners.dispose = fn;
      return disposable;
    },
    reveal() {
      this.visible = true;
    },
    dispose() {
      panelListeners.dispose?.();
    },
  };

  function openDiffEditors(leftUri, rightUri) {
    const leftEditor = makeEditor(leftUri);
    const rightEditor = makeEditor(rightUri);
    state.visibleTextEditors = [leftEditor, rightEditor];
    state.activeTextEditor = rightEditor;
    state.activeDiffTab = { input: { original: leftUri, modified: rightUri } };
    state.allGroups = [{ activeTab: state.activeDiffTab }];
    return { leftEditor, rightEditor };
  }

  const vscode = {
    Position,
    Range,
    Selection,
    TextEditorRevealType: { InCenter: 2 },
    ViewColumn: { Active: -1, One: 1, Two: 2 },
    Uri: {
      from: (parts) => makeUri(parts),
      file: (p) => makeUri({ scheme: 'file', path: p }),
      joinPath: (...parts) => parts.join('/'),
    },
    workspace: {
      getConfiguration: () => ({
        get: (name, fallback) => {
          if (name === 'autoRefresh' || name === 'openInBelowGroup') return false;
          return fallback;
        },
      }),
      openTextDocument: async (uri) => {
        const text = docContents.get(uri.toString()) ?? '';
        const lineCount = text.length === 0 ? 1 : text.split(/\r?\n/).length;
        return { uri, lineCount, getText: () => text };
      },
    },
    window: {
      get activeTextEditor() {
        return state.activeTextEditor;
      },
      set activeTextEditor(ed) {
        state.activeTextEditor = ed;
      },
      get visibleTextEditors() {
        return state.visibleTextEditors;
      },
      tabGroups: {
        get activeTabGroup() {
          return { activeTab: state.activeDiffTab };
        },
        get all() {
          return state.allGroups;
        },
        onDidChangeTabs: (fn) => {
          tabListeners.push(fn);
          return disposable;
        },
        onDidChangeTabGroups: (fn) => {
          tabGroupListeners.push(fn);
          return disposable;
        },
      },
      onDidChangeActiveTextEditor: (fn) => {
        activeEditorListeners.push(fn);
        return disposable;
      },
      createWebviewPanel: () => panel,
      setStatusBarMessage: (msg) => {
        statusMessages.push(msg);
        return disposable;
      },
    },
    commands: {
      executeCommand: async (command, ...args) => {
        executedCommands.push({ command, args });
        if (command === 'vscode.diff') {
          const [leftUri, rightUri] = args;
          openDiffEditors(leftUri, rightUri);
        }
      },
    },
  };

  return {
    vscode,
    state,
    panelMessages,
    executedCommands,
    statusMessages,
    openDiffEditors,
    emitTabChange: () => {
      for (const fn of tabListeners) fn();
    },
  };
}

test('computeDiffHunks and findTargetHunkIndex navigate within file and signal boundaries', () => {
  const { computeDiffHunks, findTargetHunkIndex } = loadSource('src/git/diffHunks.ts', {});
  const left = [
    'l0', 'l1', 'l2', 'l3', 'l4',
    'l5', 'l6', 'l7', 'l8', 'l9',
  ].join('\n');
  const right = [
    'l0', 'L1_MOD', 'l2', 'l3', 'l4',
    'l5', 'l6', 'L7_MOD', 'L7_NEW', 'l8', 'l9',
  ].join('\n');

  const hunks = computeDiffHunks(left, right);
  assert.equal(hunks.length, 2);
  assert.deepEqual({ ...hunks[0] }, { originalStart: 1, originalEnd: 1, modifiedStart: 1, modifiedEnd: 1 });
  assert.deepEqual({ ...hunks[1] }, { originalStart: 7, originalEnd: 7, modifiedStart: 7, modifiedEnd: 8 });

  assert.equal(findTargetHunkIndex(hunks, 0, 1, 'modified'), 0);
  assert.equal(findTargetHunkIndex(hunks, 1, 1, 'modified'), 1);
  assert.equal(findTargetHunkIndex(hunks, 7, 1, 'modified'), -1);
  assert.equal(findTargetHunkIndex(hunks, 8, -1, 'modified'), 0);
  assert.equal(findTargetHunkIndex(hunks, 1, -1, 'modified'), -1);
});

test('GitLogPanel + DiffNavigator advances across hunks, switches to next/prev file at boundaries, and syncs file highlight', async () => {
  const hash = 'a'.repeat(40);
  const parent = 'b'.repeat(40);
  const uriOf = (filePath, sha) => `git-jetlog:/${filePath}?sha=${sha}`;

  const docContents = new Map([
    [uriOf('a.ts', parent), ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'].join('\n')],
    [uriOf('a.ts', hash), ['a0', 'a1_changed', 'a2', 'a3', 'a4_changed', 'a5'].join('\n')],
    [uriOf('b.ts', parent), ['b0', 'b1', 'b2', 'b3', 'b4', 'b5'].join('\n')],
    [uriOf('b.ts', hash), ['b0', 'b1', 'b2_changed', 'b3', 'b4', 'b5_changed'].join('\n')],
  ]);

  const h = createVscodeHarness(docContents);
  const { DiffNavigator } = loadSource('src/provider/diffNavigator.ts', h.vscode);
  const { GitLogPanel } = loadSource('src/panel/gitLogPanel.ts', h.vscode);

  const navigator = new DiffNavigator();
  GitLogPanel.bindNavigator(navigator);

  const logRow = [
    hash, hash.slice(0, 7), parent, 'Author', 'a@test', '2026-12-07T10:00:00+08:00', '', 'test commit',
  ].join('\x1f') + '\x1e';
  const git = {
    root: '/repo',
    async run(args) {
      if (args[0] === 'for-each-ref') return `refs/heads/main\x1f${hash}\x1f\x1f\x1f*\x1e`;
      if (args[0] === 'log') return logRow;
      if (args[0] === 'diff-tree') return 'M\0a.ts\0M\0b.ts\0';
      throw new Error(`Unexpected git command: ${args.join(' ')}`);
    },
  };

  await GitLogPanel.show(git, git.root, '/ext', { appendLine() {} });
  await GitLogPanel.current.handleMessage({ type: 'ready' });
  await GitLogPanel.current.handleMessage({ type: 'selectCommit', hash, parents: [parent] });

  // 1. 点击 a.ts 打开 diff，自动定位到第一个更改（line 1）
  await GitLogPanel.current.handleMessage({ type: 'openDiff', hash, parent, file: 'a.ts' });
  assert.equal(h.state.activeTextEditor.document.uri.toString(), uriOf('a.ts', hash));
  assert.equal(h.state.activeTextEditor.selection.active.line, 1);

  // 2. 点击「下一个更改」：留在 a.ts，跳到第二处更改（line 4）
  h.panelMessages.length = 0;
  await navigator.navigate(1);
  assert.equal(h.state.activeTextEditor.document.uri.toString(), uriOf('a.ts', hash));
  assert.equal(h.state.activeTextEditor.selection.active.line, 4);
  assert.equal(h.panelMessages.filter((m) => m.type === 'selectFile').length, 0);

  // 3. 已在 a.ts 的最后一个更改，再点「下一个更改」：自动切到 b.ts 的第一个更改（line 2）且右下角高亮切到 b.ts
  await navigator.navigate(1);
  assert.equal(h.state.activeTextEditor.document.uri.toString(), uriOf('b.ts', hash));
  assert.equal(h.state.activeTextEditor.selection.active.line, 2);
  assert.deepEqual(
    h.panelMessages.filter((m) => m.type === 'selectFile').map((m) => ({ ...m })),
    [{ type: 'selectFile', hash, file: 'b.ts' }],
  );

  // 4. 在 b.ts 的第一个更改点「上一个更改」：自动切回 a.ts 的最后一个更改（line 4）且右下角高亮切回 a.ts
  h.panelMessages.length = 0;
  await navigator.navigate(-1);
  assert.equal(h.state.activeTextEditor.document.uri.toString(), uriOf('a.ts', hash));
  assert.equal(h.state.activeTextEditor.selection.active.line, 4);
  assert.deepEqual(
    h.panelMessages.filter((m) => m.type === 'selectFile').map((m) => ({ ...m })),
    [{ type: 'selectFile', hash, file: 'a.ts' }],
  );

  // 5. 手动切回 b.ts 的已打开 diff 标签页，右下角高亮也自动同步到 b.ts
  h.panelMessages.length = 0;
  h.openDiffEditors(
    makeUri({ scheme: 'git-jetlog', path: '/b.ts', query: `sha=${parent}` }),
    makeUri({ scheme: 'git-jetlog', path: '/b.ts', query: `sha=${hash}` }),
  );
  h.emitTabChange();
  assert.deepEqual(
    h.panelMessages.filter((m) => m.type === 'selectFile').map((m) => ({ ...m })),
    [{ type: 'selectFile', hash, file: 'b.ts' }],
  );

  // 6. 活跃标签页是其他提交的 git-jetlog diff 时，回退给 VS Code 内置单文件跳转，不误切到当前提交
  const otherHash = 'c'.repeat(40);
  h.openDiffEditors(
    makeUri({ scheme: 'git-jetlog', path: '/old.ts', query: `sha=${parent}` }),
    makeUri({ scheme: 'git-jetlog', path: '/old.ts', query: `sha=${otherHash}` }),
  );
  h.executedCommands.length = 0;
  await navigator.navigate(1);
  assert.equal(h.executedCommands.at(-1).command, 'workbench.action.compareEditor.nextChange');

  navigator.dispose();
  GitLogPanel.disposeAll();
});
