import * as vscode from 'vscode';

/**
 * 活动栏入口视图。
 *
 * VS Code 的活动栏图标本身不能直接绑定命令，只能挂在一个 View Container 上，
 * 所以这里用一个只有单条目的 TreeView 作为入口：点击图标后出现「打开 Git Log 面板」，
 * 再点一次即可打开编辑器区域的三栏面板。
 */
export class GitLogHomeProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  /** 允许外部在仓库切换等场景刷新入口文案 */
  refresh(): void {
    this.changed.fire();
  }

  getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): vscode.TreeItem[] {
    const item = new vscode.TreeItem('打开 Git Log 面板', vscode.TreeItemCollapsibleState.None);
    item.iconPath = new vscode.ThemeIcon('git-commit');
    item.description = '分支树 · 提交图谱 · 文件变更';
    item.tooltip = '在编辑器区域打开 Git Log 面板';
    // 点击条目直接触发打开命令
    item.command = { command: 'gitJetLog.open', title: '打开 Git Log 面板' };
    return [item];
  }
}
