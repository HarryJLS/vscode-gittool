// 构建脚本：用 esbuild 分别打包扩展端（node/cjs）和 Webview 前端（browser/iife）。
// 选择 esbuild 而非 webpack：启动快、产物小，符合本插件低资源占用的目标。
const esbuild = require('esbuild');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** 两端共用的构建参数 */
const shared = {
  bundle: true,
  minify: production,
  sourcemap: !production,
  logLevel: 'info',
  target: 'es2022',
};

async function main() {
  const contexts = await Promise.all([
    // 扩展宿主进程运行，vscode 模块由宿主注入，必须 external
    esbuild.context({
      ...shared,
      entryPoints: ['src/extension.ts'],
      outfile: 'out/extension.js',
      format: 'cjs',
      platform: 'node',
      external: ['vscode'],
    }),
    // Webview 运行在独立的渲染进程，只能使用浏览器 API
    esbuild.context({
      ...shared,
      entryPoints: ['src/webview/main.ts'],
      outfile: 'out/webview/main.js',
      format: 'iife',
      platform: 'browser',
    }),
    // 左侧 Commit 工具窗口 Webview 前端
    esbuild.context({
      ...shared,
      entryPoints: ['src/webview/commitMain.ts'],
      outfile: 'out/webview/commitMain.js',
      format: 'iife',
      platform: 'browser',
    }),
  ]);

  if (watch) {
    await Promise.all(contexts.map((c) => c.watch()));
    console.log('[esbuild] watching...');
  } else {
    await Promise.all(contexts.map((c) => c.rebuild()));
    await Promise.all(contexts.map((c) => c.dispose()));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
