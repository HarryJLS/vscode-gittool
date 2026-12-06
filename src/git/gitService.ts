import { spawn } from 'child_process';

/**
 * git 读取能力的抽象。
 *
 * 当前由 spawn git CLI 实现。之所以抽象成接口，是因为将来若遇到超大仓库
 * （百万级 commit 且无 commit-graph），可以把这一层换成 Rust + libgit2 的
 * 原生实现，而面板生命周期、graph 布局、Webview 渲染完全不需要改动。
 */
export interface IGitService {
  /** 仓库工作区根目录 */
  readonly root: string;
  /** 执行 git 命令，返回 stdout 文本；失败抛 GitError */
  run(args: string[], input?: string): Promise<string>;
}

/** git 命令执行失败，携带 stderr 便于上层提示用户 */
export class GitError extends Error {
  constructor(message: string, readonly code: number) {
    super(message);
    this.name = 'GitError';
  }
}

/**
 * 基于 git CLI 的实现。
 *
 * 低资源占用的关键点：
 * 1. 所有命令串行执行，避免并发拉起大量 git 进程拉高 CPU 与内存峰值；
 * 2. GIT_OPTIONAL_LOCKS=0，只读操作不去抢仓库锁，不影响用户正常写操作；
 * 3. 调用方通过 --max-count 分页，单次只产出固定条数，内存可控。
 */
export class GitCliService implements IGitService {
  /** 串行队列：上一个命令结束后才启动下一个 */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(readonly root: string) {}

  run(args: string[], input?: string): Promise<string> {
    const next = this.chain.then(() => this.exec(args, input));
    // 吞掉错误，保证单个命令失败不会让后续队列永久卡死
    this.chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private exec(args: string[], input?: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(
        'git',
        [
          // 关闭路径转义，否则中文/空格路径会被输出成八进制转义串
          '-c',
          'core.quotepath=false',
          // 明确禁用分页器，避免在特殊环境下挂起等待输入
          '-c',
          'core.pager=cat',
          ...args,
        ],
        {
          cwd: this.root,
          windowsHide: true,
          env: {
            ...process.env,
            // 固定为 C locale，避免本地化文案影响输出解析
            LC_ALL: 'C',
            // 只读操作不写入可选锁文件
            GIT_OPTIONAL_LOCKS: '0',
            // 禁止任何交互式凭据提示，否则可能长时间挂起
            GIT_TERMINAL_PROMPT: '0',
          },
        },
      );

      const out: Buffer[] = [];
      let err = '';

      child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => {
        // 限制错误输出长度，避免异常场景下无限增长
        if (err.length < 8192) err += chunk.toString('utf8');
      });
      child.on('error', reject);
      // blame --contents - 读取编辑器当前内容，包含尚未保存的修改。
      child.stdin.on('error', () => undefined);
      child.stdin.end(input);
      child.on('close', (code) => {
        if (code === 0) {
          resolve(Buffer.concat(out).toString('utf8'));
        } else {
          reject(new GitError(err.trim() || `git 进程以退出码 ${code} 结束`, code ?? -1));
        }
      });
    });
  }
}
