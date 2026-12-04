import * as path from 'path';
import * as vscode from 'vscode';
import { GitCliService } from './git/gitService';
import { GitContentProvider } from './provider/gitContentProvider';
import { GitLogPanel } from './panel/gitLogPanel';
import { GitLogEntryViewProvider } from './views/gitLogHomeView';

/**
 * 扩展入口。
 *
 * 只做三件事：注册命令、注册 diff 内容提供者、接管面板的创建与销毁。
 * 所有 git 读取都发生在面板首次请求时（懒加载），激活阶段不做任何 IO，
 * 因此即使装了插件也不会有后台开销。
 */
export function activate(context: vscode.ExtensionContext): void {
  // 全局唯一的 diff 内容提供者；多仓库时通过 bind 切换数据源
  const contentProvider = new GitContentProvider();
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(GitContentProvider.scheme, contentProvider),
    contentProvider,
  );

  // 活动栏入口：图标不能直接绑命令，用 WebviewView 承接点击并自动拉起面板
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      GitLogEntryViewProvider.viewId,
      new GitLogEntryViewProvider(),
    ),
  );

  // diff 标题栏上的上一个/下一个文件
  context.subscriptions.push(
    vscode.commands.registerCommand('gitJetLog.diffPrevFile', () => GitLogPanel.navigateDiff(-1)),
    vscode.commands.registerCommand('gitJetLog.diffNextFile', () => GitLogPanel.navigateDiff(1)),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('gitJetLog.open', async () => {
      const repoRoot = await pickRepository();
      if (!repoRoot) {
        void vscode.window.showWarningMessage('Git JetLog：当前工作区未发现 Git 仓库。');
        return;
      }

      // 数据源与内容提供者保持同一仓库，否则 diff 会读错快照
      const git = new GitCliService(repoRoot);
      contentProvider.bind(git);
      await GitLogPanel.show(git, repoRoot, context.extensionUri);
    }),
  );

  // 扩展卸载时关闭面板，释放 Webview 与 watcher
  context.subscriptions.push({ dispose: () => GitLogPanel.disposeAll() });
}

export function deactivate(): void {
  GitLogPanel.disposeAll();
}

/** 找出当前工作区里可用的 Git 仓库；多根工作区时让用户选择 */
async function pickRepository(): Promise<string | undefined> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) return undefined;

  const roots: string[] = [];
  for (const folder of folders) {
    const root = await resolveGitRoot(folder.uri.fsPath);
    if (root && !roots.includes(root)) roots.push(root);
  }

  if (roots.length === 0) return undefined;
  if (roots.length === 1) return roots[0];

  const picked = await vscode.window.showQuickPick(
    roots.map((root) => ({ label: path.basename(root), description: root, root })),
    { placeHolder: '选择要查看的 Git 仓库' },
  );
  return picked?.root;
}

/** 用 rev-parse 确认目录确实在 Git 仓库内，并拿到仓库根目录 */
async function resolveGitRoot(cwd: string): Promise<string | undefined> {
  try {
    const out = await new GitCliService(cwd).run(['rev-parse', '--show-toplevel']);
    return out.trim() || undefined;
  } catch {
    return undefined;
  }
}
