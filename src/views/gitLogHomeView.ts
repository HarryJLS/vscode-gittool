import * as vscode from 'vscode';

/**
 * 活动栏入口视图。
 *
 * VS Code 不允许活动栏图标直接绑定命令，只能挂一个 View Container。
 * 这里挂一个极简 WebviewView：只要它被显示，就立刻打开（或聚焦）编辑器区的 Git Log 面板，
 * 用户点一次图标即可看到提交记录，不必再在侧边栏点一次按钮。
 */
export class GitLogEntryViewProvider implements vscode.WebviewViewProvider {
  static readonly viewId = 'gitJetLog.home';

  resolveWebviewView(view: vscode.WebviewView): void {
    // 不需要脚本，但要允许 command: 链接，作为面板被关掉后的兜底入口
    view.webview.options = { enableScripts: false, enableCommandUris: true };
    view.webview.html = placeholderHtml();

    // 面板被关掉后再点图标，视图会重新变为可见，此时再次拉起面板
    view.onDidChangeVisibility(() => {
      if (view.visible) openPanel();
    });

    // 排到下一个事件循环，等视图本身完成初始化后再打开面板，避免命令被丢弃
    setTimeout(openPanel, 0);
  }
}

function openPanel(): void {
  void vscode.commands.executeCommand('gitJetLog.open');
}

/** 侧边栏只保留一句状态说明，真正的界面在编辑器区面板里 */
function placeholderHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8" />
<style>
  body {
    margin: 0;
    padding: 14px;
    font-family: var(--vscode-font-family, sans-serif);
    font-size: 12px;
    line-height: 1.7;
    color: var(--vscode-descriptionForeground, #9aa0a6);
  }
  b { color: var(--vscode-foreground, #ccc); font-weight: 600; }
  a { color: var(--vscode-textLink-foreground, #4daafc); text-decoration: none; }
  a:hover { text-decoration: underline; }
</style></head>
<body>
  <b>Git JetLog</b><br />
  提交面板已在下方的编辑器组打开。<br />
  若未出现，<a href="command:gitJetLog.open">点此打开面板</a>，<br />
  或确认当前工作区是一个 Git 仓库。
</body></html>`;
}
