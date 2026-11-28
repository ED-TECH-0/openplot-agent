export const PRESETS = [
  { id: 'gemini', name: 'Google Gemini', kind: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', color: '#7fb2ff', proxy: false, models: [], hint: 'Create a key at aistudio.google.com/apikey. Models are fetched automatically once you paste your key.' },
  { id: 'xai', name: 'xAI Grok', kind: 'openai', base: 'https://api.x.ai/v1', color: '#e6e6ea', proxy: false, models: [], hint: 'Create a key at console.x.ai. Models are fetched automatically once you paste your key.' },
  { id: 'nvidia', name: 'NVIDIA NIM', kind: 'openai', base: 'https://integrate.api.nvidia.com/v1', color: '#8fd11a', proxy: true, models: [], hint: 'Keys start with nvapi- (build.nvidia.com). NVIDIA blocks direct browser calls, so this provider uses the proxy.' },
  { id: 'openai', name: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1', color: '#74e0c0', proxy: false, models: [], hint: 'platform.openai.com/api-keys. Models are fetched automatically once you paste your key.' },
  { id: 'anthropic', name: 'Anthropic Claude', kind: 'anthropic', base: 'https://api.anthropic.com/v1', color: '#f0b48f', proxy: false, models: [], hint: 'console.anthropic.com. Supports text, images, and native tool calling.' },
  { id: 'openrouter', name: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1', color: '#a9a2ff', proxy: false, models: [], hint: 'One key for hundreds of models: openrouter.ai/keys' },
  { id: 'groq', name: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', color: '#ffb27a', proxy: false, models: [], hint: 'console.groq.com/keys' },
  { id: 'mistral', name: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1', color: '#ffc766', proxy: false, models: [], hint: 'console.mistral.ai' },
  { id: 'deepseek', name: 'DeepSeek', kind: 'openai', base: 'https://api.deepseek.com/v1', color: '#8aa8ff', proxy: false, models: [], hint: 'platform.deepseek.com' },
  { id: 'together', name: 'Together AI', kind: 'openai', base: 'https://api.together.xyz/v1', color: '#9fd6ff', proxy: false, models: [], hint: 'api.together.ai' },
  { id: 'unsloth', name: 'Unsloth (local / Studio)', kind: 'openai', base: 'http://localhost:8888/v1', color: '#5fe3a1', proxy: false, noKey: true, models: [], hint: 'Connects to Unsloth local OpenAI-compatible server (adjust Base URL port if needed, optional key).' },
  { id: 'ollama', name: 'Ollama (local)', kind: 'openai', base: 'http://localhost:11434/v1', color: '#d6d6dc', proxy: false, noKey: true, models: [], hint: 'Runs on your machine. Start Ollama with OLLAMA_ORIGINS=* so the browser may call it. No key needed.' },
];
