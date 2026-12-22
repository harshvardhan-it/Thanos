"""Lightweight repository secret hygiene scanner for Project THANOS."""

from __future__ import annotations

from pathlib import Path
import re
import sys

REPO_ROOT = Path(__file__).resolve().parents[1]

# High-confidence provider key patterns (placeholders like `your-...` won't match)
SECRET_PATTERNS = [
    ("NVIDIA NIM API Key", re.compile(r"nvapi-[A-Za-z0-9_-]{20,}")),
    ("OpenRouter API Key", re.compile(r"sk-or-v1-[A-Za-z0-9]{20,}")),
    ("Hugging Face Token", re.compile(r"hf_[A-Za-z0-9]{20,}")),
    ("Generic OpenAI-style Key", re.compile(r"sk-(?!or-v1-your)[A-Za-z0-9]{32,}")),
]

TARGET_PATHS = [
    REPO_ROOT / ".env.example",
    REPO_ROOT / "README.md",
    REPO_ROOT / "render.yaml",
    REPO_ROOT / "vercel.json",
    REPO_ROOT / "backend" / "app",
    REPO_ROOT / "backend" / "tests",
    REPO_ROOT / "frontend" / "src",
]

IGNORE_SUFFIXES = {".pyc", ".png", ".jpg", ".glb", ".woff2", ".ico"}


def scan_repository() -> list[str]:
    findings: list[str] = []

    env_path = REPO_ROOT / ".env"
    example_path = REPO_ROOT / ".env.example"
    if env_path.exists() and example_path.exists():
        if env_path.read_bytes() == example_path.read_bytes():
            findings.append(".env.example must not be byte-identical to .env")

    files_to_scan: list[Path] = []
    for target in TARGET_PATHS:
        if not target.exists():
            continue
        if target.is_file():
            files_to_scan.append(target)
        else:
            for item in target.rglob("*"):
                if item.is_file() and item.suffix.lower() not in IGNORE_SUFFIXES:
                    files_to_scan.append(item)

    for path in files_to_scan:
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        rel = path.relative_to(REPO_ROOT)
        for label, pattern in SECRET_PATTERNS:
            if pattern.search(text):
                findings.append(f"Potential leaked {label} pattern detected in {rel}")

    return findings


def main() -> int:
    findings = scan_repository()
    if findings:
        for item in findings:
            print(f"[SECRET SCAN FAILED] {item}", file=sys.stderr)
        return 1
    print("[SECRET SCAN OK] No exposed credentials detected.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
