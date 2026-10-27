const record = (value: any): value is Record<string, any> => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Clone a validated native map for insertion without breaking internal links.
 * Only actual nodes and their generalizations own identities; unknown metadata
 * may contain uid-like strings and must remain unchanged. Document validation
 * and rendering sanitization remain the caller's responsibility.
 */
export function cloneImportedMap(map: any, idFactory: () => string = () => crypto.randomUUID()): any {
  const copy = structuredClone(map);
  const dataList: Record<string, any>[] = [];
  const seen = new Set<object>();
  const pending: any[] = [copy?.root];
  while (pending.length) {
    const node = pending.pop();
    if (!record(node) || seen.has(node)) continue;
    seen.add(node);
    const data = record(node.data) ? node.data : node;
    if (typeof data.text !== 'string') continue;
    dataList.push(data);
    // Current engine generalizations store flat node data. Accept the wrapped
    // form too, without changing its representation during import.
    const summaries = Array.isArray(data.generalization) ? data.generalization : [data.generalization];
    for (let n = summaries.length - 1; n >= 0; n--) pending.push(summaries[n]);
    if (Array.isArray(node.children)) {
      for (let n = node.children.length - 1; n >= 0; n--) pending.push(node.children[n]);
    }
  }

  const sourceIds = new Set<string>();
  for (const data of dataList) {
    if (typeof data.uid !== 'string' || !data.uid) continue;
    if (sourceIds.has(data.uid)) throw new Error('导入文件包含重复的节点 ID，无法安全重映射引用');
    sourceIds.add(data.uid);
  }
  const reservedIds = new Set(sourceIds);
  for (const data of dataList) {
    // Keep unresolved external references unresolved, even with an injected
    // ID factory: a newly generated ID must not accidentally capture one.
    if (Array.isArray(data.associativeLineTargets)) {
      for (const target of data.associativeLineTargets) if (typeof target === 'string') reservedIds.add(target);
    }
    if (typeof data.nodeLink === 'string') reservedIds.add(data.nodeLink);
    for (const field of ['associativeLineText', 'associativeLineStyle']) {
      if (record(data[field])) for (const target of Object.keys(data[field])) reservedIds.add(target);
    }
  }

  const remap = new Map<string, string>();
  for (const data of dataList) {
    const next = idFactory();
    if (typeof next !== 'string' || !next || reservedIds.has(next)) throw new Error('无法生成唯一的新节点 ID');
    reservedIds.add(next);
    if (typeof data.uid === 'string' && data.uid) remap.set(data.uid, next);
    data.uid = next;
  }
  const reference = (value: any) => typeof value === 'string' ? remap.get(value) ?? value : value;
  for (const data of dataList) {
    if (Array.isArray(data.associativeLineTargets)) data.associativeLineTargets = data.associativeLineTargets.map(reference);
    for (const field of ['associativeLineText', 'associativeLineStyle']) {
      if (record(data[field])) data[field] = Object.fromEntries(Object.entries(data[field]).map(([key, value]) => [reference(key), value]));
    }
    // nodeLink has no object-schema implementation in the installed engine;
    // remap its direct UID form, preserving future object variants verbatim.
    if (typeof data.nodeLink === 'string') data.nodeLink = reference(data.nodeLink);
    // associativeLinePoint and associativeLineTargetControlOffsets are indexed
    // alongside associativeLineTargets, so they retain their order and values.
  }
  return copy;
}
