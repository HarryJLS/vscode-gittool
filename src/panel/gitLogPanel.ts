import * as path from 'path';
import * as vscode from 'vscode';
import type { BranchRef, FromWebview, LogRow, ToWebview } from '../types';
import { GraphLayout } from '../git/graphLayout';
import { buildLogArgs, parseLog } from '../git/logParser';
import { listBranches } from '../git/branches';
import { buildFileTree, listChangedFiles } from '../git/fileTree';
import type { IGitService } from '../git/gitService';
import { EMPTY_TREE_REF, GitContentProvider } from '../provider/gitContentProvider';
import { buildHtml, getNonce } from './html';

/** 单个 ref 的分页游标与 graph 状态；不同分支各自独立，避免连线串扰 */
interface LogSession {
  layout: GraphLayout;
  loaded: number;
  hasMore: boolean;
}

/**
 * Git Log 面板：三栏 Webview 的唯一宿主。
 *
 * 生命周期与低资源策略：
 * - 全局单例，重复打开只做 reveal；
 * - retainContextWhenHidden=false，面板切走后 Webview 上下文直接销毁，
 *   这是整个插件内存占用最大的一块，必须让它随面板一起释放；
 * - 所有 git 调用都在面板侧串行发起，前端只负责渲染，不持有连接。
 */
export class GitLogPanel {
  private static current: GitLogPanel | undefined;

  private readonly disposables: vscode.Disposable[] = [];
  private readonly sessions = new Map<string, LogSession>();
  private readonly pageSize: number;
  private readonly autoRefresh: boolean;

  private currentRef = '';
  /** 请求序号：快速切换分支时丢弃过期结果，防止旧响应覆盖新分支 */
  private requestSeq = 0;
  private fileSeq = 0;
  private loadingMore = false;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly git: IGitService,
    private readonly repoRoot: string,
  ) {
    const cfg = vscode.workspace.getConfiguration('gitJetLog');
    this.pageSize = Math.max(50, cfg.get<number>('pageSize', 200));
    this.autoRefresh = cfg.get<boolean>('autoRefresh', true);

    // localResourceRoots 已在 createWebviewPanel 时随 options 一并设置，这里无需重复配置
    this.registerEvents();
    if (this.autoRefresh) this.setupWatcher();
  }

  /** 打开（或复用）面板 */
  static async show(git: IGitService, repoRoot: string, extensionUri: vscode.Uri): Promise<void> {
    const existing = GitLogPanel.current;
    if (existing) {
      if (existing.repoRoot === repoRoot) {
        existing.panel.reveal(undefined, false);
        return;
      }
      // 换了仓库，旧面板的数据已经无意义；dispose 会经 onDidDispose 走到 close 完成清理
      existing.panel.dispose();
    }

    const panel = vscode.window.createWebviewPanel(
      'gitJetLog',
      `Git Log — ${path.basename(repoRoot)}`,
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        // 关键：不可见时销毁 Webview 上下文，把内存还给系统
        retainContextWhenHidden: false,
        localResourceRoots: [
          vscode.Uri.joinPath(extensionUri, 'media'),
          vscode.Uri.joinPath(extensionUri, 'out'),
        ],
      },
    );

    const instance = new GitLogPanel(panel, git, repoRoot);
    panel.webview.html = buildHtml(panel.webview, extensionUri, getNonce());
    GitLogPanel.current = instance;

    const inBelowGroup = vscode.workspace
      .getConfiguration('gitJetLog')
      .get<boolean>('openInBelowGroup', true);
    if (inBelowGroup) {
      await movePanelToBelowGroup(panel);
    }
  }

  /** 扩展卸载时统一清理，防止 Webview 与 watcher 泄漏 */
  static disposeAll(): void {
    GitLogPanel.current?.panel.dispose();
  }

  private registerEvents(): void {
    this.panel.webview.onDidReceiveMessage(
      (msg: FromWebview) => {
        void this.handleMessage(msg);
      },
      null,
      this.disposables,
    );

    this.panel.onDidDispose(
      () => {
        this.close();
      },
      null,
      this.disposables,
    );
  }

  private async handleMessage(msg: FromWebview): Promise<void> {
    if (this.disposed) return;

    switch (msg.type) {
      case 'ready':
        await this.bootstrap();
        return;
      case 'setRef':
        await this.loadFirstPage(msg.ref);
        return;
      case 'loadMore':
        await this.loadMore(msg.ref);
        return;
      case 'selectCommit':
        await this.loadFiles(msg.hash, msg.parents);
        return;
      case 'openDiff':
        await this.openDiff(msg.hash, msg.parent, msg.file, msg.oldPath);
        return;
      case 'refresh':
        await this.refresh();
        return;
    }
  }

  /** 首次加载：先取分支列表，再加载默认分支的第一页 */
  private async bootstrap(preferredRef?: string): Promise<void> {
    try {
      const branches = await listBranches(this.git);
      if (this.disposed) return;

      // 空仓库没有引用，git log HEAD 会直接报错；这里提前给出可读提示
      if (branches.length === 0) {
        this.post({ type: 'init', repoName: path.basename(this.repoRoot), branches: [], currentRef: 'HEAD' });
        this.post({ type: 'error', message: '当前仓库还没有任何提交' });
        return;
      }

      const ref = preferredRef || this.pickDefaultRef(branches);
      this.post({ type: 'init', repoName: path.basename(this.repoRoot), branches, currentRef: ref });
      await this.loadFirstPage(ref);
    } catch (e) {
      this.postError(e);
    }
  }

  /** 优先当前分支，其次第一个本地分支，最后退回 HEAD */
  private pickDefaultRef(branches: BranchRef[]): string {
    const current = branches.find((b) => b.isCurrent);
    if (current) return current.name;
    const local = branches.find((b) => !b.isRemote);
    return local ? local.name : 'HEAD';
  }

  /** 加载某个 ref 的第一页，并重置该 ref 的 graph 状态 */
  private async loadFirstPage(ref: string): Promise<void> {
    const token = ++this.requestSeq;
    this.post({ type: 'loading', on: true });

    try {
      const commits = parseLog(await this.git.run(buildLogArgs(ref, 0, this.pageSize)));
      if (this.disposed || token !== this.requestSeq) return;

      // graph 布局必须从空状态开始，否则和该 ref 的上一轮历史对不上
      const layout = new GraphLayout();
      const rows: LogRow[] = commits.map((c) => ({ ...c, graph: layout.add(c) }));
      const hasMore = commits.length === this.pageSize;

      this.sessions.set(ref, { layout, loaded: commits.length, hasMore });
      this.currentRef = ref;
      this.loadingMore = false;

      this.post({ type: 'commits', ref, rows, hasMore, reset: true });
    } catch (e) {
      if (token === this.requestSeq) this.postError(e);
    } finally {
      if (token === this.requestSeq) this.post({ type: 'loading', on: false });
    }
  }

  /** 追加下一页；graph 从上一页的 lane 状态继续，保证连线连续 */
  private async loadMore(ref: string): Promise<void> {
    const session = this.sessions.get(ref);
    if (!session || !session.hasMore || this.loadingMore) return;

    const token = this.requestSeq;
    this.loadingMore = true;

    try {
      const commits = parseLog(await this.git.run(buildLogArgs(ref, session.loaded, this.pageSize)));
      // 请求期间用户可能已切换分支，此时结果必须丢弃
      if (this.disposed || token !== this.requestSeq) return;

      const rows: LogRow[] = commits.map((c) => ({ ...c, graph: session.layout.add(c) }));
      session.loaded += commits.length;
      session.hasMore = commits.length === this.pageSize;

      this.post({ type: 'commits', ref, rows, hasMore: session.hasMore, reset: false });
    } catch (e) {
      this.postError(e);
    } finally {
      this.loadingMore = false;
    }
  }

  /** 加载选中提交的文件变更树 */
  private async loadFiles(hash: string, parents: string[]): Promise<void> {
    const token = ++this.fileSeq;

    try {
      const changes = await listChangedFiles(this.git, hash, parents);
      // 用户可能快速连续点击不同提交，只保留最后一次的结果
      if (this.disposed || token !== this.fileSeq) return;

      this.post({ type: 'files', hash, files: buildFileTree(changes), fileCount: changes.length });
    } catch (e) {
      this.postError(e);
    }
  }

  /** 用 VS Code 原生 diff 视图打开文件对比 */
  private async openDiff(hash: string, parent: string, file: string, oldPath?: string): Promise<void> {
    const leftRef = parent || EMPTY_TREE_REF;
    const leftUri = this.buildFileUri(oldPath ?? file, leftRef);
    const rightUri = this.buildFileUri(file, hash);
    const title = `${path.posix.basename(file)} (${(parent || 'empty').slice(0, 7)} ↔ ${hash.slice(0, 7)})`;

    await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title, { preview: true });
  }

  /** 构造 git 快照 URI；逐段编码避免路径里的 # ? 空格被 URI 解析破坏 */
  private buildFileUri(filePath: string, sha: string): vscode.Uri {
    const encoded = filePath.split('/').map(encodeURIComponent).join('/');
    return vscode.Uri.from({
      scheme: GitContentProvider.scheme,
      path: `/${encoded}`,
      query: `sha=${sha}`,
    });
  }

  /** 手动或自动刷新；rebase/amend 会改写历史，因此清空所有分页缓存 */
  private async refresh(): Promise<void> {
    if (this.disposed) return;
    this.sessions.clear();
    await this.bootstrap(this.currentRef || undefined);
  }

  /**
   * 监听 refs 变化触发刷新。
   * 只监听 .git 下体积很小、变化频率低的元数据，不监听 objects，
   * 避免大仓库下 watcher 自身成为 CPU 热点。
   */
  private setupWatcher(): void {
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(this.repoRoot, '.git/{HEAD,packed-refs,refs/**}'),
    );

    const schedule = (): void => this.scheduleRefresh();
    watcher.onDidChange(schedule, null, this.disposables);
    watcher.onDidCreate(schedule, null, this.disposables);
    watcher.onDidDelete(schedule, null, this.disposables);
    this.disposables.push(watcher);
  }

  /** 600ms 防抖；面板不可见时完全跳过，保证空闲 CPU 占用接近 0 */
  private scheduleRefresh(): void {
    if (this.disposed || !this.panel.visible) return;
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      void this.refresh();
    }, 600);
  }

  private post(msg: ToWebview): void {
    if (this.disposed) return;
    // 面板隐藏后 Webview 上下文已被销毁，postMessage 失败属于预期，静默忽略
    void this.panel.webview.postMessage(msg).then(undefined, () => undefined);
  }

  private postError(e: unknown): void {
    this.post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }

  /** 释放面板自身持有的资源；不重复 dispose panel，避免与 onDidDispose 递归 */
  private close(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (GitLogPanel.current === this) GitLogPanel.current = undefined;

    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = undefined;
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.sessions.clear();
  }
}

/**
 * 把面板落到下方的编辑器组，形成上下分屏；两者之间的分隔条由 VS Code 原生提供，可直接拖动调整高度。
 *
 * 为什么不用 splitEditorDown：该命令会把当前编辑器「复制」一份到下方组，多出一个多余标签；
 * moveEditorToBelowGroup 只做移动，且下方组不存在时会自动创建。
 */
async function movePanelToBelowGroup(panel: vscode.WebviewPanel): Promise<void> {
  // 先把焦点给到面板，否则命令可能作用到别的编辑器上
  panel.reveal(undefined, false);

  try {
    await vscode.commands.executeCommand('workbench.action.moveEditorToBelowGroup');
  } catch {
    // 个别布局或版本下命令不可用，保留当前位置即可，不影响功能
  }
}
