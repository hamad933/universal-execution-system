# Repository-native cloud execution

Status: bounded candidate extension; no change to the six existing Jules adapters or Parent Controller queue.

The CEP_RELEASE route is a separate, repository-native CI route, not the legacy CEP Jules route. The target identity and runtime pin are stored in the private target's `.ues/repository-native.json`. Do not publish the private binding, source, logs, fixtures, or receipts in UES public Git history. The public descriptor is `adapters/native-ci/cep_release.json`. It authorizes no effect.

## Controller operation

1. Resolve the private binding at the exact trusted workflow ref; use the authenticated GitHub repository metadata and exact current target and workflow HEADs. Check explicit Owner authority, the free allowance, and the workflow definition. An approved read-only probe is not authorization to change Source or push.
2. Use `python -m ues.repository_native plan` with the private binding, live observed SHAs, exact requested SHAs, runtime SHA, repository identity, visibility and unique operation ID. The result is the narrow GitHub Actions MCP request, not an automatic dispatch or an authority grant.
3. Capture existing run IDs for that workflow/ref, then invoke the returned `run_workflow` request once through the authenticated GitHub Actions MCP. If the response is uncertain, reconcile the new exact run before considering any retry.
4. Read the run and job, match the repository/ref/workflow SHA/event and attempt, and read the private receipt. The runner uses actual Git CLI clone, fetch, fast-forward-only pull, status and remote ref readback. It verifies its own receipt with `python -m ues.repository_native verify`. A successful dispatch alone is not proof. Evidence must agree with provider run metadata.
5. Preserve the verified receipt in the appropriate private project control/evidence location. No public relay of private payloads.

This route uses the target repository's own Windows runner and read-only runtime token. It never executes arbitrary shell supplied by chat, never opens a generic terminal service, and never grants remote Git writes. Existing scoped GitHub Connector Git-object writes remain a separate authority-controlled mechanism. GitHub-hosted runners are ephemeral; the private repository's own Actions allowance applies. Public UES is not a free-compute proxy for unrelated private work.

The default product qualification and its prior exact-SHA receipts remain independent. This probe is not a build, product test, headed-browser/IME proof, Windows owner-machine access, operational SQLite proof, or acceptance. No need to repeat unchanged qualification merely to test transport.

Integration to default branches remains a separate explicit Owner gate.
