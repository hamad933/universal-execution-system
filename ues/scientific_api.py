"""Small, read-only scholarly metadata client for repository-native research software."""
from __future__ import annotations

import argparse
import json
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, quote_plus, urlencode

from .providers.base import (ProtocolError, ProviderError, RetryPolicy, UrllibTransport,
                             read_json_with_retries)

PROVIDERS = ("crossref", "openalex", "semantic-scholar", "unpaywall")
FIELDS = "paperId,title,authors,year,venue,externalIds,url,openAccessPdf,citationCount"


def retrieve(provider: str, *, query: str | None = None, doi: str | None = None,
             limit: int = 10, page: int = 1, transport=None, sleeper=time.sleep) -> dict:
    if provider not in PROVIDERS or bool(query) == bool(doi):
        raise ValueError("choose one supported provider and exactly one query or DOI")
    if not 1 <= limit <= 100 or page < 1:
        raise ValueError("invalid page or result count")
    if doi is not None:
        doi = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", doi.strip(), flags=re.I)
        if not re.fullmatch(r"10\.\d{4,9}/\S+", doi):
            raise ValueError("invalid DOI")
    elif not query.strip():
        raise ValueError("empty search query")
    headers = {"Accept": "application/json", "User-Agent": "UES-scientific-api/1.0"}
    params = {}
    if provider == "crossref":
        url = "https://api.crossref.org/works"
        if doi:
            url += "/" + quote(doi, safe="")
        else:
            params.update(query=query, rows=limit, offset=(page - 1) * limit)
        if os.environ.get("CROSSREF_MAILTO"):
            params["mailto"] = os.environ["CROSSREF_MAILTO"]
    elif provider == "openalex":
        url = "https://api.openalex.org/works"
        if doi:
            url += "/https://doi.org/" + quote(doi, safe="/")
        else:
            params.update(search=query, per_page=limit, page=page)
        if os.environ.get("OPENALEX_API_KEY"):
            headers["Authorization"] = "Bearer " + os.environ["OPENALEX_API_KEY"]
    elif provider == "semantic-scholar":
        url = "https://api.semanticscholar.org/graph/v1/paper/"
        params["fields"] = FIELDS
        if doi:
            url += "DOI:" + quote(doi, safe="")
        else:
            url += "search"
            params.update(query=query, limit=limit, offset=(page - 1) * limit)
        if os.environ.get("SEMANTIC_SCHOLAR_API_KEY"):
            headers["x-api-key"] = os.environ["SEMANTIC_SCHOLAR_API_KEY"]
    else:
        if doi is None:
            raise ValueError("Unpaywall supports DOI lookup, not search")
        if not os.environ.get("UNPAYWALL_EMAIL"):
            raise ValueError("Unpaywall requires a configured UNPAYWALL_EMAIL")
        url = "https://api.unpaywall.org/v2/" + quote(doi, safe="/")
        params["email"] = os.environ["UNPAYWALL_EMAIL"]
    endpoint = url
    if params:
        url += "?" + urlencode(params)
    data = read_json_with_retries(transport or UrllibTransport(), "GET", url,
                                 headers=headers, timeout=20, retry_policy=RetryPolicy(),
                                 sleeper=sleeper, operation=f"science.{provider}.read")
    if not isinstance(data, dict):
        raise ProtocolError("expected JSON object", operation=f"science.{provider}.read")
    # Provider responses may be published as workflow artifacts. Never return
    # a response which echoes the actual configured request credential.
    credential_name = {
        "crossref": "CROSSREF_MAILTO",
        "openalex": "OPENALEX_API_KEY",
        "semantic-scholar": "SEMANTIC_SCHOLAR_API_KEY",
        "unpaywall": "UNPAYWALL_EMAIL",
    }[provider]
    credential = os.environ.get(credential_name)
    if credential:
        serialized = json.dumps(data, ensure_ascii=False)
        variants = {credential, quote(credential, safe=""), quote_plus(credential, safe="")}
        if any(value in serialized for value in variants):
            raise ProtocolError("provider response echoed request credential", operation=f"science.{provider}.read")
    if provider == "crossref":
        message = data.get("message")
        observed = message.get("DOI") if isinstance(message, dict) else None
        records = message.get("items") if isinstance(message, dict) else None
    elif provider == "openalex":
        observed = data.get("doi")
        records = data.get("results")
    elif provider == "semantic-scholar":
        identifiers = data.get("externalIds")
        observed = identifiers.get("DOI") if isinstance(identifiers, dict) else None
        records = data.get("data")
    else:
        observed = data.get("doi")
        records = None
    if doi:
        normalized = re.sub(r"^https?://(?:dx\.)?doi\.org/", "", observed, flags=re.I) if isinstance(observed, str) else ""
        if normalized.lower() != doi.lower():
            raise ProtocolError("returned DOI does not match the request", operation=f"science.{provider}.read")
        count = 1
    elif isinstance(records, list) and all(isinstance(record, dict) for record in records):
        count = len(records)
    else:
        raise ProtocolError("invalid search result envelope", operation=f"science.{provider}.read")
    return {"status": "OK", "provider": provider, "endpoint": endpoint, "query": query,
            "doi": doi, "page": page if query else None, "limit": limit if query else None,
            "retrieved_at": datetime.now(timezone.utc).isoformat(), "returned_count": count,
            "evidence_scope": "bibliographic metadata and access links; not full-text inspection",
            "response": data}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", choices=PROVIDERS, required=True)
    term = parser.add_mutually_exclusive_group(required=True)
    term.add_argument("--query")
    term.add_argument("--doi")
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument("--page", type=int, default=1)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = retrieve(args.provider, query=args.query, doi=args.doi, limit=args.limit, page=args.page)
        code = 0
    except ProviderError as exc:
        result = {"status": "FAILED", "provider": args.provider, "error": exc.to_dict()}
        code = 2
    except ValueError as exc:
        result = {"status": "FAILED", "provider": args.provider, "error": str(exc)}
        code = 2
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: value for key, value in result.items() if key != "response"}, ensure_ascii=False))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
