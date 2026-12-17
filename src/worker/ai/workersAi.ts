/**
 * Cloudflare Workers AI runs next to the Worker, so its first token arrives in
 * a few hundred milliseconds. Gemini stays as the fallback when it fails, for
 * example once the daily free allocation is used up.
 */
export const FAST_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

type RunModel = (model: string, input: Record<string, unknown>) => Promise<unknown>;

function runModel(ai: Ai): RunModel {
	return (ai.run as unknown as RunModel).bind(ai);
}

/** Stream a completion; `onText` receives each piece as it arrives. Returns the full text. */
export async function streamText(
	ai: Ai,
	prompt: string,
	maxTokens: number,
	onText: (text: string) => void,
): Promise<string> {
	const stream = (await runModel(ai)(FAST_MODEL, {
		messages: [{ role: "user", content: prompt }],
		max_tokens: maxTokens,
		temperature: 0.2,
		stream: true,
	})) as ReadableStream<Uint8Array>;

	const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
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

			// Numeric tokens such as "91.7" can arrive as JSON numbers, not strings.
			const value = (JSON.parse(data) as { response?: unknown }).response;
			const piece = typeof value === "string" || typeof value === "number" ? String(value) : "";

			if (piece) {
				fullText += piece;
				onText(piece);
			}
		}
	}

	return fullText;
}

/** Ask for a JSON object matching `schema`. */
export async function generateJson<T>(
	ai: Ai,
	prompt: string,
	schema: Record<string, unknown>,
	maxTokens: number,
): Promise<T> {
	const result = (await runModel(ai)(FAST_MODEL, {
		messages: [{ role: "user", content: prompt }],
		max_tokens: maxTokens,
		temperature: 0.5,
		response_format: { type: "json_schema", json_schema: schema },
	})) as { response?: unknown };

	const response = typeof result.response === "string" ? JSON.parse(result.response) : result.response;

	if (!response || typeof response !== "object") {
		throw new Error("Workers AI returned no JSON object.");
	}

	return response as T;
}
