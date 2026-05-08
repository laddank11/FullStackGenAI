/**
 * manager.js — Prompt version manager.
 *
 * Central registry of all prompt templates. Routes load prompts through
 * here — never importing template files directly. This means you can
 * change which version is active in one place.
 */

import { template as chatV1 }      from './templates/chat.v1.js';
import { template as ragV1, buildContext } from './templates/rag.v1.js';

// Version registry — update this to promote a new version
const ACTIVE_VERSIONS = {
  chat: chatV1,
  rag:  ragV1,
};

/**
 * Get the active system prompt for a given template name.
 * Optionally fill in variables like {{context}}.
 *
 * @param {'chat'|'rag'} name
 * @param {object}       [vars]  - Variables to interpolate into the template
 * @returns {string}             - Final system prompt string
 */
export function getSystemPrompt(name, vars = {}) {
  const template = ACTIVE_VERSIONS[name];

  if (!template) {
    throw new Error(`Unknown prompt template: "${name}". Available: ${Object.keys(ACTIVE_VERSIONS).join(', ')}`);
  }

  let prompt = template.system;

  // Simple variable interpolation: replace {{key}} with vars[key]
  for (const [key, value] of Object.entries(vars)) {
    prompt = prompt.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value);
  }

  return prompt;
}

/**
 * Get the version string for the active template (useful for logging/debugging).
 */
export function getPromptVersion(name) {
  return ACTIVE_VERSIONS[name]?.version || 'unknown';
}

// Re-export buildContext so RAG service doesn't need to import from templates directly
export { buildContext };
