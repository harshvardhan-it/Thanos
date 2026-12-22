import type { StoneId } from '../types/thanos'

export interface StoneStorytellingMeta {
  number: string
  artifact: string
  shortDomain: string
  capabilityHeading: string
  plaqueLabel: string
  headline: string
  chronicle: string
  functions: string[]
  atelierColor: string
}

/**
 * Exact left-to-right visual sequence matching the supplied Infinity Stones reference:
 * SPACE (Blue) · MIND (Yellow/Gold) · REALITY (Red) · POWER (Purple) · TIME (Green) · SOUL (Orange)
 */
export const ATELIER_STONE_ORDER: StoneId[] = [
  'space',
  'mind',
  'reality',
  'power',
  'time',
  'soul',
]

export const ATELIER_STONE_COLORS: Record<StoneId, string> = {
  space: '#2379F5',
  mind: '#F5D51B',
  reality: '#D83232',
  power: '#A848F5',
  time: '#22C55E',
  soul: '#F08A2D',
}

export const STONE_STORYTELLING: Record<StoneId, StoneStorytellingMeta> = {
  space: {
    number: '01',
    artifact: 'Tesseract',
    shortDomain: 'Multimodal & Vision',
    capabilityHeading: 'MULTIMODAL INTELLIGENCE',
    plaqueLabel: '01 | SPACE • TESSERACT • Multimodal & Vision',
    headline: 'Perception across visual and spatial dimensions.',
    chronicle:
      'Deep cobalt crystalline shard radiant from within — enabling image understanding, visual inspection, and multimodal document processing.',
    functions: [
      'Image understanding',
      'Document processing',
      'Visual analysis',
      'Multimodal interaction',
      'Data extraction',
    ],
    atelierColor: ATELIER_STONE_COLORS.space,
  },
  mind: {
    number: '02',
    artifact: 'Chitauri Jewel',
    shortDomain: 'Reasoning & Logic',
    capabilityHeading: 'REASONING & INTELLIGENCE',
    plaqueLabel: '02 | MIND • CHITAURI JEWEL • Reasoning & Logic',
    headline: 'The intelligence behind every decision.',
    chronicle:
      'Burnished golden mineral core forged to govern structured cognition — coordinating multi-step reasoning, agent planning, and synthesis.',
    functions: [
      'Complex reasoning',
      'Problem solving',
      'Logical analysis',
      'Decision intelligence',
      'AI agent planning',
    ],
    atelierColor: ATELIER_STONE_COLORS.mind,
  },
  reality: {
    number: '03',
    artifact: 'Aether',
    shortDomain: 'Transformation',
    capabilityHeading: 'TRANSFORMATION',
    plaqueLabel: '03 | REALITY • AETHER • Transformation',
    headline: 'Turning intent into form.',
    chronicle:
      'Crimson-ruby irregular crystal glowing from its molten center — driving generative transformation, style adaptation, and state modeling.',
    functions: [
      'Intent transformation',
      'Style adaptation',
      'Generative design',
      'State modeling',
      'Form synthesis',
    ],
    atelierColor: ATELIER_STONE_COLORS.reality,
  },
  power: {
    number: '04',
    artifact: 'Orb',
    shortDomain: 'Code & Execution',
    capabilityHeading: 'CODING & EXECUTION',
    plaqueLabel: '04 | POWER • ORB • Code & Execution',
    headline: 'Concentrated force for engineering creation.',
    chronicle:
      'Rugged violet-amethyst cluster surging with incandescent plasma — accelerating architecture, code generation, debugging, and execution.',
    functions: [
      'Code generation',
      'Programming assistance',
      'Debugging',
      'Technical execution',
      'Development workflows',
    ],
    atelierColor: ATELIER_STONE_COLORS.power,
  },
  time: {
    number: '05',
    artifact: 'Time Stone',
    shortDomain: 'Analysis & Search',
    capabilityHeading: 'ANALYSIS & SEARCH',
    plaqueLabel: '05 | TIME • TIME STONE • Analysis & Search',
    headline: 'Turn context into answers.',
    chronicle:
      'Emerald mineral prism blazing with bright harmonic light — powering semantic search, retrieval, and synthesis across large documents.',
    functions: [
      'Document search',
      'Semantic retrieval',
      'Entity extraction',
      'Citation lookup',
      'Report synthesis',
    ],
    atelierColor: ATELIER_STONE_COLORS.time,
  },
  soul: {
    number: '06',
    artifact: 'Soul Gem',
    shortDomain: 'Emotion & Context',
    capabilityHeading: 'EMOTION & CONTEXT',
    plaqueLabel: '06 | SOUL • SOUL GEM • Emotion & Context',
    headline: 'Read the room behind the request.',
    chronicle:
      'Warm amber-ember crystal illuminated from within — powering sentiment, tone, and context-aware response.',
    functions: [
      'Sentiment analysis',
      'Tone detection',
      'Context awareness',
      'Persona memory',
      'Empathetic routing',
    ],
    atelierColor: ATELIER_STONE_COLORS.soul,
  },
}
