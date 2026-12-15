"""Compatibility entry point for the original Executive build command."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build import build

build("executive", publish=True)
