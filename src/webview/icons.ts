// 文件树图标：按扩展名 / 目录名生成内联 SVG。
// 配色参考 Seti / Material Icon Theme，形状按类别区分，
// 纯色块在大列表里辨识度低，所以不同类别用不同轮廓。

/** 图标形状类别：同类文件共用轮廓，仅颜色不同 */
type IconKind = 'code' | 'config' | 'doc' | 'image' | 'shell' | 'archive' | 'plain';

interface IconMeta {
  color: string;
  kind: IconKind;
}

/** 扩展名 → 图标元信息（键为小写、不含点） */
const EXT_ICONS: Record<string, IconMeta> = {
  go: { color: '#00acd7', kind: 'code' },
  mod: { color: '#00acd7', kind: 'code' },
  sum: { color: '#00acd7', kind: 'code' },

  ts: { color: '#519aba', kind: 'code' },
  tsx: { color: '#519aba', kind: 'code' },
  mts: { color: '#519aba', kind: 'code' },
  cts: { color: '#519aba', kind: 'code' },
  js: { color: '#cbcb41', kind: 'code' },
  jsx: { color: '#cbcb41', kind: 'code' },
  mjs: { color: '#cbcb41', kind: 'code' },
  cjs: { color: '#cbcb41', kind: 'code' },
  vue: { color: '#42b883', kind: 'code' },
  svelte: { color: '#ff5a2e', kind: 'code' },
  java: { color: '#cc6e5e', kind: 'code' },
  kt: { color: '#a97bff', kind: 'code' },
  kts: { color: '#a97bff', kind: 'code' },
  py: { color: '#519aba', kind: 'code' },
  rs: { color: '#dea584', kind: 'code' },
  c: { color: '#519aba', kind: 'code' },
  h: { color: '#519aba', kind: 'code' },
  cc: { color: '#519aba', kind: 'code' },
  cpp: { color: '#519aba', kind: 'code' },
  hpp: { color: '#519aba', kind: 'code' },
  cs: { color: '#519aba', kind: 'code' },
  php: { color: '#a074c4', kind: 'code' },
  rb: { color: '#cc6e5e', kind: 'code' },
  swift: { color: '#e37933', kind: 'code' },
  dart: { color: '#42c8d6', kind: 'code' },
  proto: { color: '#519aba', kind: 'code' },
  sql: { color: '#9fc3d6', kind: 'code' },
  gradle: { color: '#42c8d6', kind: 'code' },

  json: { color: '#cbcb41', kind: 'config' },
  jsonc: { color: '#cbcb41', kind: 'config' },
  yaml: { color: '#cb6e4e', kind: 'config' },
  yml: { color: '#cb6e4e', kind: 'config' },
  toml: { color: '#9c6f4f', kind: 'config' },
  ini: { color: '#8c959f', kind: 'config' },
  conf: { color: '#8c959f', kind: 'config' },
  cfg: { color: '#8c959f', kind: 'config' },
  properties: { color: '#8c959f', kind: 'config' },
  lock: { color: '#cbcb41', kind: 'config' },
  env: { color: '#e3c05c', kind: 'config' },
  xml: { color: '#e37933', kind: 'config' },

  md: { color: '#519aba', kind: 'doc' },
  markdown: { color: '#519aba', kind: 'doc' },
  rst: { color: '#519aba', kind: 'doc' },
  adoc: { color: '#519aba', kind: 'doc' },
  txt: { color: '#8c959f', kind: 'doc' },
  log: { color: '#8c959f', kind: 'doc' },

  css: { color: '#519aba', kind: 'plain' },
  scss: { color: '#cc6e5e', kind: 'plain' },
  sass: { color: '#cc6e5e', kind: 'plain' },
  less: { color: '#519aba', kind: 'plain' },
  html: { color: '#e37933', kind: 'plain' },
  htm: { color: '#e37933', kind: 'plain' },

  png: { color: '#a074c4', kind: 'image' },
  jpg: { color: '#a074c4', kind: 'image' },
  jpeg: { color: '#a074c4', kind: 'image' },
  gif: { color: '#a074c4', kind: 'image' },
  svg: { color: '#ffb13b', kind: 'image' },
  ico: { color: '#a074c4', kind: 'image' },
  webp: { color: '#a074c4', kind: 'image' },
  bmp: { color: '#a074c4', kind: 'image' },

  sh: { color: '#89e051', kind: 'shell' },
  bash: { color: '#89e051', kind: 'shell' },
  zsh: { color: '#89e051', kind: 'shell' },
  fish: { color: '#89e051', kind: 'shell' },
  ps1: { color: '#89e051', kind: 'shell' },
  bat: { color: '#89e051', kind: 'shell' },
  cmd: { color: '#89e051', kind: 'shell' },

  zip: { color: '#8c959f', kind: 'archive' },
  tar: { color: '#8c959f', kind: 'archive' },
  gz: { color: '#8c959f', kind: 'archive' },
  rar: { color: '#8c959f', kind: 'archive' },
  '7z': { color: '#8c959f', kind: 'archive' },
  jar: { color: '#8c959f', kind: 'archive' },
};

/** 无扩展名或需要按完整文件名识别的文件 */
const NAME_ICONS: Record<string, IconMeta> = {
  dockerfile: { color: '#458ee6', kind: 'config' },
  makefile: { color: '#8c959f', kind: 'shell' },
  license: { color: '#c8cf52', kind: 'doc' },
  readme: { color: '#519aba', kind: 'doc' },
  '.gitignore': { color: '#e37933', kind: 'config' },
  '.gitattributes': { color: '#e37933', kind: 'config' },
  '.dockerignore': { color: '#458ee6', kind: 'config' },
  '.editorconfig': { color: '#8c959f', kind: 'config' },
  '.env': { color: '#e3c05c', kind: 'config' },
  'go.mod': { color: '#00acd7', kind: 'config' },
  'go.sum': { color: '#00acd7', kind: 'config' },
};

/** 未知类型的兜底样式 */
const DEFAULT_FILE: IconMeta = { color: '#8c959f', kind: 'plain' };

/** 目录默认色（JetBrains 黄） */
const DEFAULT_DIR_COLOR = '#d8a94e';

/** 常见目录名 → 主题色，让目录层级一眼能区分职责 */
const DIR_COLORS: Record<string, string> = {
  config: '#7f9cc0',
  configs: '#7f9cc0',
  conf: '#7f9cc0',
  '.config': '#7f9cc0',
  test: '#62a558',
  tests: '#62a558',
  '__tests__': '#62a558',
  spec: '#62a558',
  specs: '#62a558',
  e2e: '#62a558',
  docs: '#4f9cf0',
  doc: '#4f9cf0',
  documentation: '#4f9cf0',
  scripts: '#42c8d6',
  bin: '#42c8d6',
  api: '#b07cf0',
  assets: '#a074c4',
  static: '#a074c4',
  public: '#a074c4',
  images: '#a074c4',
  img: '#a074c4',
  node_modules: '#7a8189',
  vendor: '#7a8189',
  dist: '#7a8189',
  build: '#7a8189',
  out: '#7a8189',
  target: '#7a8189',
  '.github': '#e37933',
  '.git': '#e37933',
  '.vscode': '#4f9cf0',
  '.idea': '#4f9cf0',
};

/** 取扩展名；以点开头的隐藏文件返回空串，交给文件名映射处理 */
function extOf(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx <= 0 ? '' : name.slice(idx + 1).toLowerCase();
}

// ---------- 各形状的 SVG 生成器 ----------

/** 代码文件：</> 轮廓，颜色代表语言 */
function codeSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5.6 4.3 2.4 8l3.2 3.7"/><path d="M10.4 4.3 13.6 8l-3.2 3.7"/><path d="M9.2 3.6 6.8 12.4" opacity=".55"/></svg>`;
}

/** 配置文件：花括号轮廓，表示结构化配置 */
function configSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6.1 2.9h-.6c-.9 0-1.35.5-1.35 1.4v1.5c0 .85-.5 1.3-1.35 1.55v.3c.85.25 1.35.7 1.35 1.55v1.5c0 .9.45 1.4 1.35 1.4h.6"/><path d="M9.9 2.9h.6c.9 0 1.35.5 1.35 1.4v1.5c0 .85.5 1.3 1.35 1.55v.3c-.85.25-1.35.7-1.35 1.55v1.5c0 .9-.45 1.4-1.35 1.4h-.6"/></svg>`;
}

/** 文档：折角纸张 + 两条正文线 */
function docSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15"><path d="M3.5 1.8h5.1l3.9 3.8v8.6h-9z" fill="${color}"/><path d="M8.6 1.8v3.8h3.9" fill="#fff" opacity=".35"/><path d="M5.7 9h4.6M5.7 11h4.6" stroke="#fff" stroke-width="1.1" stroke-linecap="round" opacity=".8"/></svg>`;
}

/** 普通文件：折角纸张 */
function plainSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15"><path d="M3.5 1.8h5.1l3.9 3.8v8.6h-9z" fill="${color}"/><path d="M8.6 1.8v3.8h3.9" fill="#fff" opacity=".35"/></svg>`;
}

/** 图片：相框 + 山形 */
function imageSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15"><rect x="2.2" y="3.3" width="11.6" height="9.4" rx="1.5" fill="${color}"/><circle cx="5.9" cy="6.6" r="1.15" fill="#fff" opacity=".9"/><path d="M3.4 11.6 6.4 8.2l1.9 1.9 2.2-2.4 2.3 3.9z" fill="#fff" opacity=".65"/></svg>`;
}

/** 终端脚本：提示符 >_ */
function shellSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15"><rect x="1.8" y="2.6" width="12.4" height="10.8" rx="1.6" fill="${color}"/><path d="M4.5 6.1 6.6 8l-2.1 1.9M8.2 10.1h3.3" stroke="#1e1f22" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
}

/** 压缩包：盒体 + 封条 */
function archiveSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15"><rect x="2.4" y="3" width="11.2" height="2.6" rx="1" fill="${color}"/><path d="M3.2 6.2h9.6v6.4c0 .8-.6 1.4-1.4 1.4H4.6c-.8 0-1.4-.6-1.4-1.4z" fill="${color}" opacity=".85"/><rect x="7.1" y="6.2" width="1.8" height="3.6" fill="#fff" opacity=".6"/></svg>`;
}

const KIND_RENDERERS: Record<IconKind, (color: string) => string> = {
  code: codeSvg,
  config: configSvg,
  doc: docSvg,
  plain: plainSvg,
  image: imageSvg,
  shell: shellSvg,
  archive: archiveSvg,
};

/** 根据文件名返回文件图标 SVG */
export function fileIcon(name: string): string {
  const lower = name.toLowerCase();
  const meta = NAME_ICONS[lower] ?? EXT_ICONS[extOf(lower)] ?? DEFAULT_FILE;
  return KIND_RENDERERS[meta.kind](meta.color);
}

/** 折叠态文件夹：经典形状，下半部加一层高光 */
function folderClosedSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15"><path d="M1.6 4.2c0-.72.58-1.3 1.3-1.3h3.1c.35 0 .68.14.93.38l1.17 1.17h4.4c.72 0 1.3.58 1.3 1.3v6.05c0 .72-.58 1.3-1.3 1.3H2.9c-.72 0-1.3-.58-1.3-1.3z" fill="${color}"/><path d="M1.6 6.7h12.8v4.95c0 .72-.58 1.3-1.3 1.3H2.9c-.72 0-1.3-.58-1.3-1.3z" fill="#fff" opacity=".18"/></svg>`;
}

/** 展开态文件夹：后板压暗 + 向前倾斜的亮色前盖，与 IDEA 的打开文件夹观感一致 */
function folderOpenSvg(color: string): string {
  return `<svg viewBox="0 0 16 16" width="15" height="15"><path d="M1.6 3.9c0-.7.57-1.27 1.27-1.27h3.05c.34 0 .67.14.91.38l1.15 1.15h4.35c.7 0 1.27.57 1.27 1.27v1.5H1.6z" fill="${color}" opacity=".5"/><path d="M2.95 6.15h11.75c.55 0 .95.53.8 1.06l-1.12 4.3a1 1 0 0 1-.96.74H1.9c-.55 0-.95-.53-.8-1.06l1.12-4.3a1 1 0 0 1 .96-.74z" fill="${color}"/><path d="M2.95 6.15h11.75c.55 0 .95.53.8 1.06l-.28 1.08H2.5l.28-1.08a1 1 0 0 1 .96-.74z" fill="#fff" opacity=".22"/></svg>`;
}

/** 根据目录名返回折叠 / 展开两套图标 */
export function folderIconPair(name: string): { closed: string; open: string } {
  const color = DIR_COLORS[name.toLowerCase()] ?? DEFAULT_DIR_COLOR;
  return { closed: folderClosedSvg(color), open: folderOpenSvg(color) };
}
