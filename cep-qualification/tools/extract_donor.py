from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE_ROOT = ROOT / "stack" / "native-typescript"
DONOR = (
    SOURCE_ROOT
    / "foundation"
    / "presentation-carrier"
    / "CEP_LIBRARY_EDITOR_EXECUTABLE_BLUEPRINT_v1.2.17_ACCEPTED_DESIGN_REFERENCE.html"
)
OUTPUT_ROOT = ROOT / "dist"

EXPECTED_DONOR_BYTES = 672_893
EXPECTED_DONOR_SHA256 = "ea66b58ef122bf2f8ca23fd0aa9e461b07da11ea7390c451902e4b1592d396fd"
# Owner C1: retire duplicate outer parent selection paint in the generated live stylesheet.
# The immutable accepted donor bytes and reference copy remain unchanged.
OBSOLETE_PARENT_SELECTION_PAINT = '.block[data-selected=true]>.blockcontent{background:rgba(33,125,164,.055);box-shadow:inset 0 0 0 1px rgba(64,178,224,.18)}'
EXPECTED_OUTPUTS = {
    # Owner V3: generated shell boots through the explicit hydration/error boundary.
    # The immutable donor and its reference copy retain their original identity.
    "index.html": "c4824de1423c2303cd732712d159cfb76534ca0f1166f58442c2ada2df85bcac",
    "foundation/donor.css": "a5c9745e98f115809945c26f43fd3c549062d166a26abe041599d8586929158e",
    "reference/CEP_LIBRARY_EDITOR_EXECUTABLE_BLUEPRINT_v1.2.17_ACCEPTED_DESIGN_REFERENCE.html": EXPECTED_DONOR_SHA256,
}

# G-20 / VD-003 — gap "Arabic hardcoded as product-language authority".
# The generated document shell must NOT carry a baked language or direction: the active language is
# user-configurable through Settings and the shell direction follows the ACTIVE PREFERENCE.
# Resolution order mirrors foundation/global/preferences/language-policy.ts:
#   stored user preference -> browsing-context language environment -> schema placeholder.
G20_LANGUAGE_POLICY_BOOTSTRAP = """
<script>
/* G-20 LANGUAGE POLICY BOOTSTRAP - no privileged product-language authority.
   Resolution order: stored user preference -> browsing-context language environment -> schema
   placeholder (headless only). Direction: explicit chrome pin -> derived from the active locale.
   Owner: W05-CONFIGURATION - seam: foundation/global/preferences/language-policy.ts */
(function () {
  try {
    var SUP = ['ar', 'en'];
    var RTL_ENV = ['ar', 'he', 'fa', 'ur', 'ps', 'ku', 'dv', 'syr', 'ug', 'yi', 'sd', 'ckb'];
    var locale = null, pin = null, authority = 'schema-placeholder-without-browsing-context';
    try {
      var raw = localStorage.getItem('cep-foundation.preferences.v1');
      var data = raw ? JSON.parse(raw) : null;
      var globalScope = (data && data.overrides && data.overrides.global) || {};
      if (SUP.indexOf(globalScope.locale) > -1) { locale = globalScope.locale; authority = 'user-preference'; }
      if (globalScope.chromeDirection === 'rtl' || globalScope.chromeDirection === 'ltr') { pin = globalScope.chromeDirection; }
    } catch (e) {}
    if (!locale) {
      var tags = [];
      try {
        var nav = navigator;
        var declared = (nav.languages && nav.languages.length) ? nav.languages : (nav.language ? [nav.language] : []);
        for (var i = 0; i < declared.length; i++) {
          var tag = String(declared[i] || '').toLowerCase().replace(/_/g, '-');
          if (tag) tags.push(tag);
        }
      } catch (e) {}
      if (tags.length) {
        authority = 'browsing-context-language-environment';
        for (var s = 0; s < SUP.length && !locale; s++) {
          for (var k = 0; k < tags.length && !locale; k++) {
            if (tags[k] === SUP[s] || tags[k].indexOf(SUP[s] + '-') === 0) locale = SUP[s];
          }
        }
        if (!locale) {
          var primary = String(tags[0]).split('-')[0];
          locale = RTL_ENV.indexOf(primary) > -1 ? 'ar' : 'en';
        }
      }
    }
    if (!locale) locale = 'ar';
    var direction = pin || (locale === 'ar' ? 'rtl' : 'ltr');
    var root = document.documentElement;
    root.lang = locale;
    root.dir = direction;
    root.setAttribute('data-language-authority', authority);
    root.setAttribute('data-direction-authority', pin ? 'user-preference' : 'derived-from-locale:' + authority);
  } catch (e) {}
})();
</script>
"""

CANONICAL_INITIAL_SHELL = (
    '<header class="foundation-shell" data-owner="GlobalShellNavigationOwner" '
    'data-presentation="global-shell-navigation" data-shell-host="GlobalShellNavigationOwner" '
    'aria-busy="true">'
    '<div class="global-shell-primary" data-shell-region="primary">'
    '<a class="global-shell-brand" href="?surface=today" data-shell-destination="today" aria-label="CEP · Personal CEP workspace">'
    '<span class="global-shell-brandmark" aria-hidden="true">C</span>'
    '<span class="global-shell-brandcopy"><strong>CEP</strong><small>Personal CEP workspace</small></span></a>'
    '<nav class="global-shell-destinations" tabindex="-1" aria-label="CEP destinations" data-shell-destination-count="5" data-shell-route-count="23" data-shell-destination-count-frozen="false">'
    '<a class="global-shell-destination" href="?surface=today" data-shell-area="W01" data-shell-destination="today"><span class="global-shell-destination-label">Today</span><bdi class="global-shell-area-token" dir="ltr">W01</bdi></a>'
    '<a class="global-shell-destination" href="?surface=library" data-shell-area="W02" data-shell-destination="library"><span class="global-shell-destination-label">Knowledge & Learning</span><bdi class="global-shell-area-token" dir="ltr">W02</bdi></a>'
    '<a class="global-shell-destination" href="?surface=enterprise" data-shell-area="W03" data-shell-destination="enterprise"><span class="global-shell-destination-label">Simulation & Enterprise</span><bdi class="global-shell-area-token" dir="ltr">W03</bdi></a>'
    '<a class="global-shell-destination" href="?surface=evidence" data-shell-area="W04" data-shell-destination="evidence"><span class="global-shell-destination-label">Progress & Evidence</span><bdi class="global-shell-area-token" dir="ltr">W04</bdi></a>'
    '<a class="global-shell-destination" href="?surface=health" data-shell-area="W05" data-shell-destination="health"><span class="global-shell-destination-label">System & Operations</span><bdi class="global-shell-area-token" dir="ltr">W05</bdi></a>'
    '</nav>'
    '<div class="global-shell-tools" aria-label="Global tools">'
    '<button class="btn global-shell-tool" type="button" data-foundation-command="foundation.palette" aria-label="Search or command"><span aria-hidden="true">⌘</span><span>Search or command</span><bdi class="global-shell-shortcut" dir="ltr">Ctrl K</bdi></button>'
    '<button class="btn global-shell-tool global-shell-settings" type="button" data-foundation-command="foundation.settings" aria-label="Settings"><span aria-hidden="true">⚙</span><span>Settings</span></button>'
    '</div></div>'
    '<div class="global-shell-contextbar" data-shell-region="context">'
    '<div class="global-shell-context-title"><span>Current area</span><bdi dir="ltr"></bdi><strong></strong><small></small></div>'
    '<nav class="global-shell-area-nav" aria-label="Workspace navigation"></nav>'
    '<div class="global-shell-history" aria-label="Navigation history">'
    '<button class="btn" type="button" data-shell-history="back" aria-label="Back" title="Back">←</button>'
    '<button class="btn" type="button" data-shell-history="forward" aria-label="Forward" title="Forward">→</button>'
    '<span class="global-shell-local">Local workspace</span>'
    '</div></div></header>'
)


def initial_shell() -> str:
    registry = SOURCE_ROOT / "foundation/global/shell/cep-destinations.ts"
    source = registry.read_text(encoding="utf-8")
    areas = dict(re.findall(r"^\s*d\('([a-z0-9_]+)','(W0[1-5])',", source, re.M))
    default_route = re.search(r"defaultId:'([a-z0-9_]+)'", source)
    if default_route is None or default_route.group(1) not in areas:
        raise RuntimeError("CANONICAL_BOOT_SHELL_DEFAULT_ROUTE_REQUIRED")
    default = default_route.group(1)
    bootstrap = """<script>
{
  const current = new URL(location.href);
  const surface = current.searchParams.get('surface') || DEFAULT;
  const area = AREAS[surface];
  const shell = document.currentScript.previousElementSibling;
  for (const link of shell.querySelectorAll('.global-shell-destinations [data-shell-area]')) {
    const destination = new URL(link.getAttribute('href'), current);
    for (const key of ['locale', 'persistencePort']) {
      const value = current.searchParams.get(key);
      if (value) destination.searchParams.set(key, value);
    }
    link.href = destination.href;
    if (link.dataset.shellArea === area) link.setAttribute('aria-current', 'true');
  }
}
</script>""".replace("DEFAULT", json.dumps(default)).replace("AREAS", "(" + json.dumps(areas) + ")")
    return CANONICAL_INITIAL_SHELL + bootstrap


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def write_generated(relative_path: str, value: str | bytes) -> dict[str, object]:
    output = OUTPUT_ROOT / relative_path
    output.parent.mkdir(parents=True, exist_ok=True)
    payload = value.encode("utf-8") if isinstance(value, str) else value
    output.write_bytes(payload)
    digest = sha256_bytes(payload)
    expected = EXPECTED_OUTPUTS[relative_path]
    if digest != expected:
        raise RuntimeError(
            f"ZERO_DELTA_CARRIER_HASH_MISMATCH:{relative_path}:{digest}:{expected}"
        )
    return {
        "path": relative_path,
        "bytes": len(payload),
        "sha256": digest,
        "classification": "GOVERNED_GENERATED_DERIVATION",
    }


def main() -> None:
    donor_bytes = DONOR.read_bytes()
    donor_sha256 = sha256_bytes(donor_bytes)
    if len(donor_bytes) != EXPECTED_DONOR_BYTES or donor_sha256 != EXPECTED_DONOR_SHA256:
        raise RuntimeError(
            f"IMMUTABLE_DONOR_IDENTITY_MISMATCH:{len(donor_bytes)}:{donor_sha256}"
        )
    if "dist" in DONOR.relative_to(ROOT).parts:
        raise RuntimeError("GENERATED_OUTPUT_INPUT_FORBIDDEN")

    raw = donor_bytes.decode("utf-8")
    styles = re.findall(r"<style[^>]*>(.*?)</style>", raw, re.S)
    # R-09: only the two forced grid declarations exclude suppressed carrier nodes.
    styles = [re.sub(r'\.contextscope(?=\{[^}]*display:grid!important)', '.contextscope:not([data-donor-semantic="suppressed"])', style) for style in styles]
    # Retire Library-ID interaction paint; the UnifiedEditor presentation now owns
    # the same generic state for Library, Learn, Quick Notes and every Sticky host.
    def retire_library_interaction(match):
        selector = match.group(1)
        if '#blockList' in selector and any(token in selector for token in ('.blockbody', '.toggle-title', '.toggle-head')) and any(token in selector for token in (':focus', 'data-selected', 'data-block-selected')):
            return ''
        return match.group(0)
    styles = [re.sub(r'([^{}]+)\{([^{}]+)\}', retire_library_interaction, style) for style in styles]
    script = re.search(r"<script>\s*(\(\(\)=>\{.*?\}\)\(\);)\s*</script>", raw, re.S)
    if script is None:
        raise RuntimeError("ACCEPTED_DONOR_EXECUTABLE_SCRIPT_NOT_FOUND")

    html = raw[: script.start()] + raw[script.end() :]
    html = re.sub(r"<style[^>]*>.*?</style>", "", html, flags=re.S)
    # G-20: no baked product language or direction on the document shell.
    html = re.sub(r"<html[^>]*>", "<html>", html, count=1)
    html = re.sub(r'<meta charset="utf-8"\s*/?>', lambda m: m.group(0) + G20_LANGUAGE_POLICY_BOOTSTRAP, html, count=1)
    html = html.replace(
        "</head>",
        '<link rel="stylesheet" href="foundation/donor.css">'
        '<link rel="stylesheet" href="foundation/extensions.css">'
        '<link rel="stylesheet" href="foundation/global/tokens/scale.css"></head>',
    )
    html = html.replace(
        "</body>", '<script type="module" src="startup.js"></script></body>'
    )
    html = re.sub(
        r"<title>.*?</title>",
        "<title>CEP Foundation — Local proof workbench</title>",
        html,
    )
    html = re.sub(r"<body(?:\s+[^>]*)?>", '<body data-global-shell-owner="GlobalShellNavigationOwner">', html, count=1)
    html = re.sub(r'<header aria-label="التنقل العام" class="global">[\s\S]*?</header>', lambda _: initial_shell(), html, count=1)
    html = re.sub(r'(<h1[^>]*id="documentTitle"[^>]*>)(.*?)(</h1>)', r'\1Personal CEP Workspace\3', html, flags=re.S)
    neutral_block = '<article class="block block-bootstrap" data-bootstrap="true"><div class="blockcontent"><div class="blockbody" data-editable-block="true" dir="auto">Loading CEP workspace…</div></div></article>'
    html = re.sub(r'(<div[^>]*id="blockList"[^>]*>)(.*?)(</div>\s*<div class="gap")', rf'\1{neutral_block}\3', html, flags=re.S)
    neutral_banner = '<div class="bmain"><div class="crumbs"><span>CEP</span><span>›</span><span>Workspace</span><bdi dir="ltr" id="bannerKuId"></bdi></div><div class="titlerow"><h1 class="title" data-editable="title" id="bannerTitle">CEP Workspace</h1><span class="badge accent">Workspace</span></div><div class="secondary"><span>Loading workspace…</span></div><div class="tags"></div></div>'
    html = re.sub(r'(<section[^>]*id="topBanner"[^>]*>)(.*?)(</section>)', rf'\1{neutral_banner}\3', html, flags=re.S)

    outputs = [
        write_generated("foundation/donor.css", "\n".join(styles).replace(OBSOLETE_PARENT_SELECTION_PAINT, "")),
        write_generated("index.html", html),
        write_generated(
            "reference/CEP_LIBRARY_EDITOR_EXECUTABLE_BLUEPRINT_v1.2.17_ACCEPTED_DESIGN_REFERENCE.html",
            donor_bytes,
        ),
    ]
    print(
        json.dumps(
            {
                "pass": True,
                "policy": "IMMUTABLE_ACCEPTED_DONOR_TO_GOVERNED_LIVE_CARRIER_OUTPUTS",
                "input": {
                    "path": DONOR.relative_to(ROOT).as_posix(),
                    "bytes": len(donor_bytes),
                    "sha256": donor_sha256,
                    "classification": "IMMUTABLE_ACCEPTED_DONOR_INPUT",
                },
                "outputs": outputs,
                "dist_inputs": [],
            },
            indent=2,
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
