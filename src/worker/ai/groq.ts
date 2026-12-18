import type { AppBindings } from "../types/bindings";

/**
 * Groq serves open models fast enough that a whole answer arrives in well under
 * a second. Rate limits are per model and per account (about 100 requests a
 * day on the free plan), so keys and then models are tried in order.
 */
export const GROQ_MODELS = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"];
const REQUEST_TIMEOUT_MS = 10000;

class GroqError extends Error {
	constructor(
		message: string,
		readonly status: number,
	) {
		super(message);
	}
}

/**
 * `GROQ_API_KEYS` is a comma-separated list; `GROQ_API_KEY` is a single key
 * added last. Order is kept and duplicates are removed, as with Gemini keys.
 */
export function getGroqApiKeys(env: AppBindings): string[] {
	const keys = [...(env.GROQ_API_KEYS ?? "").split(","), env.GROQ_API_KEY ?? ""]
		.map((key) => key.trim())
		.filter(Boolean);

	return [...new Set(keys)];
}

/**
 * Stream an answer, rotating keys on rate limits or rejected keys and moving
 * to the next model on other errors. Once text has been sent it cannot be
 * retried, so a failure after that is thrown. Returns the text and the model.
 */
export async function streamGroqWithRotation(
	apiKeys: string[],
	prompt: string,
	maxTokens: number,
	onText: (text: string) => void,
): Promise<{ text: string; model: string }> {
	let streamed = false;
	let lastError: unknown = new Error("No Groq key is configured.");

	for (const model of GROQ_MODELS) {
		for (const apiKey of apiKeys) {
			try {
				const text = await streamGroqText(apiKey, model, prompt, maxTokens, (piece) => {
					streamed = true;
					onText(piece);
				});
				return { text, model };
			} catch (error) {
				lastError = error;

				if (streamed) {
					throw error;
				}

				const status = error instanceof GroqError ? error.status : 0;

				// Another key can help with a rate limit or a rejected key; other
				// errors would repeat with every key, so try the next model.
				if (status !== 429 && status !== 401 && status !== 403) {
					break;
				}
			}
		}
	}

	throw lastError;
}

/** Stream a completion from one Groq model; `onText` receives each piece. Returns the full text. */
async function streamGroqText(
	apiKey: string,
	model: string,
	prompt: string,
	maxTokens: number,
	onText: (text: string) => void,
): Promise<string> {
	const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
		method: "POST",
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		headers: {
			Authorization: `Bearer ${apiKey}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			model,
			messages: [{ role: "user", content: prompt }],
			max_tokens: maxTokens,
			temperature: 0.2,
			stream: true,
			// Keep thinking short; only the answer text is streamed to the visitor.
			reasoning_effort: model.startsWith("openai/gpt-oss") ? "low" : "none",
		}),
	});

	if (!response.ok || !response.body) {
		throw new GroqError(
			`Groq ${model} failed: ${response.status} ${(await response.text()).slice(0, 200)}`,
			response.status,
		);
	}

	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = "";
	let fullText = "";

	for (;;) {
		const { value, done } = await reader.read();

		if (done) {
			break;
		}

		buffer += value;
		const lines = buffer.split("\n");
		buffer = lines.pop() ?? "";

		for (const line of lines) {
			const data = line.startsWith("data:") ? line.slice(5).trim() : "";

			if (!data || data === "[DONE]") {
				continue;
			}

			const piece = (JSON.parse(data) as { choices?: Array<{ delta?: { content?: unknown } }> }).choices?.[0]
				?.delta?.content;

			if (typeof piece === "string" && piece) {
				fullText += piece;
				onText(piece);
			}
		}
	}

	return fullText;
}
