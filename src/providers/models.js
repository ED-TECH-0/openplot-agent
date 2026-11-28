// models.js - per-model context window and capability table (spec sections 10 & 13.4).

export const MODEL_CAPS = [
  { match: /^gemini-2\.5-pro/i, window: 1000000, nativeTools: true, vision: true, reasoning: true },
  { match: /^gemini-2\.5-flash/i, window: 1000000, nativeTools: true, vision: true, reasoning: true },
  { match: /^gemini-2\.0-flash/i, window: 1000000, nativeTools: true, vision: true, reasoning: false },
  { match: /^gemini-/i, window: 128000, nativeTools: true, vision: true, reasoning: false },
  { match: /^gpt-4\.1/i, window: 1000000, nativeTools: true, vision: true, reasoning: false },
  { match: /^gpt-4o/i, window: 128000, nativeTools: true, vision: true, reasoning: false },
  { match: /^o[134]/i, window: 200000, nativeTools: true, vision: true, reasoning: true },
  { match: /^grok-4|^grok-3/i, window: 131072, nativeTools: true, vision: true, reasoning: true },
  { match: /^grok-/i, window: 131072, nativeTools: true, vision: false, reasoning: false },
  { match: /^claude-/i, window: 200000, nativeTools: true, vision: true, reasoning: true },
  { match: /deepseek-r1|deepseek-reasoner/i, window: 64000, nativeTools: false, vision: false, reasoning: true },
  { match: /deepseek-chat|deepseek-v3/i, window: 64000, nativeTools: true, vision: false, reasoning: false },
  { match: /qwen2\.5-coder|llama-3\.3-70b|llama-3\.1-405b|mistral-large|codestral/i, window: 128000, nativeTools: true, vision: false, reasoning: false },
  { match: /nemotron|mixtral/i, window: 32000, nativeTools: false, vision: false, reasoning: false },
];

export function getModelCaps(modelName = '') {
  const m = String(modelName || '').split('/').pop();
  for (const entry of MODEL_CAPS) {
    if (entry.match.test(modelName) || entry.match.test(m)) {
      return { window: entry.window, nativeTools: entry.nativeTools, vision: entry.vision, reasoning: entry.reasoning };
    }
  }
  return { window: 32000, nativeTools: true, vision: false, reasoning: false };
}
