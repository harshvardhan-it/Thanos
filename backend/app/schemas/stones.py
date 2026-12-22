"""Infinity Stone capability definitions.

Stones represent AI capabilities, never hardcoded AI providers or models.
"""

from enum import Enum
from typing import List

from pydantic import BaseModel


class StoneId(str, Enum):
    MIND = "mind"
    REALITY = "reality"
    SPACE = "space"
    SOUL = "soul"
    TIME = "time"
    POWER = "power"


class InfinityStone(BaseModel):
    id: StoneId
    name: str
    title: str
    color_name: str
    hex_color: str
    glow_color: str
    tagline: str
    capabilities: List[str]
    keywords: List[str]


INFINITY_STONES: List[InfinityStone] = [
    InfinityStone(
        id=StoneId.MIND,
        name="Mind Stone",
        title="Reasoning & Intelligence",
        color_name="Yellow",
        hex_color="#EAB308",
        glow_color="rgba(234, 179, 8, 0.55)",
        tagline="Logical reasoning, planning, and critical analysis",
        capabilities=[
            "Logical reasoning",
            "Complex problem-solving",
            "General intelligence",
            "Planning and analysis",
            "Critical thinking",
        ],
        keywords=["reason", "logic", "plan", "strategy", "analyze", "compare", "decide"],
    ),
    InfinityStone(
        id=StoneId.REALITY,
        name="Reality Stone",
        title="Research & Verification",
        color_name="Red",
        hex_color="#EF4444",
        glow_color="rgba(239, 68, 68, 0.55)",
        tagline="Information retrieval, fact verification, and synthesis",
        capabilities=[
            "Web research",
            "Information retrieval",
            "Fact verification",
            "Document analysis",
            "Research synthesis",
        ],
        keywords=["research", "fact", "verify", "source", "cite", "summarize", "report"],
    ),
    InfinityStone(
        id=StoneId.SPACE,
        name="Space Stone",
        title="Multimodal & Vision",
        color_name="Blue",
        hex_color="#3B82F6",
        glow_color="rgba(59, 130, 246, 0.55)",
        tagline="Image understanding, visual analysis, and file inspection",
        capabilities=[
            "Image understanding",
            "Multimodal processing",
            "Visual analysis",
            "File understanding",
            "Image-based questions",
        ],
        keywords=["image", "vision", "screenshot", "diagram", "photo", "ui", "visual"],
    ),
    InfinityStone(
        id=StoneId.SOUL,
        name="Soul Stone",
        title="Mathematics & Data",
        color_name="Orange",
        hex_color="#F97316",
        glow_color="rgba(249, 115, 22, 0.55)",
        tagline="Mathematics, statistical modeling, and structured reasoning",
        capabilities=[
            "Mathematics",
            "Statistical analysis",
            "Data interpretation",
            "Numerical reasoning",
            "Structured data processing",
        ],
        keywords=["math", "calculate", "statistics", "equation", "csv", "json", "probability"],
    ),
    InfinityStone(
        id=StoneId.TIME,
        name="Time Stone",
        title="Long-Context & Memory",
        color_name="Green",
        hex_color="#22C55E",
        glow_color="rgba(34, 197, 94, 0.55)",
        tagline="Long-context processing, memory, and large documents",
        capabilities=[
            "Long-context processing",
            "Large document analysis",
            "Conversation memory",
            "Context management",
            "Long-running tasks",
        ],
        keywords=["long", "document", "transcript", "history", "context", "memory", "book"],
    ),
    InfinityStone(
        id=StoneId.POWER,
        name="Power Stone",
        title="Code & Architecture",
        color_name="Purple",
        hex_color="#A855F7",
        glow_color="rgba(168, 85, 247, 0.55)",
        tagline="Programming, debugging, and software architecture",
        capabilities=[
            "Programming",
            "Code generation",
            "Debugging",
            "Software architecture",
            "Technical implementation",
        ],
        keywords=["code", "python", "typescript", "debug", "refactor", "api", "architecture"],
    ),
]
