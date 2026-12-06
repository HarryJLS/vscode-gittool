import type { BranchRef } from '../types';

/** JetBrains Log：HEAD 黄色、本地绿色、远程紫色。名称中的斜杠不代表远程分支。 */
export function refPresentation(ref: string, branches: BranchRef[]): { text: string; kind: string } {
  if (ref === 'HEAD' || ref.startsWith('HEAD -> ')) return { text: 'HEAD', kind: 'head' };
  if (ref.startsWith('tag: ')) return { text: ref.slice(5), kind: 'tag' };
  const known = branches.find((branch) => branch.name === ref);
  const isRemote = known ? known.isRemote : branches.some((branch) => branch.isRemote
    && ref.startsWith(`${branch.name.split('/')[0]}/`));
  return { text: ref, kind: isRemote ? 'remote' : 'branch' };
}
