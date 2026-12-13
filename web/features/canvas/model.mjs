export function inFrame(frame, node, halfHeight = 50) {
  const x = node.x + 105;
  const y = node.y + halfHeight;
  return x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h;
}

export function frameOf(tab, node) {
  return tab.frames?.find(frame => inFrame(frame, node));
}

// 連線決定先後，同時可用的節點依區塊、列與水平位置排序。
export function order(tab) {
  const frames = [...(tab.frames || [])].sort((a, b) => a.y - b.y || a.x - b.x);
  const graph = new Map();
  for (const node of tab.nodes) {
    const index = frames.findIndex(frame => inFrame(frame, node));
    graph.set(node.id, {
      node, rank: index < 0 ? frames.length : index, incoming: 0, outgoing: [],
    });
  }
  for (const edge of tab.edges) {
    const source = graph.get(edge.from);
    const target = graph.get(edge.to);
    if (!source || !target) continue;
    source.outgoing.push(target);
    target.incoming++;
  }

  function byPosition(a, b) {
    return a.rank - b.rank ||
      Math.round(a.node.y / 60) - Math.round(b.node.y / 60) ||
      a.node.x - b.node.x;
  }

  const entries = [...graph.values()];
  const ready = entries.filter(entry => !entry.incoming).sort(byPosition);
  const result = [];
  while (ready.length) {
    const current = ready.shift();
    result.push(current.node.id);
    for (const target of current.outgoing) {
      target.incoming--;
      if (!target.incoming) ready.push(target);
    }
    ready.sort(byPosition);
  }
  // 循環連線可能讓部分節點無法進入佇列，匯出時仍需列出。
  for (const entry of entries.filter(item => item.incoming).sort(byPosition)) {
    result.push(entry.node.id);
  }
  return result;
}

export function snapshot(tab) {
  return JSON.stringify({
    nodes: tab.nodes, edges: tab.edges, frames: tab.frames || [],
    notes: tab.notes || [], refPos: tab.refPos || {},
  });
}

export function createHistory() {
  const stacks = new Map();
  return {
    push(id, value) {
      const stack = stacks.get(id) || [];
      stack.push(value);
      if (stack.length > 60) stack.shift();
      stacks.set(id, stack);
    },
    has(id) {
      return !!stacks.get(id)?.length;
    },
    undo(id, tab) {
      const value = stacks.get(id)?.pop();
      if (!value) return false;
      Object.assign(tab, JSON.parse(value));
      return true;
    },
    delete(id) {
      stacks.delete(id);
    },
    clear() {
      stacks.clear();
    },
  };
}
