// Changes to the connections. Each one returns a new workflow, or throws if Ararat would refuse the result.
import { checkGraph, type Hyperedge, type Workflow } from './workflow';

export type End = 'sources' | 'destinations';

function withEdges(workflow: Workflow, edges: Hyperedge[]): Workflow {
  const next = { ...workflow, edges };
  checkGraph(next);
  return next;
}

/** Adds the node to one end of a hyperedge, or removes it if it is already there. */
export function toggleEnd(workflow: Workflow, edgeId: number, end: End, nodeId: number): Workflow {
  const change = (ids: number[]) => (ids.includes(nodeId) ? ids.filter((id) => id !== nodeId) : [...ids, nodeId]);
  return withEdges(workflow, workflow.edges.map((e) => (e.id === edgeId ? { ...e, [end]: change(e[end]) } : e)));
}

/** Like toggleEnd, but leaves the node alone if it is already connected. */
export function addEnd(workflow: Workflow, edgeId: number, end: End, nodeId: number): Workflow {
  const edge = workflow.edges.find((e) => e.id === edgeId);
  return edge?.[end].includes(nodeId) ? workflow : toggleEnd(workflow, edgeId, end, nodeId);
}

export function addEdge(workflow: Workflow, source: number, destination: number): Workflow {
  const id = Math.max(0, ...workflow.edges.map((e) => e.id)) + 1;
  const edge = { id, label: `CONNECTION_${id}`, sources: [source], destinations: [destination], blocking: true };
  return withEdges(workflow, [...workflow.edges, edge]);
}

export function removeEdge(workflow: Workflow, edgeId: number): Workflow {
  return withEdges(workflow, workflow.edges.filter((e) => e.id !== edgeId));
}
