#!/usr/bin/env python3
"""Run staged-file checks without shell interpolation or changing the index."""
import json
from pathlib import Path
import subprocess
import sys

import yaml

check, *files = sys.argv[1:]
if check == "gofmt":
    result = subprocess.run(["gofmt", "-l", *files], capture_output=True, text=True)
    print(result.stdout, end="")
    print(result.stderr, end="", file=sys.stderr)
    sys.exit(result.returncode or bool(result.stdout))
if check in ("prettier", "eslint"):
    args = ["--check"] if check == "prettier" else ["--max-warnings=0"]
    paths = [str(Path("..").joinpath(file)) for file in files]
    sys.exit(subprocess.call(["bun", "--no-env-file", "x", "--no-install", check, *args, "--", *paths], cwd="frontend"))


def is_sops_encrypted(path):
    """True for a SOPS dotenv file whose every value is encrypted (the repo tracks these on purpose)."""
    if not path.name.endswith(".sops.env"):
        return False
    try:
        lines = [line for line in path.read_text(encoding="utf-8").splitlines() if line.strip() and not line.startswith("#")]
    except (OSError, UnicodeDecodeError):
        return False
    values = {}
    for line in lines:
        key, separator, value = line.partition("=")
        if not separator:
            return False
        values[key] = value
    if "sops_mac" not in values:
        return False
    return all(key.startswith("sops_") or value.startswith("ENC[") for key, value in values.items())


failed = False
for file in files:
    path = Path(file)
    try:
        if check == "credentials":
            if is_sops_encrypted(path):
                continue
            if (path.name.startswith(".env") and path.name != ".env.example") or path.name.endswith(".env") or ".aws" in path.parts or path.suffix in (".pem", ".key", ".p12", ".pfx"):
                raise ValueError("credential/environment file must not be committed")
        else:
            text = path.read_text(encoding="utf-8")
            if check == "syntax":
                if path.suffix == ".json":
                    json.loads(text)
                else:
                    list(yaml.safe_load_all(text))
            elif check == "conflicts":
                if any(line.startswith(("<<<<<<< ", "=======", ">>>>>>> ")) for line in text.splitlines()):
                    raise ValueError("unresolved merge conflict marker")
                if "PRIVATE KEY-----" in text:
                    raise ValueError("private key material must not be committed")
    except (ValueError, OSError, yaml.YAMLError) as error:
        print(f"{file}: {error}", file=sys.stderr)
        failed = True
sys.exit(failed)
