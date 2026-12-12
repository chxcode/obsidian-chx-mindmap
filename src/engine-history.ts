import type {MapNode, NodeData} from './model';

interface EngineHistory {
  exec(name: string, ...args: unknown[]): void;
  getCopyData(): MapNode | null;
  originAddHistory(): void;
}

const singleInsert = new Set(['INSERT_NODE','INSERT_CHILD_NODE','INSERT_PARENT_NODE']);
const multiInsert = new Set(['INSERT_MULTI_NODE','INSERT_MULTI_CHILD_NODE']);

export function stabilizeEditHistory(
  history: EngineHistory, doc: Document, defaultLabels: readonly string[],
  canRemove: (targets:unknown) => boolean
): void {
  const paragraph = doc.createElement('p');
  const asParagraph = (value: string) => {
    paragraph.textContent = value;
    return paragraph.outerHTML;
  };
  const defaultTitles = new Map(defaultLabels.map(label => [label, asParagraph(label)]));
  function prepareTitle(data: NodeData): NodeData {
    if (data.richText || typeof data.text !== 'string') return data;
    const prepared: NodeData = {...data, text: asParagraph(data.text), richText: true};
    delete prepared.resetRichText;
    return prepared;
  }
  function prepareBranch(node: MapNode): MapNode {
    const branch = {...node, data: prepareTitle(node.data)};
    if (node.children) branch.children = node.children.map(prepareBranch);
    return branch;
  }

  // History and save both use this copy. Discard transient edit-box state.
  // The renderer supplies the default label itself, based on each parent's
  // depth, and turns it into a paragraph on the first asynchronous render.
  const copy = history.getCopyData.bind(history);
  history.getCopyData = () => {
    const tree = copy();
    if (!tree) return tree;
    const visit = (node: MapNode) => {
      if (typeof node.inserting === 'boolean') {
        delete node.inserting;
        const data = node.data;
        const title = defaultTitles.get(data.text);
        if (title !== undefined && data.richText && data.resetRichText) {
          data.text = title;
          delete data.resetRichText;
        }
      }
      node.children?.forEach(visit);
    };
    visit(tree);
    return tree;
  };

  // Capture insertion at the command boundary, before a fast undo can beat
  // the engine's history timer. Undo/redo are never asked to create history.
  const exec = history.exec.bind(history);
  history.exec = (name,...args) => {
    // The engine binds keyboard shortcuts directly to exec, bypassing toolbar handlers.
    // A cut takes a callback as its first argument and always uses the current selection.
    if (name === 'REMOVE_NODE' || name === 'REMOVE_CURRENT_NODE' || name === 'CUT_NODE') {
      if (!canRemove(name === 'CUT_NODE' ? undefined : args[0])) return;
      history.originAddHistory();
      exec(name,...args);
      history.originAddHistory();
      return;
    }
    const single = singleInsert.has(name);
    if (!single && !multiInsert.has(name)) return exec(name,...args);
    if (single && args[2]) args[2] = prepareTitle(args[2] as NodeData);
    const branchIndex = single ? 3 : 1;
    const branches = args[branchIndex];
    if (Array.isArray(branches)) args[branchIndex] = branches.map(prepareBranch);
    history.originAddHistory();
    exec(name,...args);
    history.originAddHistory();
  };
}
