"""Deterministic-first CapabilityDetector mapping prompts and attachments to Infinity Stones."""

from dataclasses import dataclass, field
import re
from typing import Dict, List, Optional, Set, Tuple

from app.schemas.execution import AttachmentInput, CapabilityCategory
from app.schemas.stones import StoneId

CAPABILITY_TO_STONE: Dict[CapabilityCategory, StoneId] = {
    CapabilityCategory.REASONING: StoneId.MIND,
    CapabilityCategory.GENERAL_CONVERSATION: StoneId.MIND,
    CapabilityCategory.RESEARCH: StoneId.REALITY,
    CapabilityCategory.DOCUMENT_ANALYSIS: StoneId.REALITY,
    CapabilityCategory.IMAGE_UNDERSTANDING: StoneId.SPACE,
    CapabilityCategory.MATHEMATICAL_REASONING: StoneId.SOUL,
    CapabilityCategory.DATA_ANALYSIS: StoneId.SOUL,
    CapabilityCategory.LONG_CONTEXT: StoneId.TIME,
    CapabilityCategory.PROGRAMMING: StoneId.POWER,
}

_KEYWORD_RULES: List[Tuple[CapabilityCategory, Tuple[str, ...]]] = [
    (
        CapabilityCategory.PROGRAMMING,
        (
            "code",
            "python",
            "typescript",
            "javascript",
            "react",
            "fastapi",
            "sql",
            "debug",
            "bug",
            "refactor",
            "function",
            "class ",
            "api",
            "endpoint",
            "architecture",
            "regex",
            "compile",
            "stack trace",
            "traceback",
        ),
    ),
    (
        CapabilityCategory.MATHEMATICAL_REASONING,
        (
            "math",
            "calculate",
            "equation",
            "integral",
            "derivative",
            "matrix",
            "probability",
            "statistics",
            "variance",
            "standard deviation",
            "algebra",
            "theorem",
            "proof",
            "solve for",
        ),
    ),
    (
        CapabilityCategory.DATA_ANALYSIS,
        (
            "csv",
            "json",
            "dataset",
            "dataframe",
            "metrics",
            "table",
            "correlation",
            "regression",
            "kpi",
            "chart",
            "distribution",
            "analyze data",
        ),
    ),
    (
        CapabilityCategory.RESEARCH,
        (
            "research",
            "fact check",
            "fact-check",
            "verify",
            "sources",
            "citations",
            "literature",
            "compare approaches",
            "state of the art",
            "investigate",
        ),
    ),
    (
        CapabilityCategory.DOCUMENT_ANALYSIS,
        (
            "document",
            "report",
            "contract",
            "summarize",
            "summary",
            "extract from",
            "pdf",
            "whitepaper",
        ),
    ),
    (
        CapabilityCategory.LONG_CONTEXT,
        (
            "entire transcript",
            "whole document",
            "long context",
            "across all sections",
            "full codebase",
            "book chapter",
            "large log",
        ),
    ),
    (
        CapabilityCategory.REASONING,
        (
            "reason",
            "logic",
            "plan",
            "strategy",
            "tradeoff",
            "trade-off",
            "critique",
            "pros and cons",
            "evaluate",
            "why does",
            "step by step",
            "step-by-step",
            "design a system",
        ),
    ),
    (
        CapabilityCategory.IMAGE_UNDERSTANDING,
        (
            "image",
            "screenshot",
            "photo",
            "diagram",
            "picture",
            "visual",
            "ocr",
            "look at this",
        ),
    ),
]

_PARALLEL_TRIGGERS = (
    "compare",
    "pros and cons",
    "tradeoff",
    "trade-off",
    "code review",
    "review this",
    "verify",
    "multiple perspectives",
    "second opinion",
    "critique",
    "synthesize",
)

_LONG_CONTEXT_CHAR_THRESHOLD = 12000

_COMPILED_KEYWORD_RULES: List[Tuple[CapabilityCategory, Tuple[re.Pattern[str], ...]]] = [
    (
        category,
        tuple(re.compile(rf"\b{re.escape(kw.strip())}\b") for kw in keywords),
    )
    for category, keywords in _KEYWORD_RULES
]


@dataclass
class CapabilityAnalysisResult:
    capabilities: List[CapabilityCategory]
    stones: List[StoneId]
    required_modalities: List[str] = field(default_factory=lambda: ["text"])
    estimated_input_tokens: int = 0
    should_parallelize: bool = False
    parallel_reason: Optional[str] = None


class CapabilityDetector:
    """Analyzes prompt text and attachments using deterministic rules without extra LLM calls."""

    def analyze(
        self,
        prompt: str,
        attachments: Optional[List[AttachmentInput]] = None,
        preferred_stone: Optional[StoneId] = None,
        history_chars: int = 0,
        use_all_stones: bool = False,
    ) -> CapabilityAnalysisResult:
        text = (prompt or "").strip()
        lower = text.lower()
        attached = attachments or []

        detected_caps: List[CapabilityCategory] = []
        cap_set: Set[CapabilityCategory] = set()

        def add_cap(cap: CapabilityCategory) -> None:
            if cap not in cap_set:
                cap_set.add(cap)
                detected_caps.append(cap)

        # 1. Inspect attachments first
        modalities: List[str] = ["text"]
        total_chars = len(text) + history_chars

        for att in attached:
            ctype = (att.content_type or "").lower()
            name_lower = att.name.lower()
            if ctype.startswith("image/") or att.image_data_url:
                add_cap(CapabilityCategory.IMAGE_UNDERSTANDING)
                if "image" not in modalities:
                    modalities.append("image")
            elif name_lower.endswith((".csv", ".tsv", ".json", ".xlsx")):
                add_cap(CapabilityCategory.DATA_ANALYSIS)
            elif name_lower.endswith((".py", ".ts", ".tsx", ".js", ".go", ".rs", ".java", ".sql")):
                add_cap(CapabilityCategory.PROGRAMMING)
            else:
                add_cap(CapabilityCategory.DOCUMENT_ANALYSIS)

            if att.text_content:
                total_chars += len(att.text_content)
            else:
                total_chars += min(att.size_bytes, 60000)

        # 2. Keyword & structural rules
        if "```" in text or re.search(r"\bdef\s+\w+\(|\bfunction\s+\w+\(|import\s+\w+", text):
            add_cap(CapabilityCategory.PROGRAMMING)

        if re.search(r"\d+\s*[\+\-\*/\^=]\s*\d+", text):
            add_cap(CapabilityCategory.MATHEMATICAL_REASONING)

        for category, patterns in _COMPILED_KEYWORD_RULES:
            if any(pat.search(lower) for pat in patterns):
                add_cap(category)

        # 3. Long-context detection by real character volume
        if total_chars >= _LONG_CONTEXT_CHAR_THRESHOLD:
            add_cap(CapabilityCategory.LONG_CONTEXT)

        # 4. Fallback to general conversation if no specialized capability matched
        if not detected_caps:
            add_cap(CapabilityCategory.GENERAL_CONVERSATION)

        # 5. Map capabilities to Infinity Stones
        stones: List[StoneId] = []
        stone_set: Set[StoneId] = set()

        if use_all_stones:
            stones = [
                StoneId.SPACE,
                StoneId.MIND,
                StoneId.REALITY,
                StoneId.POWER,
                StoneId.TIME,
                StoneId.SOUL,
            ]
            stone_set = set(stones)
        elif preferred_stone is not None:
            stone_set.add(preferred_stone)
            stones.append(preferred_stone)

        for cap in detected_caps:
            if (
                preferred_stone is not None
                and cap == CapabilityCategory.GENERAL_CONVERSATION
            ):
                continue
            mapped = CAPABILITY_TO_STONE[cap]
            if mapped not in stone_set:
                stone_set.add(mapped)
                stones.append(mapped)

        # 6. Parallel multi-model decision (only when genuinely beneficial, never for simple prompts)
        should_parallelize = False
        parallel_reason: Optional[str] = None

        non_trivial_caps = [
            c for c in detected_caps if c != CapabilityCategory.GENERAL_CONVERSATION
        ]
        if use_all_stones:
            should_parallelize = True
            parallel_reason = "All six Infinity Stones engaged concurrently."
        elif any(trigger in lower for trigger in _PARALLEL_TRIGGERS) and len(text.split()) >= 5:
            should_parallelize = True
            parallel_reason = "Multi-perspective comparison, verification, or review requested."
        elif len(non_trivial_caps) >= 3:
            should_parallelize = True
            parallel_reason = "Complex multi-domain prompt spans 3+ specialized capabilities."

        estimated_tokens = max(1, total_chars // 4)

        return CapabilityAnalysisResult(
            capabilities=detected_caps,
            stones=stones,
            required_modalities=modalities,
            estimated_input_tokens=estimated_tokens,
            should_parallelize=should_parallelize,
            parallel_reason=parallel_reason,
        )
