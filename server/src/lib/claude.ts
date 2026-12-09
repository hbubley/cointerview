// Calls to Claude through the official Anthropic SDK (typed requests, automatic retries on 429/5xx).
//
// Every request opts into server-side fallbacks: if Claude's safety classifiers decline a request, the API
// retries it on a fallback model inside the same call, so a request isn't silently dropped.

import Anthropic from '@anthropic-ai/sdk';

export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type SystemParam = string | Anthropic.Beta.Messages.BetaTextBlockParam[];
type ToolParam = Anthropic.Beta.Messages.BetaToolUnion;

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw Object.assign(new Error('ANTHROPIC_API_KEY is not set on the server'), { statusCode: 400 });
  }
  // ANTHROPIC_BASE_URL (read by the SDK) points it at a stand-in server in tests.
  client ??= new Anthropic();
  return client;
}

export function claudeConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

const textOf = (content: Anthropic.Beta.Messages.BetaContentBlock[]): string =>
  content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');

function refusalError(message: Anthropic.Beta.Messages.BetaMessage): Error {
  const details = message.stop_details as { explanation?: string | null } | null;
  const why = details?.explanation;
  return Object.assign(new Error(`Claude declined this request${why ? `: ${why}` : '.'}`), { statusCode: 422 });
}

/** One-shot call. Resolves with the response text. */
export async function callClaude({
  system,
  messages,
  maxTokens = 1000,
}: {
  system: SystemParam;
  messages: MessageParam[];
  maxTokens?: number;
}): Promise<string> {
  const message = await anthropic().beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages,
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
  });
  if (message.stop_reason === 'refusal') throw refusalError(message);
  return textOf(message.content);
}

/**
 * One-shot call with server-side tools (e.g. web search), which run on Anthropic's side. If the server's tool
 * loop pauses (stop_reason "pause_turn"), the turn is sent back unchanged so it resumes. Resolves with the text.
 */
export async function callClaudeWithTools({
  system,
  messages,
  tools,
  maxTokens = 8000,
}: {
  system: SystemParam;
  messages: MessageParam[];
  tools: ToolParam[];
  maxTokens?: number;
}): Promise<string> {
  let convo = messages;
  for (let i = 0; i < 4; i++) {
    const message = await anthropic().beta.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages: convo,
      tools,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
    });
    if (message.stop_reason === 'refusal') throw refusalError(message);
    if (message.stop_reason !== 'pause_turn') return textOf(message.content);
    convo = [...messages, { role: 'assistant', content: message.content }];
  }
  throw new Error('Claude took too many steps. Try again.');
}
