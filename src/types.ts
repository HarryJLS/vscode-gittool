/**
 * 扩展端与 Webview 前端共享的数据契约。
 * 这里只放纯数据结构，避免把 Node / VS Code 类型带进渲染进程。
 */

/** 分支或引用条目（左侧分支树） */
export interface BranchRef {
  /** 展示用短名：master、origin/master */
  name: string;
  /** 完整 ref：refs/heads/master */
  fullName: string;
  hash: string;
  isRemote: boolean;
  isCurrent: boolean;
  /** 上游分支短名，无则空串 */
  upstream: string;
  /** 领先上游的提交数 */
  ahead: number;
  /** 落后上游的提交数 */
  behind: number;
}

/** 原始提交数据，来自 git log */
export interface Commit {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  email: string;
  /** ISO8601 时间串 */
  date: string;
  subject: string;
  /** %D 装饰解析结果，例如 ["HEAD -> master", "origin/master"] */
  refs: string[];
}

/** graph 线段：从 (lane, fromY) 连到 (toLane, toY) */
export interface GraphLine {
  lane: number;
  color: number;
  fromY: 0 | 0.5;
  toLane: number;
  toY: 0.5 | 1;
}

/** 单行 graph 描述 */
export interface GraphInfo {
  nodeLane: number;
  nodeColor: number;
  laneCount: number;
  lines: GraphLine[];
}

/** 提交列表的一行 = 提交数据 + graph 布局 */
export interface LogRow extends Commit {
  graph: GraphInfo;
}

/** 文件变更类型，对应 git diff-tree 的 --name-status 首字母 */
export type ChangeStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U';

/** 右侧文件树节点 */
export interface FileNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  status?: ChangeStatus;
  /** 重命名/复制前的旧路径，用于 diff 左侧取正确快照 */
  oldPath?: string;
  children?: FileNode[];
}

/** 扩展 → Webview 的消息 */
export type ToWebview =
  | { type: 'init'; repoName: string; branches: BranchRef[]; currentRef: string }
  | { type: 'commits'; ref: string; rows: LogRow[]; hasMore: boolean; reset: boolean }
  | { type: 'files'; hash: string; files: FileNode[]; fileCount: number }
  | { type: 'revealCommit'; hash: string; file?: string }
  | { type: 'loading'; on: boolean }
  | { type: 'error'; message: string };

/** 左侧工具栏可执行的 Git 命令 */
export type GitCommand = 'refresh' | 'fetch' | 'pull' | 'push';

/** 分支上的右键操作 */
export type BranchAction =
  | 'checkout'
  | 'create'
  | 'delete'
  | 'rename'
  | 'merge'
  | 'update'
  | 'push';

/** Webview → 扩展的消息 */
export type FromWebview =
  | { type: 'ready' }
  | { type: 'setRef'; ref: string }
  | { type: 'loadMore'; ref: string }
  | { type: 'selectCommit'; hash: string; parents: string[] }
  | { type: 'openDiff'; hash: string; parent: string; file: string; oldPath?: string }
  | { type: 'refresh' }
  | { type: 'gitCommand'; command: GitCommand }
  | { type: 'branchAction'; action: BranchAction; branch: string };
