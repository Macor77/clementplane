"""Compose a disposable integration tree without changing HEAD, refs or the checkout."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

MAIN = "2f19bcc5525e49ec0178d06316f464125a24ad34"
BASE = "0aaed7dfa45c240150efaad39e0c54b87675a3a2"
NAV = "src/components/trainer/TrainerNavigation.jsx"
PILOT = {
    NAV: "6f5ac3175e9cbecc714091471f091b1575ac7dc0",
    "package.json": "6d8432440fbafa602938981fc472c10609683b40",
    "package-lock.json": "ac48f2af979457449c2591eaf40ac1321faf65a2",
}
RESOLVED_NAV = "3b46a717e34c07eb19d85895b0f1c62fd252613c"


def git(*args, **kwargs):
    return subprocess.check_output(["git", *args], **kwargs).decode("utf-8").rstrip("\n")


def compose(pilot, destination):
    if not re.fullmatch("[a-f0-9]{40}", pilot) or git("merge-base", "--all", pilot, MAIN) != BASE:
        raise SystemExit("Unexpected revision or merge base")
    if any(git("rev-parse", f"{pilot}:{path}") != blob for path, blob in PILOT.items()):
        raise SystemExit("Pilot sources changed, review the resolution")
    result = subprocess.run(["git", "merge-tree", "--write-tree", "--name-only", "--no-messages",
                             pilot, MAIN], stdout=subprocess.PIPE, text=True)
    lines = result.stdout.splitlines()
    if result.returncode != 1 or not lines or sorted(lines[1:]) != sorted(PILOT):
        raise SystemExit("Unexpected integration conflicts")

    # Preserve the live sharing tabs and the pilot's conditional billing menu.
    live = git("show", f"{MAIN}:{NAV}")
    nav = git("show", f"{pilot}:{NAV}")
    start, end = "  { id: 'of',", "  { id: 'profil',"
    nav = nav[:nav.index(start)] + live[live.index(start):live.index(end)] + nav[nav.index(end):]
    nav = nav.replace("const sectionsFor", "const documentSharingTab = 'dossier?vue=partager';\nconst sectionsFor")
    nav = nav.replace("return 'dossier?vue=' + view;", "return documentSharingTab;")
    if git("hash-object", "-w", "--stdin", input=(nav + "\n").encode()) != RESOLVED_NAV:
        raise SystemExit("Unexpected navigation result")

    # Both pilot manifests already include the main branch's papaparse and Vite changes.
    with tempfile.TemporaryDirectory() as folder:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(folder) / "index"))
        git("read-tree", lines[0], env=env)
        for path, blob in {**PILOT, NAV: RESOLVED_NAV}.items():
            git("update-index", "--cacheinfo", f"100644,{blob},{path}", env=env)
        out = Path(destination).absolute()
        out.mkdir(mode=0o700, exist_ok=False)
        git("checkout-index", "--all", f"--prefix={out}/", env=env)
    print(f"Preview only · {pilot} + {MAIN} · three reviewed conflicts")


if __name__ == "__main__":
    compose(*sys.argv[1:])
