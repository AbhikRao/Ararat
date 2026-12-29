// Reads and writes Ararat workflow files.
// The rules follow src/infra/parser.mojo in the Ararat repo.
import { parse, stringify } from 'yaml';

export const POLICIES = ['LATENCY_FIRST', 'ENERGY_AWARE', 'CARBON_AWARE', 'COST_AWARE', 'BALANCED_GREEN'];
const PLATFORMS = ['', 'local', 'docker', 'singularity', 'apptainer'];

export type ServiceNode = {
  id: number;
  name: string;
  platform: string;
  image: string;
  joinMode: 'ALL' | 'ANY';
  retryOnWorkerLoss: boolean;
};

export type Hyperedge = {
  id: number;
  label: string;
  sources: number[];
  destinations: number[];
  blocking: boolean;
  // undefined means "let Ararat work it out", which is not the same as false.
  feedback?: boolean;
};

export type Workflow = { name: string; policy: string; nodes: ServiceNode[]; edges: Hyperedge[] };

type Entry = Record<string, unknown>;

function asEntry(value: unknown, where: string): Entry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${where} must be a mapping`);
  return value as Entry;
}

function asList(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${where} must be a list`);
  return value;
}

function asText(value: unknown, where: string): string {
  if (typeof value !== 'string') throw new Error(`${where} must be text`);
  return value;
}

function asId(value: unknown, where: string): number {
  // Ararat also accepts quoted numbers such as "7".
  const id = typeof value === 'string' && /^\s*[+-]?\d+\s*$/.test(value) ? Number(value) : value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) throw new Error(`${where} must be a whole number`);
  return id;
}

function asIds(value: unknown, where: string): number[] {
  const ids = asList(value, where).map((id, i) => asId(id, `${where}[${i}]`));
  if (ids.length === 0) throw new Error(`${where} must not be empty`);
  if (new Set(ids).size !== ids.length) throw new Error(`${where} has the same node twice`);
  return ids;
}

function readNode(value: unknown, i: number): ServiceNode {
  const where = `Node at index ${i}`;
  const entry = asEntry(value, where);
  const id = asId(entry.id, `${where} id`);
  const joinMode = asText(entry.join_mode ?? 'ALL', `${where} join_mode`).toUpperCase();
  const platform = asText(entry.platform ?? '', `${where} platform`);
  const image = asText(entry.image ?? '', `${where} image`);
  const retry = entry.retry_on_worker_loss ?? false;
  if (joinMode !== 'ALL' && joinMode !== 'ANY') throw new Error(`Node ${id} has an unknown join_mode: ${joinMode}`);
  if (!PLATFORMS.includes(platform)) throw new Error(`Node ${id} has an unknown platform: ${platform}`);
  if (/[;&|`$()<>\n\r]/.test(image)) throw new Error(`Node ${id} has a character in its image that Ararat refuses`);
  if (typeof retry !== 'boolean') throw new Error(`Node ${id} retry_on_worker_loss must be true or false`);
  return { id, name: asText(entry.name, `${where} name`), platform, image, joinMode, retryOnWorkerLoss: retry };
}

function readEdge(value: unknown, i: number): Hyperedge {
  const where = `Hyperedge at index ${i}`;
  const entry = asEntry(value, where);
  const blocking = entry.is_blocking ?? true;
  const feedback = entry.is_feedback ?? undefined;
  if (![true, false, 0, 1].includes(blocking as number)) throw new Error(`${where} is_blocking must be true/false or 1/0`);
  if (feedback !== undefined && typeof feedback !== 'boolean') throw new Error(`${where} is_feedback must be true or false`);
  return {
    id: asId(entry.id, `${where} id`),
    label: asText(entry.label, `${where} label`),
    // "source: 1" is the short way to write "sources: [1]".
    sources: entry.sources != null ? asIds(entry.sources, `${where} sources`) : [asId(entry.source, `${where} source`)],
    destinations: asIds(entry.destinations, `${where} destinations`),
    blocking: Boolean(blocking),
    feedback,
  };
}

function checkUnique(ids: number[], what: string) {
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated !== undefined) throw new Error(`Two ${what} have the ID ${repeated}`);
}

/** Every node that can be reached by leaving this hyperedge. */
function reachable(edge: Hyperedge, edges: Hyperedge[]): Set<number> {
  const reached = new Set(edge.destinations);
  // A Set also visits what is added to it during the loop.
  for (const id of reached) for (const e of edges) if (e.sources.includes(id)) e.destinations.forEach((d) => reached.add(d));
  return reached;
}

/** The two is_feedback rules in detect_feedback_edges, src/controller/neo4j_orchestrator.mojo. */
function checkFeedback(edges: Hyperedge[]) {
  const inLoop = (edge: Hyperedge, among: Hyperedge[]) => {
    const reached = reachable(edge, among);
    return edge.sources.some((id) => reached.has(id));
  };
  const never = edges.filter((e) => e.feedback === false);
  for (const edge of edges) {
    if (edge.feedback === true && !inLoop(edge, edges)) throw new Error(`${edge.label} has is_feedback: true but is not part of a loop`);
    if (edge.feedback === false && inLoop(edge, never)) throw new Error(`${edge.label} is in a loop where every is_feedback is false, so it could never start`);
  }
}

/** Throws an error that says what is wrong if Ararat would refuse the graph. */
export function checkGraph({ nodes, edges }: Workflow) {
  checkUnique(nodes.map((n) => n.id), 'nodes');
  checkUnique(edges.map((e) => e.id), 'hyperedges');
  const known = new Set(nodes.map((n) => n.id));
  for (const edge of edges) {
    if (!edge.sources.length || !edge.destinations.length) throw new Error(`${edge.label} needs a source and a destination`);
    const missing = [...edge.sources, ...edge.destinations].find((id) => !known.has(id));
    if (missing !== undefined) throw new Error(`${edge.label} points to node ${missing}, which does not exist`);
  }
  checkFeedback(edges);
}

export function readWorkflow(text: string): Workflow {
  const file = asEntry(parse(text), 'The workflow file');
  const policy = asText(file.placement_policy ?? 'LATENCY_FIRST', 'placement_policy');
  if (!POLICIES.includes(policy)) throw new Error(`Unknown placement_policy: ${policy}`);
  const workflow = {
    name: asText(file.workflow_name ?? '', 'workflow_name'),
    policy,
    nodes: asList(file.nodes, 'nodes').map(readNode),
    edges: asList(file.edges, 'edges').map(readEdge),
  };
  checkGraph(workflow);
  return workflow;
}

export function writeWorkflow(workflow: Workflow): string {
  checkGraph(workflow);
  return stringify(
    {
      workflow_name: workflow.name,
      placement_policy: workflow.policy,
      nodes: workflow.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        ...(n.platform && { platform: n.platform }),
        ...(n.image && { image: n.image }),
        ...(n.joinMode === 'ANY' && { join_mode: 'ANY' }),
        ...(n.retryOnWorkerLoss && { retry_on_worker_loss: true }),
      })),
      edges: workflow.edges.map((e) => ({
        id: e.id,
        label: e.label,
        sources: e.sources,
        destinations: e.destinations,
        is_blocking: e.blocking ? 1 : 0,
        ...(e.feedback !== undefined && { is_feedback: e.feedback }),
      })),
    },
    // Ararat reads with PyYAML, which follows YAML 1.1. There a plain "on" or "no" is not text, so quote those too.
    { version: '1.2', compat: 'yaml-1.1', lineWidth: 0 },
  );
}
