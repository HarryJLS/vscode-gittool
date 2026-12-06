# Git JetLog

复刻 JetBrains IDE「Git Log」三栏视图的 VS Code 插件：左侧分支树、中间提交列表（带分支图谱）、右侧文件变更树，点击文件用 VS Code 原生 diff 打开对比。

设计目标是**低内存、低 CPU**，不做 GitLens 那种全仓库索引和后台常驻分析。

## 功能

- 三栏布局：分支树 / 提交列表 + 图谱 / 文件变更树
- 分支分组：HEAD、Local、Remote，显示 ahead/behind 计数
- 分支操作：右键检出、新建、重命名、删除、复制分支名
- 顶部工具栏：刷新、fetch、pull、push（写操作先确认）
- 提交图谱：自研 lane 布局算法，支持分叉与合并，颜色区分分支
- 分页加载：滚动到底自动加载下一页，图谱连线跨页连续
- 文件变更树：按层级展开，修改蓝、新增绿、删除红、重命名橙
- 点击文件在上方编辑器组用原生 diff 打开，标题栏可上下切换变更文件
- 编辑器代码区、行号左侧右键开启/关闭 Git Blame，行首仅显示日期与作者；按日期着色，最新日期最绿
- 点击 Blame 对应行的行首，或通过悬浮提示的链接，联动下方 Git Log 高亮提交及对应变更文件，并滚动到目标
- Blame 基于编辑器当前内容，未保存的修改显示「尚未提交」，不会跳转到旧提交
- 仓库 refs 变化时防抖自动刷新

## 低资源设计

| 措施 | 效果 |
|---|---|
| Webview 单例 + `retainContextWhenHidden: false` | 面板切走后上下文直接销毁，内存随面板释放 |
| 虚拟滚动 | 无论多少提交，DOM 节点恒定在「一屏 + 缓冲」（实测 273 行数据仅 37–45 个节点） |
| 纯 `git` CLI 子进程，无 native 依赖 | 不使用 nodegit / libgit2，安装包小、无多平台编译 |
| `--max-count` 分页 | 单次只产出固定条数，内存不随仓库规模增长 |
| 命令串行队列 | 避免并发拉起大量 git 进程造成 CPU 峰值 |
| `GIT_OPTIONAL_LOCKS=0` | 只读操作不抢仓库锁，不影响正常写操作 |
| `.git` 元数据 watcher + 600ms 防抖 | 零轮询，空闲时 CPU 接近 0 |
| 面板不可见时不刷新 | 切到后台完全停止工作 |
| 原生 diff 编辑器 | 不自行渲染 diff，内存交给 IDE 统一管理 |

## 使用

1. 打开一个 Git 仓库
2. 点击活动栏（左侧图标栏）的 **Git JetLog** 图标，再点击侧边栏里的「打开 Git Log 面板」
3. 也可以从命令面板执行 `Git JetLog: 打开 Git Log 面板`
4. 或点击编辑器标题栏右侧的 git 图标

### Git Blame 与提交联动

1. 打开 Git 已跟踪的文件，在代码区或行号处右键，选择 **Git JetLog: 开启/关闭 Git Blame**。
2. 保留 VS Code 原生行号栏，按「原生行号、日期与作者、代码」排列，注释列按当前文件最长的显示姓名收窄；相同日期使用相同色块，最新日期最绿，较早日期逐渐变淡。悬浮可查看完整提交 hash 和说明。
3. 点击对应行行首，或悬浮后点击 **在 Git Log 中查看此提交**。也可以在编辑器右键菜单选择 **在 Git Log 中查看此行提交**。
4. 下方 Git Log 高亮对应提交，右侧展开目录、高亮对应文件并滚动到可见位置。文件重命名后按提交时的历史路径定位。点击文件继续使用原有的 diff 和上一个/下一个文件功能。
5. 再次执行 **开启/关闭 Git Blame** 可关闭当前文件的注释。Blame 不修改原生行号设置或栏宽，普通、相对、间隔行号和原生选行、右键、折叠操作均由 VS Code 管理。

VS Code 公开扩展 API 不支持在原生行号栏左侧插入自定义文本列，因此 Blame 使用原生行首装饰显示在行号右侧。

点击注释后，下方提交列表和右侧文件使用不透明的选中背景，避免透明主题下高亮被背景图片淹没；侧边 Blame 保持日期配色和普通字体。合并提交的说明、作者和日期淡化显示，便于区分普通提交。分支图标与提交标签遵循 JetBrains 官网 Log tab 的颜色语义：当前 HEAD 黄色、本地绿色、远程紫色。

已加载的提交直接定位；目标未加载时，面板显示以该提交为起点的一页历史，标题为「提交 `<短 hash>`」，不会检出分支。切回左侧分支可恢复分支历史。未提交行没有可跳转的记录。

Blame 仅在主动开启后读取，编辑时使用 600ms 防抖，滚动时仅装饰可见行；关闭文件或注释后释放缓存和 watcher。超过 1.5 MB 或 20000 行的文件跳过 Blame。

## 配置

| 配置项 | 默认 | 说明 |
|---|---|---|
| `gitJetLog.pageSize` | 200 | 每次加载的提交条数，越大首次加载越慢 |
| `gitJetLog.autoRefresh` | true | refs 变化时自动刷新（仅面板可见时生效） |
| `gitJetLog.openInBelowGroup` | true | 打开时放入下方编辑器组，形成上下分屏；分隔条可拖动调整高度 |

## 已知取舍

- **面板切走再回来会重新加载**：这是 `retainContextWhenHidden: false` 的代价。换来的是切走后内存立即释放，符合低内存目标。
- **合并提交只对比第一父**：与 JetBrains 行为一致，避免合并点文件列表翻倍。
- **图谱算法假设父提交在子提交之后**：由 `git log --date-order` 保证。

## 发布

推送 `v*` 标签即可触发 GitHub Actions 构建并发布：

```bash
# 先把 package.json 的 version 改成 0.2.1，更新 CHANGELOG，提交后再打标签
git tag v0.2.1
git push origin v0.2.1
```

流水线会校验标签与 `package.json` 版本是否一致，然后构建 vsix 并上传到 GitHub Release，可直接从 Releases 页面下载安装。

也可以在 Actions 页面手动触发 `Release VSIX`，用当前 `package.json` 的版本号重发或补发。

## 开发

```bash
npm install
npm run compile   # 构建扩展与 Webview
npm run watch     # 开发模式
npm run typecheck # 类型检查
npm test          # Git Blame 归属与提交跳转回归测试
npm run package   # 生产构建 + 打包 vsix
```

在 VS Code 中按 `F5` 直接启动调试。

## 目录结构

```
src/
  extension.ts              入口：命令注册、仓库选择
  types.ts                  扩展端与 Webview 共享的数据契约
  git/
    gitService.ts           git CLI 封装（IGitService 抽象，可替换为 Rust 实现）
    logParser.ts            git log 输出解析
    graphLayout.ts          提交图谱 lane 布局算法
    branches.ts             分支列表（单次 for-each-ref，含 ahead/behind）
    fileTree.ts             文件变更与目录树构建
  panel/
    gitLogPanel.ts          面板生命周期、消息路由、watcher
    html.ts                 Webview HTML 骨架与 CSP
  provider/
    gitContentProvider.ts   提交快照的文件内容（供原生 diff 使用）
  webview/
    main.ts                 前端：虚拟滚动、图谱渲染、三栏交互
media/
  style.css                 主题自适应样式
```

## 关于 Rust

`IGitService` 已把 git 读取抽象成接口。默认实现是 git CLI。如果将来遇到超大仓库（百万级 commit 且无 commit-graph）导致 `git log` 超过数百毫秒，可以新增一个基于 Rust + libgit2 的实现替换该接口，上层面板、图谱布局、Webview 均无需改动。

当前不引入 Rust 的原因：瓶颈主要在 Webview 渲染（已用虚拟滚动解决）和刷新频率（已用 watcher 防抖解决），而不在 git 调用本身；native 模块反而会带来多平台预编译、安装包膨胀和 panic 拖垮扩展宿主的问题。
