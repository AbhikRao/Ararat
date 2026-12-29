# Ararat workflow editor: code challenge prototype

A small prototype for GSoC 2027 idea 14 (Alaska). It only covers the code challenge.

- Reads `workflows/multisource_fusion.yaml` with Ararat's own rules
- Draws the 6 nodes, the `ANY` badges and both hyperedges, each with its own junction
- Lets you change connections:
  - drag from a node's blue dot to an orange junction to add a source
  - drag from an orange junction to a node to add a destination
  - drag from a node's blue dot to another node for a new connection
  - click a junction to add or remove nodes with checkboxes, or delete it
- Refuses a change that Ararat would refuse, and says why
- Exports Ararat YAML 1.2

Run it: `npm install`, then `npm run dev`. Tests: `npm test`
(they also read every file in `workflows/`).

## Tested with a real Ararat

Checked on 29 December 2026 with Ararat's `main` branch and Neo4j 5.26. Exported workflows with an added source,
a new connection, removed connections and a loop all ran, and `GET /topology` showed the same
graph as the canvas. The same edits also worked as `POST /hotswap` calls sent from a test script.

## How it would connect to a running Ararat

This part is a plan. The prototype does not call the API.

**Reading, `GET /topology`.** It returns nodes with `status` and `last_output`, and hyperedges with
`status`. The canvas would ask for it every second or two and colour the nodes and lines by status. A 503
means "try again", so the canvas keeps the last drawing. The answer does not include `platform`,
`image`, `retry_on_worker_loss` or `is_feedback`, so it cannot replace the YAML file. The editor would
keep the opened file and only take the live status from the API.

**Writing, `POST /hotswap`.** It takes the full list of hyperedges, not only the changed one:
`{"edges": [{"id", "label", "sources", "destinations", "is_blocking", "is_feedback"}]}`. This is the same
shape as `edges` in the exported YAML. It cannot add or change nodes, so those changes need a reload of the workflow.
Before sending, the editor would read `/topology` again and warn if someone else changed the
connections, because a hot-swap replaces everything. A 400 has a message to show next to the canvas. An
empty list removes every connection, so the editor would ask first.

**Token and browser access.** If `ARARAT_API_TOKEN` is set, `/hotswap` needs a Bearer token. It should
stay on a small server next to the editor and not in the page. The API also sends no CORS headers, so a
page from another address cannot call it directly. That same small server can forward the calls.

**AI use:** AI-developed. Claude (claude-opus-5-6) wrote the code, the tests and this README.
