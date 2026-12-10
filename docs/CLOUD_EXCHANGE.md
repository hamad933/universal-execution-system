# Repository-native cloud exchange

This optional capability complements UES repository-native CI and the existing GitHub Actions MCP. It does not replace the existing control plane, Jules adapters, or current authority model. No generic remote shell, new service, or change to app permissions is required.

## Operations

- `python -m ues.artifact_exchange pack --repo . --output /path/to/payload --repository OWNER/REPO --commit FULL_SHA --run-id RUN_ID --run-attempt ATTEMPT` creates a Git bundle from the exact checked-out commit and a manifest of the actual result files in the output directory. Full reachable history requires a non-shallow checkout (`fetch-depth: 0`). This is not a backup of every remote branch/ref, untracked file, submodule, or Git LFS object.
- `python -m ues.scientific_api --provider crossref --query 'reproducible computational research' --limit 10 --page 1 --output results.json` retrieves real bibliographic search metadata. Use `--doi 10.1371/journal.pcbi.1003285` instead of `--query` for an exact DOI lookup. Providers: Crossref, OpenAlex, Semantic Scholar, and Unpaywall (DOI lookup only). Optional provider configuration is `CROSSREF_MAILTO`, `OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`; `UNPAYWALL_EMAIL` is required for that service. Use the provider's normal access and usage terms. A structured failure is not an empty search or inspected full text. No paid subscription or API key is assumed.
- The manually dispatched `UES Cloud Exchange Validation` workflow exercises these capabilities using the UES source itself, public bibliographic records, temporary dependency installation, and deterministic test fixtures. The published artifact name is `ues-exchange-<run_id>-<run_attempt>`. It is a validation workflow, not a general Internet proxy or execution service. For an actual project, integrate the applicable module into that project's own authorized repository-native workflow, using its own inputs, artifact location, and compute allowance. Keep private outputs in their authorized private owner.

### Optional provider configuration

For the manual UES validation workflow, configure `UNPAYWALL_EMAIL` and, when available, `SEMANTIC_SCHOLAR_API_KEY` as repository Actions secrets. Unpaywall needs only a valid contact email, not a mailbox password. Semantic Scholar uses its key in the request header when configured; otherwise the validation tries anonymous access. The workflow passes each value only to its provider step. It does not print the value or include it in the result; an echoed request credential is rejected before publishing a response. The fixed public DOI probe writes the actual provider result or a structured failure/skip, not a claim of unrestricted access. A missing email skips Unpaywall, and optional provider failures do not prevent the remaining exchange proof. For actual research use, retain the provider's rate limits and authorized result destination.

## Retrieve actual bytes and restore locally

1. Use the existing Actions tools to resolve the exact completed run, repository, commit, run attempt and artifact ID, and check job results. A dispatch response or download URL is not completion.
2. Use the GitHub connector's `download_workflow_artifact` action (or another authenticated byte-returning download) with the observed artifact ID. Verify the local file's size and provider SHA-256 when available. This avoids depending on a signed URL being reachable from the local environment. The local container must actually receive the file.
3. Use the exact trusted UES implementation to verify/extract the archive. For example:

```sh
python -m ues.artifact_exchange restore --archive artifact.zip --output payload \
  --repository OWNER/REPO --commit FULL_SHA --run-id RUN_ID --run-attempt ATTEMPT \
  --digest sha256:PROVIDER_ARCHIVE_DIGEST
python -m ues.artifact_exchange clone --bundle payload/repository.bundle \
  --output checkout --commit FULL_SHA
```

The restore command detects ZIP or TAR by content, not extension, verifies run identity and each member against the manifest, and publishes the local payload only after verification. An absent provider digest is explicitly reported as unverified; the manifest alone does not establish independent provenance. The clone command checks exact Git HEAD, full reachable history, and Git object integrity without requiring network access. The checked-out files and history are then available for local inspection and appropriate execution. A local bundle clone is not a remote push or a live network connection. Resolve remote updates via the existing connector or authorized repository-native delivery route.

## Validation scope

The added tests exercise binary/text byte fidelity, ZIP/TAR, real offline Git clones, mismatched identity/digests, incomplete histories, provider query encoding/pagination, DOI matching, provider errors, and unavailable credentials. A passing fixture test is not proof of live API availability. The live workflow writes its actual provider responses/statuses, dependency/computation evidence and bundle into the artifact for independent readback. The manual validation invokes Unpaywall only when an authorized contact email is configured. It checks Semantic Scholar with the configured key, if present, or anonymously. Read the individual structured provider results; overall workflow success alone is not proof that every optional provider succeeded. A rate-limited optional provider is reported as such, not a pass. Neither this capability nor GitHub Actions can override platform access restrictions or guarantee retrieval of paywalled content.

Provider documentation: [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/), [OpenAlex API](https://help.openalex.org/api/), [Semantic Scholar Graph API](https://api.semanticscholar.org/api-docs/), [Unpaywall API](https://unpaywall.org/api).
