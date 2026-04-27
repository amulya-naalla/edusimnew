/**
 * api.js — OpenAI API integration
 * Handles streaming teacher turns and one-shot peer answers.
 */

const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const MODEL = import.meta.env.VITE_OPENAI_MODEL || 'gpt-4o-mini';

// Runtime key (set via UI input) takes priority over .env
let _runtimeApiKey = null;

export function setApiKey(key) {
  _runtimeApiKey = key ? key.trim() : null;
}

function getKey() {
  return _runtimeApiKey || import.meta.env.VITE_OPENAI_API_KEY || '';
}

/**
 * Stream a teacher turn. Calls onChunk for each text fragment, onDone when complete.
 * @param {Array<{role:string, content:string}>} messages
 * @param {string} systemPrompt
 * @param {(chunk: string) => void} onChunk
 * @param {(fullText: string) => void} onDone
 * @param {() => void} onError
 */
export async function streamTeacherTurn(messages, systemPrompt, onChunk, onDone, onError) {
  try {
    const response = await fetch(OPENAI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${getKey()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        stream: true,
        max_tokens: 1500,
        temperature: 0.82,
        messages: [
          { role: 'system', content: systemPrompt },
          // Keep only the last 12 messages to avoid repetition loops from long context
          ...messages.slice(-12),
        ],
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      console.error('[EduSim API] Error:', err);
      onError?.();
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete line

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed === 'data: [DONE]') continue;
        if (!trimmed.startsWith('data: ')) continue;

        try {
          const json = JSON.parse(trimmed.slice(6));
          const delta = json.choices?.[0]?.delta?.content;
          if (delta) {
            fullText += delta;
            onChunk(delta);
          }
        } catch (_) { /* ignore parse errors on partial chunks */ }
      }
    }

    onDone(fullText);
  } catch (err) {
    console.error('[EduSim API] Fetch error:', err);
    onError?.();
  }
}

/**
 * Get a short peer answer (non-streamed).
 * @param {string} peerName
 * @param {'topper'|'average'|'struggling'} level
 * @param {string} concept
 * @param {string} question
 * @param {string|null} pdfContext
 * @returns {Promise<string>}
 */
export async function getPeerAnswer(peerName, level, concept, question, pdfContext = null) {
  const levelInstruction = {
    topper: 'Give a highly detailed, specific, and correct answer using exact terms and formulas (2–4 sentences). Never give a vague or generalized answer.',
    average: 'Give a mostly correct but slightly hesitant answer, trying to use specific terms but maybe missing one nuance (2–3 sentences).',
    struggling: 'Give an answer that tries to use specific terms but incorrectly connects them or gets confused (2–3 sentences). Sound unsure.',
  }[level] || 'Give a specific answer.';

  const contextInstruction = pdfContext 
    ? `\nBase your answer EXCLUSIVELY on this text and quote specific parts:\n"${pdfContext}"` 
    : '';

  try {
    const response = await fetch(OPENAI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${getKey()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        stream: false,
        max_tokens: 250,
        temperature: 0.8,
        messages: [
          {
            role: 'system',
            content: `You are ${peerName}, a college student in a ${concept} class. ${levelInstruction}${contextInstruction} Speak naturally, in first person. No narration, just the answer spoken aloud. Never use bullet points. Make sure to actually answer the specific question asked.`,
          },
          { role: 'user', content: question },
        ],
      }),
    });

    if (!response.ok) {
      return level === 'struggling' 
        ? `I think ${concept} is mainly about... actually, I'm not totally sure.` 
        : `My understanding is that ${concept} requires applying these principles to a specific scenario.`;
    }
    const data = await response.json();
    return data.choices?.[0]?.message?.content?.trim() || '...';
  } catch {
    return level === 'struggling' 
      ? `I... uh... I don't really get how ${concept} works yet.` 
      : `I believe ${concept} relies on the core framework we just discussed.`;
  }
}

/**
 * Fallback text when API is unavailable.
 */
export const FALLBACK_DIALOGUE = [
  "Let me gather my thoughts for a moment...",
  "That is a fascinating area. Give me just a second.",
  "Interesting question - let me think through this carefully.",
];

export function getFallbackDialogue() {
  return FALLBACK_DIALOGUE[Math.floor(Math.random() * FALLBACK_DIALOGUE.length)];
}

/**
 * Generate a personalised in-class doubt / thought for a peer student.
 * Returns a short string (≤ 12 words) reflecting their intelligence level.
 *
 * @param {string} peerName
 * @param {'topper'|'average'|'struggling'} level
 * @param {string} concept
 * @param {string|null} pdfContext
 * @returns {Promise<string>}
 */
export async function generatePeerDoubt(peerName, level, concept, pdfContext = null) {
  const levelPrompt = {
    topper:
      'You are a sharp, advanced student. Think of a deep, insightful question or observation ' +
      'that shows you grasp the basics and are pushing beyond them — an edge case, a real-world ' +
      'connection, or a critical nuance about the concept.',
    average:
      'You are an average student following along. Think of a genuine, mid-level doubt — ' +
      'something you partially understand but want clarified. Slightly imprecise wording is natural.',
    struggling:
      'You are a struggling student who is confused. Think of a very basic doubt ' +
      'that reveals a fundamental misunderstanding — mixing up terms, asking definitional questions, ' +
      'or wondering if this will be on the exam.',
  }[level] || 'You are a curious student. Express a genuine doubt about the topic.';

  const topicCtx = pdfContext
    ? `Topic context (excerpt): "${pdfContext.substring(0, 400)}"`
    : `Topic: "${concept}"`;

  // Static fallbacks per level in case API fails
  const fallbacks = {
    topper:    [
      `Does ${concept} break down at quantum scales?`,
      `How does this connect to real-world engineering?`,
      `Is there a more elegant proof of this?`,
      `What's the edge case where this formula fails?`,
    ],
    average:   [
      `Wait, can you explain that part again?`,
      `So this is basically like... energy conservation?`,
      `I sort of get it but not fully.`,
      `Does this tie into what we did last week?`,
    ],
    struggling:[
      `Is this going to be on the test?`,
      `I have no idea what's happening.`,
      `I should have revised last night...`,
      `Is this the same thing as the other formula?`,
    ],
  };
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const fb = pick(fallbacks[level] || fallbacks.average);

  try {
    const response = await fetch(OPENAI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${getKey()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        stream: false,
        max_tokens: 40,
        temperature: 0.95,
        messages: [
          {
            role: 'system',
            content:
              `You are ${peerName}, a college student sitting in class right now. ` +
              `${levelPrompt} ${topicCtx}. ` +
              `Output ONLY one inner thought or doubt as if you are thinking to yourself silently. ` +
              `Maximum 12 words. Natural, personal inner monologue. No quotes. No trailing punctuation.`,
          },
          { role: 'user', content: 'What are you thinking right now in class?' },
        ],
      }),
    });

    if (!response.ok) return fb;
    const data = await response.json();
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || fb;
  } catch {
    return fb;
  }
}
