import {flattenNodes} from './editor-utils';
import type {MapNode, MindMapDocument} from './model';
import type {PdfBounds} from './pdf-export';

export interface ExportMap {
  root: MapNode;
  layout?: string;
  mwFollowHostAppearance?: boolean;
}

export interface RenderedNode extends Pick<PdfBounds,'width'|'height'> {
  left: number;
  top: number;
  getData(key: 'hyperlink'): string | undefined;
  children?: RenderedNode[];
}

// Narrow the untyped engine interface at the export boundary.
export interface ExportEngine {
  getData(withConfig: true): ExportMap;
  getCustomThemeConfig(): unknown;
  opt: {rainbowLinesConfig?: {open?: boolean}};
  on(event: 'node_tree_render_end', fn: () => void): void;
  off(event: 'node_tree_render_end', fn: () => void): void;
  draw: {node: SVGElement; bbox(): PdfBounds};
  renderer: {root: RenderedNode};
  themeConfig: {backgroundColor: string};
  doExport: {
    png(name: string): Promise<string | null>;
    getSvgData(): Promise<{node: {css(key: string, value: string): void; svg(): string}}>;
  };
}

/** Start with the engine's focused tree (image aliases already resolved), never the merged save document. */
export function branchExportDocument(map: ExportMap, focused: string): MindMapDocument {
  if (!focused || map.root?.data?.uid !== focused) throw new Error('聚焦分支已改变，请重新导出');
  const root = structuredClone(map.root);
  const data = flattenNodes(root).map(({node}) => (node as MapNode).data as Record<string,unknown>);
  const ids = new Set(data.map(item => item.uid).filter(uid => typeof uid === 'string' && uid));
  for (const item of data) {
    delete item.imgMap;
    if (!ids.has(item.nodeLink)) delete item.nodeLink;
    // Link labels/styles use target IDs, while endpoint and control arrays use the target index.
    const targets: unknown[] = Array.isArray(item.associativeLineTargets) ? item.associativeLineTargets : [];
    for (const field of ['associativeLineTargets','associativeLinePoint','associativeLineTargetControlOffsets']) {
      if (Array.isArray(item[field])) item[field] = item[field].filter((_: unknown, i: number) => ids.has(targets[i]));
      else delete item[field];
    }
    for (const field of ['associativeLineText','associativeLineStyle']) {
      const values = item[field];
      if (values && typeof values === 'object') item[field] = Object.fromEntries(Object.entries(values).filter(([uid]) => ids.has(uid)));
      else delete item[field];
    }
  }
  return {schemaVersion:1, map:{root, ...(typeof map.layout === 'string' ? {layout:map.layout} : {})}};
}
