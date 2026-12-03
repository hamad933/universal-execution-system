"""Explicit Git delivery route. Plans and verifies one exact branch creation."""
from __future__ import annotations
import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Mapping
from .repository_native import ROUTE_FILE, SHA, REPOSITORY, BRANCH, require, read_object

PUSH_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,79}")
OPERATION = "git_cli_push"


def plan(contract: Mapping[str, Any], *, repository: str, repository_private: bool,
         dispatch_ref: str, expected_workflow_sha: str, observed_workflow_sha: str,
         runtime_sha: str, source_ref: str, expected_sha: str, observed_sha: str,
         destination_before: str, operation_id: str) -> dict[str, Any]:
    route = read_object(ROUTE_FILE)
    spec = route["operations"][OPERATION]
    require(route["route"] == "CEP_RELEASE" and route["policy"]["bounded_delivery_branch_create"] is True, "route not enabled")
    require(contract.get("schema_version") == "UES_PRIVATE_GIT_DELIVERY_BINDING_V1" and contract.get("route") == route["route"], "binding mismatch")
    require(repository_private and contract.get("visibility") == "private", "private repository required")
    require(bool(REPOSITORY.fullmatch(repository)) and contract.get("repository") == repository, "repository mismatch")
    require(contract.get("backend") == "GITHUB_ACTIONS" and contract.get("workflow") == spec["workflow"], "workflow mismatch")
    require(contract.get("operation") == OPERATION and contract.get("destination_prefix") == spec["destination_prefix"], "delivery policy mismatch")
    refs = contract.get("allowed_dispatch_refs")
    require(isinstance(refs, list) and dispatch_ref in refs and bool(BRANCH.fullmatch(dispatch_ref)), "dispatch ref not allowed")
    require(bool(BRANCH.fullmatch(source_ref)), "source ref not allowed")
    require(all(isinstance(v, str) and SHA.fullmatch(v) for v in (expected_sha, observed_sha, expected_workflow_sha, observed_workflow_sha, runtime_sha)), "full lowercase SHAs required")
    require(expected_sha == observed_sha and expected_workflow_sha == observed_workflow_sha, "ref drift")
    require(contract.get("runtime_sha") == runtime_sha, "runtime pin mismatch")
    require(bool(PUSH_ID.fullmatch(operation_id)), "invalid operation ID")
    require(destination_before in ("", expected_sha), "destination exists at different SHA")
    destination = spec["destination_prefix"] + operation_id
    owner, repo = repository.split("/")
    return {"schema_version": "UES_PRIVATE_GIT_DELIVERY_PLAN_V1",
            "route": route["route"], "operation": OPERATION, "repository": repository,
            "dispatch_ref": dispatch_ref, "workflow_sha": expected_workflow_sha,
            "runtime_sha": runtime_sha, "source_ref": source_ref, "expected_sha": expected_sha,
            "destination_ref": destination, "destination_before": destination_before,
            "operation_id": operation_id, "authorization": "EXACT_OWNER_APPROVAL_REQUIRED",
            "decision": "ALREADY_DELIVERED" if destination_before else "CREATE_ONLY",
            "safe_to_blind_retry": False, "dispatch": {"method": "run_workflow",
                "owner": owner, "repo": repo, "workflow_id": contract["workflow"],
                "ref": dispatch_ref, "inputs": {"operation": OPERATION, "source_ref": source_ref,
                    "expected_sha": expected_sha, "expected_workflow_sha": expected_workflow_sha,
                    "operation_id": operation_id}}}


def verify(p: Mapping[str, Any], r: Mapping[str, Any]) -> dict[str, Any]:
    require(p.get("schema_version") == "UES_PRIVATE_GIT_DELIVERY_PLAN_V1", "invalid plan")
    require(r.get("schema_version") == "UES_PRIVATE_GIT_DELIVERY_RECEIPT_V1", "invalid receipt")
    for key in ("route", "operation", "repository", "dispatch_ref", "workflow_sha", "runtime_sha",
                "source_ref", "expected_sha", "destination_ref", "destination_before", "operation_id"):
        require(key in p and r.get(key) == p[key], f"receipt mismatch: {key}")
    require(p["route"] == "CEP_RELEASE" and p["operation"] == OPERATION, "unsupported plan")
    require(bool(PUSH_ID.fullmatch(p["operation_id"])) and p["destination_ref"] == "refs/heads/ues/git-delivery/" + p["operation_id"], "destination outside delivery namespace")
    require(bool(BRANCH.fullmatch(p["source_ref"])) and bool(SHA.fullmatch(p["expected_sha"])), "invalid source")
    expected = p["expected_sha"]
    for key in ("source_before", "clone_head", "source_after", "destination_after"):
        require(r.get(key) == expected, f"ref readback mismatch: {key}")
    require(r.get("main_after") == r.get("main_before") and bool(SHA.fullmatch(r.get("main_before", ""))), "main changed")
    require(r.get("worktree_clean") is True and r.get("runner_os") == "Windows", "workspace evidence missing")
    require(r.get("event") == "workflow_dispatch" and r.get("remote_url") == "https://github.com/" + p["repository"] + ".git", "wrong provider binding")
    require(all(type(r.get(k)) is int and r[k] > 0 for k in ("run_id", "run_attempt")), "run binding missing")
    if p["decision"] == "CREATE_ONLY":
        require(p["destination_before"] == "" and r.get("push_attempted") is True and r.get("push_exit_code") == 0 and r.get("empty_destination_lease") is True, "actual Git push proof missing")
        require("[new branch]" in r.get("push_output", ""), "Git did not report new branch creation")
        status = "PUSH_CREATED"
    else:
        require(p["decision"] == "ALREADY_DELIVERED" and p["destination_before"] == expected and r.get("push_attempted") is False, "idempotent readback mismatch")
        status = "ALREADY_DELIVERED"
    return {"schema_version": "UES_PRIVATE_GIT_DELIVERY_VERIFICATION_V1",
            "status": "PASS", "result": status, "product_acceptance": False,
            "provider_run_readback_required": True, "receipt": dict(r)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m ues.repository_native_push")
    subs = parser.add_subparsers(dest="command", required=True)
    p = subs.add_parser("plan")
    p.add_argument("--contract", type=Path, required=True)
    p.add_argument("--repository-private", action="store_true")
    for flag in ("repository", "dispatch-ref", "expected-workflow-sha", "observed-workflow-sha",
                 "runtime-sha", "source-ref", "expected-sha", "observed-sha", "destination-before", "operation-id"):
        p.add_argument("--" + flag, required=True)
    v = subs.add_parser("verify")
    v.add_argument("--plan", type=Path, required=True)
    v.add_argument("--receipt", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "plan":
            fields = vars(args).copy()
            del fields["command"]
            result = plan(read_object(fields.pop("contract")), **fields)
        else:
            result = verify(read_object(args.plan), read_object(args.receipt))
        print(json.dumps(result, indent=2, sort_keys=True))
        return 0
    except (ValueError, TypeError, KeyError, OSError) as exc:
        print(json.dumps({"status": "DENIED", "reason": str(exc), "safe_to_blind_retry": False}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
