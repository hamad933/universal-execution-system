import json
import os
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from ues.providers.base import HttpResponse, ProtocolError, RateLimitError, NetworkError
from ues.scientific_api import retrieve


class FixtureTransport:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests = []

    def request(self, method, url, **kwargs):
        self.requests.append((method, url, kwargs))
        result = self.responses.pop(0)
        if isinstance(result, Exception):
            raise result
        return result


def response(payload, status=200, headers=None):
    return HttpResponse(status, headers or {}, json.dumps(payload).encode())


class ScientificApiTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {}, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)
        self.doi = "10.1371/journal.pcbi.1003285"

    def test_crossref_lookup_matches_doi_and_retains_original(self):
        payload = {"message": {"DOI": self.doi, "title": ["Example"], "extra": {"preserve": True}}}
        transport = FixtureTransport(response(payload))
        result = retrieve("crossref", doi="https://doi.org/" + self.doi, transport=transport)
        self.assertEqual(result["response"], payload)
        self.assertEqual(result["returned_count"], 1)
        self.assertIn("not full-text", result["evidence_scope"])
        self.assertEqual(transport.requests[0][0], "GET")

    def test_search_pagination_and_query_encoding(self):
        for provider, result, page_key, page_value in (
            ("crossref", {"message": {"items": [{}]}}, "offset", "10"),
            ("openalex", {"results": [{}]}, "page", "2"),
            ("semantic-scholar", {"data": [{}]}, "offset", "10"),
        ):
            with self.subTest(provider=provider):
                transport = FixtureTransport(response(result))
                output = retrieve(provider, query="A & B", page=2, transport=transport)
                params = parse_qs(urlsplit(transport.requests[0][1]).query)
                self.assertEqual(params[page_key], [page_value])
                self.assertEqual(params.get("search", params.get("query")), ["A & B"])
                self.assertEqual(output["returned_count"], 1)

    def test_rate_limit_and_network_errors_not_success(self):
        transport = FixtureTransport(*(response({}, 429, {"Retry-After": "1"}) for _ in range(3)))
        waits = []
        with self.assertRaises(RateLimitError):
            retrieve("crossref", query="x", transport=transport, sleeper=waits.append)
        self.assertEqual(waits, [1, 1])
        with self.assertRaises(NetworkError):
            retrieve("crossref", query="x", transport=FixtureTransport(*(NetworkError() for _ in range(3))), sleeper=lambda _: None)

    def test_mismatched_doi_and_malformed_results_rejected(self):
        with self.assertRaises(ProtocolError):
            retrieve("crossref", doi=self.doi, transport=FixtureTransport(response({"message": {"DOI": "10.1234/wrong"}})))
        with self.assertRaises(ProtocolError):
            retrieve("openalex", query="x", transport=FixtureTransport(response({"error": "not data"})))

    def test_credentials_and_unpaywall_lookup(self):
        with self.assertRaises(ValueError):
            retrieve("unpaywall", doi=self.doi)
        with patch.dict(os.environ, {"OPENALEX_API_KEY": "fixture", "UNPAYWALL_EMAIL": "test@example.invalid"}):
            transport = FixtureTransport(response({"doi": "https://doi.org/" + self.doi}))
            result = retrieve("openalex", doi=self.doi, transport=transport)
            self.assertEqual(transport.requests[0][2]["headers"]["Authorization"], "Bearer fixture")
            self.assertNotIn("fixture", json.dumps(result))
            transport = FixtureTransport(response({"doi": self.doi, "is_oa": True}))
            result = retrieve("unpaywall", doi=self.doi, transport=transport)
            self.assertEqual(parse_qs(urlsplit(transport.requests[0][1]).query)["email"], ["test@example.invalid"])
            self.assertNotIn("test@example.invalid", json.dumps(result))

    def test_configured_semantic_scholar_key_is_used_but_not_returned(self):
        with patch.dict(os.environ, {"SEMANTIC_SCHOLAR_API_KEY": "sample-test-key"}):
            transport = FixtureTransport(response({"externalIds": {"DOI": self.doi}}))
            result = retrieve("semantic-scholar", doi=self.doi, transport=transport)
            self.assertEqual(transport.requests[0][2]["headers"]["x-api-key"], "sample-test-key")
            self.assertNotIn("sample-test-key", json.dumps(result))

    def test_provider_echoed_credential_is_not_returned(self):
        with patch.dict(os.environ, {"UNPAYWALL_EMAIL": "contact@example.invalid"}):
            for echoed in ("contact@example.invalid", "contact%40example.invalid"):
                with self.subTest(echoed=echoed):
                    transport = FixtureTransport(response({"doi": self.doi, "echo": echoed}))
                    with self.assertRaisesRegex(ProtocolError, "echoed request credential") as exc:
                        retrieve("unpaywall", doi=self.doi, transport=transport)
                    self.assertNotIn(echoed, str(exc.exception))

    def test_empty_search_is_valid_but_distinct(self):
        result = retrieve("semantic-scholar", query="no matches", transport=FixtureTransport(response({"data": []})))
        self.assertEqual(result["returned_count"], 0)


if __name__ == "__main__":
    unittest.main()
