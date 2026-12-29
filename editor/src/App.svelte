<script lang="ts">
  import sample from './sample.yaml?raw';
  import { layout, NODE_H, NODE_W, type Point } from './layout';
  import { addEdge, addEnd, removeEdge, toggleEnd } from './edit';
  import { readWorkflow, writeWorkflow, type Workflow } from './workflow';

  let workflow = $state.raw(readWorkflow(sample));
  let past = $state.raw<Workflow[]>([]);
  let selected = $state<number | undefined>(undefined);
  // The line being dragged: from a node or a junction, to the pointer.
  let drag = $state.raw<{ kind: 'node' | 'edge'; id: number; from: Point; to: Point } | undefined>(undefined);
  let svg: SVGSVGElement;
  let error = $state('');
  const drawing = $derived(layout(workflow));
  const output = $derived(writeWorkflow(workflow));
  const nodes = $derived(workflow.nodes.map((node) => ({ node, p: drawing.nodes.get(node.id)! })));
  const edges = $derived(workflow.edges.map((edge) => ({ edge, joint: drawing.junctions.get(edge.id)! })));

  const current = $derived(workflow.edges.find((e) => e.id === selected));

  function change(make: () => Workflow) {
    try {
      const next = make();
      if (next !== workflow) past = [...past, workflow];
      workflow = next;
      error = '';
    } catch (e) {
      error = `Not changed: ${(e as Error).message}`;
    }
  }

  function undo() {
    workflow = past.at(-1)!;
    past = past.slice(0, -1);
    error = '';
  }

  function at(event: PointerEvent): Point {
    const box = svg.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function startDrag(event: PointerEvent, kind: 'node' | 'edge', id: number, from: Point) {
    if (event.button !== 0) return;
    drag = { kind, id, from, to: at(event) };
  }

  function drop(event: PointerEvent) {
    if (!drag) return;
    const { kind, id } = drag;
    drag = undefined;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<SVGElement>('[data-node], [data-edge]');
    if (!target) return;
    const { node, edge } = target.dataset;
    if (kind === 'edge') {
      selected = id;
      if (node !== undefined) change(() => addEnd(workflow, id, 'destinations', Number(node)));
    } else if (edge !== undefined) {
      selected = Number(edge);
      change(() => addEnd(workflow, Number(edge), 'sources', id));
    } else if (Number(node) !== id) {
      const count = workflow.edges.length;
      change(() => addEdge(workflow, id, Number(node)));
      if (workflow.edges.length > count) selected = workflow.edges.at(-1)!.id;
    }
  }

  async function openFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      workflow = readWorkflow(await file.text());
      past = [];
      selected = undefined;
      error = '';
    } catch (e) {
      error = `Could not open ${file.name}: ${(e as Error).message}`;
    }
    input.value = '';
  }

  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([output], { type: 'application/yaml' }));
    link.download = 'workflow.yaml';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  const curve = (a: Point, b: Point) => {
    const bend = Math.max(40, Math.abs(b.x - a.x) / 2);
    return `M${a.x},${a.y} C${a.x + bend},${a.y} ${b.x - bend},${b.y} ${b.x},${b.y}`;
  };
  // Down to the lane, back below the boxes, then up to the node.
  const loop = (a: Point, b: Point, lane: number) =>
    `M${a.x},${a.y} C${a.x + 50},${a.y} ${a.x + 50},${lane} ${a.x},${lane} L${b.x},${lane} C${b.x - 50},${lane} ${b.x - 50},${b.y} ${b.x},${b.y}`;
  const right = (p: Point) => ({ x: p.x + NODE_W, y: p.y + NODE_H / 2 });
  const left = (p: Point) => ({ x: p.x, y: p.y + NODE_H / 2 });
</script>

<svelte:window onpointermove={(e) => drag && (drag = { ...drag, to: at(e) })} onpointerup={drop} onpointercancel={() => (drag = undefined)} />

<header>
  <h1>{workflow.name || 'Untitled workflow'}</h1>
  <span>{workflow.policy}</span>
  <button onclick={undo} disabled={!past.length}>Undo</button>
  <label class="button">Open YAML<input type="file" accept=".yaml,.yml" onchange={openFile} /></label>
  <button onclick={download}>Export YAML</button>
</header>

{#if error}<p class="error" role="alert">{error}</p>{/if}

<main>
  <div class="canvas">
    <svg bind:this={svg} width={drawing.width} height={drawing.height} role="group" aria-label="Workflow diagram">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" />
        </marker>
      </defs>
      {#each edges as { edge, joint } (edge.id)}
        <g class={['edge', !edge.blocking && 'thin', edge.id === selected && 'selected']} data-edge={edge.id}>
          {#each edge.sources as id (id)}<path d={curve(right(drawing.nodes.get(id)!), joint)} />{/each}
          {#each edge.destinations as id (id)}
            {#if drawing.nodes.get(id)!.x < joint.x}
              <path d={loop(joint, left(drawing.nodes.get(id)!), drawing.lanes.get(edge.id)!)} marker-end="url(#arrow)" />
            {:else}
              <path d={curve(joint, left(drawing.nodes.get(id)!))} marker-end="url(#arrow)" />
            {/if}
          {/each}
          <circle
            cx={joint.x}
            cy={joint.y}
            r="9"
            role="button"
            tabindex="0"
            aria-label="Edit {edge.label}"
            onpointerdown={(e) => startDrag(e, 'edge', edge.id, joint)}
            onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), (selected = edge.id))}
          />
          <text x={joint.x} y={joint.y - 16}>{edge.label}</text>
        </g>
      {/each}
      {#each nodes as { node, p } (node.id)}
        <g class="node" transform="translate({p.x},{p.y})" data-node={node.id}>
          <rect width={NODE_W} height={NODE_H} rx="8" />
          <text x="14" y="28" class="name">{node.name}</text>
          <text x="14" y="52" class="info">Node {node.id}{node.platform && `, ${node.platform}`}</text>
          {#if node.joinMode === 'ANY'}
            <g transform="translate({NODE_W - 54},{NODE_H - 34})">
              <rect class="badge" width="42" height="22" rx="4" />
              <text x="21" y="15.5" class="badge-text">ANY</text>
            </g>
          {/if}
          <!-- The panel on the right does the same job for keyboards. -->
          <circle class="port" cx={NODE_W} cy={NODE_H / 2} r="8" role="presentation" onpointerdown={(e) => startDrag(e, 'node', node.id, right(p))} />
        </g>
      {/each}
      {#if drag}<path class="dragged" d="M{drag.from.x},{drag.from.y} L{drag.to.x},{drag.to.y}" />{/if}
    </svg>
  </div>
  <section>
    <h2>Connection</h2>
    {#if current}
      <p><strong>{current.label}</strong></p>
      {#each ['sources', 'destinations'] as const as end (end)}
        <fieldset>
          <legend>{end === 'sources' ? 'From' : 'To'}</legend>
          {#each workflow.nodes as node (node.id)}
            <label class="pick">
              <!-- A refused change must leave the box as it was. -->
              <input
                type="checkbox"
                checked={current.id === selected && current[end].includes(node.id)}
                onclick={(e) => {
                  e.preventDefault();
                  const box = e.currentTarget;
                  change(() => toggleEnd(workflow, current.id, end, node.id));
                  setTimeout(() => (box.checked = !!current?.[end].includes(node.id)));
                }}
              />
              {node.name}
            </label>
          {/each}
        </fieldset>
      {/each}
      <button onclick={() => change(() => removeEdge(workflow, current.id))}>Delete connection</button>
    {:else}
      <p>Click an orange dot to edit that connection.</p>
    {/if}
    <p class="hint">Drag from the blue dot on a node to another node for a new connection, or to an orange dot to add a source. Drag from an orange dot to a node to add a destination.</p>
    <h2>YAML</h2>
    <pre>{output}</pre>
  </section>
</main>

<style>
  :global(body) { margin: 0; font: 15px/1.4 system-ui, sans-serif; color: #1d2a33; background: #f3f5f6; }
  header { display: flex; align-items: center; gap: 12px; padding: 12px 20px; background: #fff; border-bottom: 1px solid #ccd5da; flex-wrap: wrap; }
  h1 { font-size: 18px; margin: 0; }
  header span { color: #51636e; margin-right: auto; font-size: 13px; }
  button, .button { font: inherit; padding: 6px 12px; border: 1px solid #8a9ba5; border-radius: 6px; background: #fff; color: inherit; cursor: pointer; }
  button:hover, .button:hover { background: #e9eef0; }
  .button:focus-within, button:focus-visible { outline: 2px solid #0b6e8a; outline-offset: 2px; }
  button:disabled { opacity: 0.5; cursor: default; }
  .button input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .error { margin: 0; padding: 10px 20px; background: #fbe6e3; color: #8c1d10; }
  main { display: grid; grid-template-columns: minmax(0, 1fr) 320px; }
  .canvas { overflow: auto; }
  section { background: #fff; border-left: 1px solid #ccd5da; padding: 12px 16px; min-width: 0; }
  h2 { font-size: 14px; margin: 0 0 8px; }
  pre { margin: 0; font-size: 12px; overflow: auto; }
  section p { margin: 0 0 8px; font-size: 13px; }
  .hint { color: #51636e; margin-top: 10px; }
  fieldset { border: 1px solid #ccd5da; border-radius: 6px; margin: 0 0 8px; padding: 4px 10px 8px; }
  legend { font-size: 12px; color: #51636e; }
  .pick { display: flex; gap: 8px; align-items: center; font-size: 13px; padding: 2px 0; }
  svg text { user-select: none; pointer-events: none; }
  .port { fill: #0b6e8a; stroke: #fff; stroke-width: 2; cursor: crosshair; touch-action: none; }
  .dragged { fill: none; stroke: #0b6e8a; stroke-width: 2; stroke-dasharray: 4 4; pointer-events: none; }
  .edge.selected path { stroke: #c4551c; }
  .edge circle:focus-visible { outline: none; stroke: #0b6e8a; stroke-width: 3; }
  .node rect { fill: #fff; stroke: #51636e; }
  .name { font-weight: 600; font-size: 14px; }
  .info { font-size: 12px; fill: #51636e; }
  .node .badge { fill: #0b6e8a; stroke: none; }
  .badge-text { fill: #fff; font-size: 12px; font-weight: 600; text-anchor: middle; }
  .edge path { fill: none; stroke: #51636e; stroke-width: 2; }
  .edge.thin path { stroke-dasharray: 6 5; }
  .edge circle { fill: #c4551c; cursor: pointer; touch-action: none; }
  .edge text { font-size: 11px; text-anchor: middle; paint-order: stroke; stroke: #f3f5f6; stroke-width: 4px; }
  marker path { fill: #51636e; }
  @media (max-width: 900px) { main { grid-template-columns: minmax(0, 1fr); } section { border-left: 0; border-top: 1px solid #ccd5da; } }
</style>
