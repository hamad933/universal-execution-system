"""Repository-native cloud execution: plan and verify; never dispatch implicitly."""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Mapping

ROUTE_FILE = Path(__file__).resolve().parents[1] / "adapters" / "native-ci" / "cep_release.json"
SHA = re.compile(r"[0-9a-f]{40}")
OP = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,95}")
REPOSITORY = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+")
BRANCH = re.compile(r"(?:main|ues/[A-Za-z0-9][A-Za-z0-9._-]{0,95})")


def require(ok: bool, reason: str) -> None:
    if not ok:
        raise ValueError(reason)


def read_object(path: Path) -> dict[str, Any]:
    value = json.loads(path.read_text(encoding="utf-8-sig"))
    require(isinstance(value, dict), "JSON object required")
    return value


def binding(contract: Mapping[str, Any], repository: str, dispatch_ref: str,
            runtime_sha: str, repository_private: bool) -> dict[str, Any]:
    route = read_object(ROUTE_FILE)
    operation = route["operations"]["git_cli_probe"]
    require(route["schema_version"] == "UES_REPOSITORY_NATIVE_ROUTE_V1", "route schema mismatch")
    require(contract.get("schema_version") == "UES_REPOSITORY_NATIVE_BINDING_V1", "binding schema mismatch")
    require(contract.get("route") == route["route"], "route mismatch")
    require(contract.get("backend") == route["backend"], "backend mismatch")
    require(repository_private and contract.get("visibility") == route["required_visibility"], "private repository required")
    require(bool(REPOSITORY.fullmatch(repository)) and contract.get("repository") == repository, "repository mismatch")
    require(contract.get("workflow") == operation["workflow"], "workflow mismatch")
    require(contract.get("target_branch") == operation["target_branch"], "target branch mismatch")
    refs = contract.get("allowed_dispatch_refs")
    require(isinstance(refs, list) and bool(refs) and all(isinstance(r, str) and BRANCH.fullmatch(r) for r in refs), "invalid allowed refs")
    require(dispatch_ref in refs and bool(BRANCH.fullmatch(dispatch_ref)), "dispatch ref not allowed")
    require(contract.get("operations") == ["git_cli_probe"], "operation not allowlisted")
    require(bool(SHA.fullmatch(runtime_sha)) and contract.get("runtime_sha") == runtime_sha, "UES runtime pin mismatch")
    return route


def plan(contract: Mapping[str, Any], *, repository: str, dispatch_ref: str,
         repository_private: bool, expected_sha: str, observed_sha: str,
         expected_workflow_sha: str, observed_workflow_sha: str,
         runtime_sha: str, operation_id: str) -> dict[str, Any]:
    route = binding(contract, repository, dispatch_ref, runtime_sha, repository_private)
    require(all(isinstance(s, str) and SHA.fullmatch(s) for s in
                (expected_sha, observed_sha, expected_workflow_sha, observed_workflow_sha)), "full lowercase SHAs required")
    require(expected_sha == observed_sha, "target HEAD drift")
    require(expected_workflow_sha == observed_workflow_sha, "workflow HEAD drift")
    require(bool(OP.fullmatch(operation_id)), "invalid operation ID")
    owner, repo = repository.split("/")
    return {
        "schema_version": "UES_REPOSITORY_NATIVE_PLAN_V1",
        "route": route["route"], "operation": "git_cli_probe",
        "repository": repository, "target_branch": contract["target_branch"],
        "dispatch_ref": dispatch_ref, "expected_sha": expected_sha,
        "workflow_sha": expected_workflow_sha, "runtime_sha": runtime_sha,
        "operation_id": operation_id, "remote_git_write": False,
        "authorization": "EXACT_OWNER_APPROVAL_REQUIRED",
        "dispatch": {"method": "run_workflow", "owner": owner, "repo": repo,
                     "workflow_id": contract["workflow"], "ref": dispatch_ref,
                     "inputs": {"operation": "git_cli_probe", "expected_sha": expected_sha,
                                "expected_workflow_sha": expected_workflow_sha,
                                "operation_id": operation_id}},
        "safe_to_blind_retry": False,
    }


def verify(plan_data: Mapping[str, Any], receipt: Mapping[str, Any]) -> dict[str, Any]:
    require(plan_data.get("schema_version") == "UES_REPOSITORY_NATIVE_PLAN_V1", "invalid plan")
    require(receipt.get("schema_version") == "UES_REPOSITORY_NATIVE_RECEIPT_V1", "invalid receipt")
    require(plan_data.get("route") == "CEP_RELEASE" and plan_data.get("operation") == "git_cli_probe", "unsupported plan")
    for key in ("route", "operation", "repository", "target_branch", "dispatch_ref",
                "expected_sha", "workflow_sha", "runtime_sha", "operation_id"):
        require(key in plan_data and receipt.get(key) == plan_data[key], f"receipt binding mismatch: {key}")
    expected = plan_data["expected_sha"]
    require(isinstance(expected, str) and bool(SHA.fullmatch(expected)), "invalid target SHA")
    for key in ("remote_head_before", "clone_head", "fetched_head", "pulled_head", "remote_head_after"):
        require(receipt.get(key) == expected, f"Git evidence mismatch: {key}")
    for key in ("run_id", "run_attempt"):
        require(type(receipt.get(key)) is int and receipt[key] > 0, f"invalid {key}")
    require(receipt.get("event") == "workflow_dispatch", "manual dispatch evidence required")
    require(receipt.get("runner_os") == "Windows", "Windows evidence required")
    require(receipt.get("worktree_clean") is True, "worktree not clean")
    require(receipt.get("remote_git_write") is False and plan_data.get("remote_git_write") is False, "remote write forbidden")
    require(receipt.get("remote_url") == f"https://github.com/{plan_data['repository']}.git", "unexpected remote")
    require(isinstance(receipt.get("git_version"), str) and receipt["git_version"].startswith("git version "), "Git version missing")
    return {"schema_version": "UES_REPOSITORY_NATIVE_VERIFICATION_V1", "status": "PASS",
            "scope": "Git CLI transport and exact-ref read-only probe only",
            "provider_run_readback_required": True, "product_acceptance": False,
            "receipt": dict(receipt)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m ues.repository_native")
    subs = parser.add_subparsers(dest="command", required=True)
    p = subs.add_parser("plan")
    p.add_argument("--contract", type=Path, required=True)
    p.add_argument("--repository-private", action="store_true")
    for flag in ("repository", "dispatch-ref", "expected-sha", "observed-sha",
                 "expected-workflow-sha", "observed-workflow-sha", "runtime-sha", "operation-id"):
        p.add_argument("--" + flag, required=True)
    v = subs.add_parser("verify")
    v.add_argument("--plan", type=Path, required=True)
    v.add_argument("--receipt", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "plan":
            fields = vars(args).copy()
            del fields["command"]
            contract = read_object(fields.pop("contract"))
            result = plan(contract, **fields)
        else:
            result = verify(read_object(args.plan), read_object(args.receipt))
        print(json.dumps(result, indent=2, sort_keys=True))
        return 0
    except (ValueError, TypeError, KeyError, OSError) as exc:
        print(json.dumps({"status": "DENIED", "reason": str(exc), "safe_to_blind_retry": False}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
