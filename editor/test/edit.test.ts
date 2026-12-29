import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { addEdge, addEnd, removeEdge, toggleEnd } from '../src/edit';
import { readWorkflow, writeWorkflow } from '../src/workflow';

const start = readWorkflow(readFileSync('src/sample.yaml', 'utf8'));
const edge = (w: typeof start, id: number) => w.edges.find((e) => e.id === id)!;

it('adds a source and a destination, and the YAML reads back the same', () => {
  const w = addEnd(toggleEnd(start, 1, 'sources', 2), 1, 'destinations', 3);
  expect(edge(w, 1)).toMatchObject({ sources: [0, 1, 2], destinations: [4, 5, 3] });
  expect(readWorkflow(writeWorkflow(w))).toEqual(w);
  expect(edge(start, 1).sources).toEqual([0, 1]);
});

it('removes a source but never the last one', () => {
  const w = toggleEnd(start, 1, 'sources', 0);
  expect(edge(w, 1).sources).toEqual([1]);
  expect(() => toggleEnd(w, 1, 'sources', 1)).toThrow('needs a source');
});

it('changes nothing when the node is already connected', () => {
  expect(addEnd(start, 1, 'sources', 0)).toBe(start);
});

it('makes a new connection with a free ID, and deletes it', () => {
  const w = addEdge(start, 4, 5);
  expect(w.edges.at(-1)).toMatchObject({ id: 3, sources: [4], destinations: [5] });
  expect(removeEdge(w, 3)).toEqual(start);
});

it('quotes text that Ararat would read as something else', () => {
  for (const label of ['on', 'No', '12:30', '2027-03-15', '0o17', 'null', '1_000']) {
    const w = { ...start, edges: start.edges.map((e) => ({ ...e, label })) };
    expect(writeWorkflow(w)).toContain(`label: "${label}"`);
    expect(readWorkflow(writeWorkflow(w))).toEqual(w);
  }
});

const loop = (first: string, second: string) =>
  readWorkflow(`nodes: [{id: 0, name: A}, {id: 1, name: B}, {id: 2, name: C}]
edges: [{id: 1, label: GO, source: 0, destinations: [1]${first}}, {id: 2, label: BACK, source: 1, destinations: [0, 2]${second}}]`);

it('refuses an edit that leaves a feedback edge without its loop', () => {
  const w = loop('', ', is_feedback: true');
  expect(() => toggleEnd(w, 2, 'destinations', 0)).toThrow('not part of a loop');
});

it('refuses a loop that could never start', () => {
  expect(() => loop(', is_feedback: false', ', is_feedback: false')).toThrow('never start');
  expect(() => loop(', is_feedback: false', '')).not.toThrow();
});
