import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layout, NODE_H } from '../src/layout';
import { readWorkflow, writeWorkflow } from '../src/workflow';

const sample = readFileSync('src/sample.yaml', 'utf8');
const graph = (edge: string, node = '') =>
  `nodes:\n  - {id: 0, name: A${node}}\n  - {id: 1, name: B}\nedges:\n  - {id: 1, label: E, ${edge}}\n`;

describe('the challenge workflow', () => {
  const w = readWorkflow(sample);
  it('has 6 nodes, with ANY on nodes 4 and 5 only', () => {
    expect(w.nodes).toHaveLength(6);
    expect(w.nodes.filter((n) => n.joinMode === 'ANY').map((n) => n.id)).toEqual([4, 5]);
  });
  it('has both many-to-many hyperedges', () => {
    expect(w.edges.map((e) => [e.sources, e.destinations])).toEqual([[[0, 1], [4, 5]], [[2, 3], [4, 5]]]);
  });
  it('gives each hyperedge its own junction between the columns', () => {
    const d = layout(w);
    const [a, b] = [d.junctions.get(1)!, d.junctions.get(2)!];
    expect(a).not.toEqual(b);
    expect(a.x).toBeGreaterThan(d.nodes.get(0)!.x);
    expect(a.x).toBeLessThan(d.nodes.get(4)!.x);
  });
});

const shared = '../workflows';
it.each(readdirSync(shared).filter((f) => f.endsWith('.yaml')))('reads, draws and writes back %s', (file) => {
  const w = readWorkflow(readFileSync(`${shared}/${file}`, 'utf8'));
  expect(readWorkflow(writeWorkflow(w))).toEqual(w);
  expect(layout(w).nodes.size).toBe(w.nodes.length);
});

it('sends a line that goes back below all the nodes', () => {
  const w = readWorkflow(
    'nodes: [{id: 0, name: A}, {id: 1, name: B}]\n' +
      'edges: [{id: 1, label: GO, source: 0, destinations: [1]}, {id: 2, label: BACK, source: 1, destinations: [0]}]',
  );
  const d = layout(w);
  expect([...d.lanes.keys()]).toEqual([2]);
  expect(d.lanes.get(2)!).toBeGreaterThan(Math.max(...[...d.nodes.values()].map((p) => p.y + NODE_H)));
  expect(d.lanes.get(2)!).toBeLessThan(d.height);
});

it('keeps the three meanings of is_feedback apart', () => {
  for (const [text, value] of [['', undefined], [', is_feedback: true', true], [', is_feedback: false', false]] as const) {
    // Both edges form a loop, which is_feedback: true needs.
    const w = readWorkflow(
      `nodes: [{id: 0, name: A}, {id: 1, name: B}]\nedges: [{id: 1, label: E, source: 0, destinations: [1]${text}}, {id: 2, label: BACK, source: 1, destinations: [0]}]`,
    );
    expect(w.edges[0]!.feedback).toBe(value);
    expect(readWorkflow(writeWorkflow(w)).edges[0]!.feedback).toBe(value);
  }
});

it.each([
  ['a node that does not exist', graph('sources: [0, 9], destinations: [1]'), 'node 9'],
  ['no destinations', graph('source: 0, destinations: []'), 'must not be empty'],
  ['the same node twice', graph('sources: [0, 0], destinations: [1]'), 'same node twice'],
  ['a bad join_mode', graph('source: 0, destinations: [1]', ', join_mode: SOME'), 'join_mode'],
  ['an unsafe image', graph('source: 0, destinations: [1]', ', image: "a;b"'), 'image'],
  ['a list instead of a file', '- 1', 'mapping'],
])('refuses %s', (_, text, message) => {
  expect(() => readWorkflow(text)).toThrow(message);
});
