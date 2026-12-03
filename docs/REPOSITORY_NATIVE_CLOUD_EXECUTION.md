# Repository-native cloud execution

Status: bounded candidate extension; no change to the six existing Jules adapters or Parent Controller queue.

The CEP_RELEASE route is a separate, repository-native CI route, not the legacy CEP Jules route. The target identity and runtime pin are stored in the private target's `.ues/repository-native.json`. Do not publish the private binding, source, logs, fixtures, or receipts in UES public Git history. The public descriptor is `adapters/native-ci/cep_release.json`. It authorizes no effect.

## Controller operation

1. Resolve the private binding at the exact trusted workflow ref; use the authenticated GitHub repository metadata and exact current target and workflow HEADs. Check explicit Owner authority, the free allowance, and the workflow definition. An approved read-only probe is not authorization to change Source or push.
2. Use `python -m ues.repository_native plan` with the private binding, live observed SHAs, exact requested SHAs, runtime SHA, repository identity, visibility and unique operation ID. The result is the narrow GitHub Actions MCP request, not an automatic dispatch or an authority grant.
3. Capture existing run IDs for that workflow/ref, then invoke the returned `run_workflow` request once through the authenticated GitHub Actions MCP. If the response is uncertain, reconcile the new exact run before considering any retry.
4. Read the run and job, match the repository/ref/workflow SHA/event and attempt, and read the private receipt. The runner uses actual Git CLI clone, fetch, fast-forward-only pull, status and remote ref readback. It verifies its own receipt with `python -m ues.repository_native verify`. A successful dispatch alone is not proof. Evidence must agree with provider run metadata.
5. Preserve the verified receipt in the appropriate private project control/evidence location. No public relay of private payloads.

The read-only probe uses the target repository's own Windows runner and read-only runtime token. The separate explicit delivery operation below uses a job-local contents-write token. Neither operation executes arbitrary shell supplied by chat or opens a generic terminal service. Existing scoped GitHub Connector Git-object writes remain a separate authority-controlled mechanism. GitHub-hosted runners are ephemeral; the private repository's own Actions allowance applies. Public UES is not a free-compute proxy for unrelated private work.

The default product qualification and its prior exact-SHA receipts remain independent. This probe is not a build, product test, headed-browser/IME proof, Windows owner-machine access, operational SQLite proof, or acceptance. No need to repeat unchanged qualification merely to test transport.

## Explicit Git CLI delivery

Use `python -m ues.repository_native_push plan` and `verify` with the separate private `.ues/repository-native-push.json` binding and a full source SHA from a live main or UES candidate ref. Each approved operation ID fixes a unique destination `refs/heads/ues/git-delivery/<operation-id>`. Capture exact workflow and source refs and destination readback first. The workflow's separate contents-write job must be triggered by the repository owner, and checks exact workflow SHA and source SHA before writing. It clones the selected ref and performs actual `git push` to create only the nominated delivery branch. An empty expected-value lease asserts the destination does not exist; no existing branch may be overwritten, deleted or updated. If the destination already exists at the same SHA, return ALREADY_DELIVERED without pushing again. If different or uncertain, stop and reconcile. Read the provider run, logs, artifact and exact new ref; only a new-branch Git receipt with matching provider state establishes PUSH_CREATED. No main update, arbitrary command execution, secret transfer, or product acceptance is authorized by the job. This is delivery of an exact existing commit, not yet an arbitrary cloud code-editing session; existing UES v1 bounded Git-object operations can produce the candidate. Keep all private evidence private.

Default-branch promotion requires separate explicit Owner approval and guarded fast-forward.
