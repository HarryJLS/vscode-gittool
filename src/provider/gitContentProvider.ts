import * as vscode from 'vscode';
import type { IGitService } from '../git/gitService';

/** 表示"空树"的哨兵值：新增文件的 diff 左侧用它生成空内容 */
export const EMPTY_TREE_REF = 'EMPTY';

/** 单文件内容上限，超过就不再预览，防止大文件把渲染进程内存打满 */
const MAX_CONTENT_BYTES = 1_500_000;

/**
 * 为原生 diff 编辑器提供某个提交快照下的文件内容。
 *
 * 复用 VS Code 内置的 diff 视图，而不是自己在 Webview 里渲染 diff：
 * 内置视图由 IDE 统一管理生命周期，几乎不额外占用内存，也是本插件
 * 能做到低内存的关键取舍之一。
 *
 * URI 形态：git-jetlog:/<path>?sha=<hash|EMPTY>
 */
export class GitContentProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  static readonly scheme = 'git-jetlog';

  /** 小型 LRU 缓存：反复点同一个文件时避免重复解析，同时设上限防止无限增长 */
  private readonly cache = new Map<string, string>();
  private static readonly CACHE_LIMIT = 64;
  /** 当前绑定的仓库；多根工作区切换仓库时由外部重绑，避免注册多个同名 scheme */
  private git: IGitService | undefined;

  /** 绑定（或切换）数据源。切换仓库时清空缓存，防止 sha 冲突读到旧内容 */
  bind(git: IGitService): void {
    this.git = git;
    this.cache.clear();
  }

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const sha = new URLSearchParams(uri.query).get('sha') ?? '';
    const filePath = uri.path.replace(/^\//, '');

    if (!sha || sha === EMPTY_TREE_REF) return '';

    // 取局部引用，避免 await 期间 this.git 被切换导致的一致性问题
    const git = this.git;
    if (!git) return '// 尚未绑定仓库';

    const immutableSha = /^[\da-f]{40,64}$/i.test(sha);
    const key = `${sha}:${filePath}`;
    if (immutableSha) {
      const cached = this.cache.get(key);
      if (cached !== undefined) {
        // 命中后挪到队尾，维持 LRU 顺序
        this.cache.delete(key);
        this.cache.set(key, cached);
        return cached;
      }
    }

    let content: string;
    try {
      content = await git.run(['show', `${sha}:${filePath}`]);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      return `// 无法读取该文件在 ${sha.slice(0, 7)} 中的内容\n// ${reason}`;
    }

    // 二进制内容含 NUL 字符，转文本没有意义，也不该进缓存
    if (content.includes('\u0000')) {
      return '// 二进制文件，无法以文本形式预览';
    }
    if (content.length > MAX_CONTENT_BYTES) {
      return `// 文件约 ${Math.round(content.length / 1024)} KB，超过预览上限，已跳过以节省内存`;
    }

    if (immutableSha) {
      this.cache.set(key, content);
      if (this.cache.size > GitContentProvider.CACHE_LIMIT) {
        const oldest = this.cache.keys().next().value;
        if (oldest !== undefined) this.cache.delete(oldest);
      }
    }
    return content;
  }

  dispose(): void {
    this.cache.clear();
  }
}
