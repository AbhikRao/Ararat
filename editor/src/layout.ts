// Decides where to draw things. Nodes go in columns, left to right.
import type { Workflow } from './workflow';

export const NODE_W = 210;
export const NODE_H = 76;
const COL_GAP = 210;
const ROW_GAP = 34;
const PAD = 30;
// Room at the sides for lines that turn back.
const SIDE = 60;
const LANE = 26;

export type Point = { x: number; y: number };

/** The column of each node: one step right of the nodes that feed it. */
export function columns({ nodes, edges }: Workflow): Map<number, number> {
  const column = new Map<number, number>();
  const hasInput = new Set(edges.flatMap((e) => e.destinations));
  const visit = (start: number) => {
    column.set(start, 0);
    const queue = [start];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      for (const edge of edges.filter((e) => e.sources.includes(id!))) {
        for (const next of edge.destinations) {
          // Each node is placed once, so a loop in the workflow cannot run forever.
          if (column.has(next)) continue;
          column.set(next, column.get(id)! + 1);
          queue.push(next);
        }
      }
    }
  };
  for (const node of nodes) if (!hasInput.has(node.id)) visit(node.id);
  // What is left is only reachable through a loop.
  for (const node of nodes) if (!column.has(node.id)) visit(node.id);
  return column;
}

export function layout(workflow: Workflow) {
  const column = columns(workflow);
  const groups: number[][] = [];
  for (const node of workflow.nodes) (groups[column.get(node.id)!] ??= []).push(node.id);
  const colHeight = (count: number) => count * NODE_H + (count - 1) * ROW_GAP;
  const tallest = Math.max(0, ...groups.map((g) => colHeight(g.length)));

  const nodes = new Map<number, Point>();
  groups.forEach((ids, col) =>
    ids.forEach((id, row) =>
      nodes.set(id, {
        x: SIDE + col * (NODE_W + COL_GAP),
        y: PAD + (tallest - colHeight(ids.length)) / 2 + row * (NODE_H + ROW_GAP),
      }),
    ),
  );

  // A hyperedge meets in one junction, level with its sources so junctions do not overlap.
  const junctions = new Map<number, Point>();
  const used = new Set<string>();
  for (const edge of workflow.edges) {
    const from = edge.sources.map((id) => nodes.get(id)!);
    const x = Math.max(...from.map((p) => p.x)) + NODE_W + COL_GAP / 2;
    let y = from.reduce((sum, p) => sum + p.y, 0) / from.length + NODE_H / 2;
    while (used.has(`${x},${y}`)) y += 28;
    used.add(`${x},${y}`);
    junctions.set(edge.id, { x, y });
  }
  const xs = [...nodes.values()].map((p) => p.x + NODE_W);
  const ys = [...nodes.values()].map((p) => p.y + NODE_H);
  const bottom = Math.max(0, ...ys, ...[...junctions.values()].map((p) => p.y + 30));

  // A line that goes back to an earlier column runs below everything, in its own lane.
  const lanes = new Map<number, number>();
  for (const edge of workflow.edges) {
    const goesBack = edge.destinations.some((id) => nodes.get(id)!.x < junctions.get(edge.id)!.x);
    if (goesBack) lanes.set(edge.id, bottom + (lanes.size + 1) * LANE);
  }
  return {
    nodes,
    junctions,
    lanes,
    width: Math.max(0, ...xs, ...[...junctions.values()].map((p) => p.x)) + SIDE,
    height: bottom + lanes.size * LANE + PAD,
  };
}
