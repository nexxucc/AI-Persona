import { raceModels } from "../ai/raceModels";
import type { EvidenceResult } from "../retrieval/types";
import type { ConversationState } from "./conversationState";
import { topTopics } from "./conversationState";
import { GROUNDED_CHAT_MODEL } from "./groundedAnswer";
import { TOPICS, getTopic, type Topic } from "./topics";

// Both models are asked at once and the first valid reply wins.
const SUGGESTION_MODELS = ["gemini-flash-lite-latest", GROUNDED_CHAT_MODEL];
const MAX_EVIDENCE_ITEMS = 6;
const MAX_EVIDENCE_CHARS = 300;
const MAX_SUGGESTION_CHARS = 90;
const MAX_EXPLORE_CANDIDATES = 10;
const SUGGESTION_TIMEOUT_MS = 9000;

export const STARTER_SUGGESTIONS = [
	"What did you build at NoQuant Labs?",
	"How does BargeSense tell a backchannel from an interruption?",
	"Which project best shows your AI engineering skills?",
];

// Wording that would expose how the assistant works internally.
// Yes/no questions get one-word answers and stall the conversation.
const YES_NO_PATTERN = /^(did|do|does|is|are|was|were|have|has|had|can|could|would|will|should)\b/i;

const FORBIDDEN_PATTERN =
	/\b(resume (versions?|variants?)|tailored resumes?|retrieved|indexed|chunks?|corpus)\b/i;

export type SuggestionInput = {
	question: string;
	state: ConversationState;
	currentTopics: string[];
	evidence: EvidenceResult[];
	bridgeTopic: Topic | null;
	bridgeEvidence: EvidenceResult[];
};

export type SuggestionResult = {
	suggestions: string[];
	intent: string | null;
};

/**
 * Three follow-ups, each a different move:
 * deeper  - more on what the visitor just asked about;
 * bridge  - connect it to the next-strongest topic in the conversation;
 * explore - an area not yet discussed that fits what the visitor is after.
 * The same call rewrites the one-line summary of the visitor's intent.
 */
export async function generateFollowUpSuggestions(
	apiKeys: string[],
	input: SuggestionInput,
): Promise<SuggestionResult> {
	const exploreCandidates = pickExploreCandidates(input.state, input.currentTopics);
	const fallback = buildFallbackSuggestions(input, exploreCandidates);

	if (apiKeys.length === 0) {
		return { suggestions: fallback.slice(0, 3), intent: null };
	}

	try {
		const prompt = buildSuggestionPrompt(input, exploreCandidates);
		const generated = await withTimeout(requestWithModelFallback(apiKeys, prompt), SUGGESTION_TIMEOUT_MS);
		const cleaned = cleanSuggestions(
			[generated.deeper, generated.bridge, generated.explore],
			input.state.askedQuestions,
		);

		return {
			suggestions: mergeUnique(cleaned, fallback),
			intent: typeof generated.intent === "string" ? generated.intent : null,
		};
	} catch (error) {
		console.warn("Follow-up suggestions used the local fallback:", describeError(error));
		return { suggestions: fallback.slice(0, 3), intent: null };
	}
}

function pickExploreCandidates(state: ConversationState, currentTopics: string[]): Topic[] {
	const discussed = new Set([...state.covered, ...Object.keys(state.topics), ...currentTopics]);
	const order: Record<Topic["kind"], number> = {
		project: 0,
		employer: 0,
		skill: 1,
		theme: 1,
		achievement: 2,
		credential: 2,
	};

	return TOPICS.filter((topic) => !discussed.has(topic.id))
		.sort((left, right) => order[left.kind] - order[right.kind])
		.slice(0, MAX_EXPLORE_CANDIDATES);
}

function buildSuggestionPrompt(input: SuggestionInput, exploreCandidates: Topic[]): string {
	const focus = topTopics(input.state, 5)
		.map((topic) => `${topic.label} (${topic.weight.toFixed(2)})`)
		.join(", ");
	const current = input.currentTopics.map((id) => getTopic(id)?.label).filter(Boolean).join(", ");
	const formatEvidence = (items: EvidenceResult[]) =>
		items.slice(0, MAX_EVIDENCE_ITEMS).map((item, index) => {
			const label = item.repositoryName ?? item.title;
			const content = item.content.replace(/\s+/g, " ").trim().slice(0, MAX_EVIDENCE_CHARS);
			return `${index + 1}. [${label}] ${content}`;
		});
	const bridgeLines = input.bridgeTopic
		? [
				"",
				`Bridge facts (${input.bridgeTopic.label}): ${input.bridgeTopic.summary}`,
				...formatEvidence(input.bridgeEvidence),
			]
		: [];

	return [
		"You plan the next questions in a recruiter's conversation with Vansh Jain's interview assistant.",
		"Return JSON with four fields: deeper, bridge, explore, intent.",
		"- deeper: a question that goes further into what the visitor just asked about, answerable from the facts on the current topic.",
		input.bridgeTopic
			? `- bridge: a question about ${input.bridgeTopic.label}, an earlier interest of the visitor, answerable from the bridge facts alone. Link it to the current topic only if the facts show a real connection; never imply work that the facts do not state.`
			: "- bridge: a question on a closely related project or skill from the facts on the current topic.",
		"- explore: a question about ONE of the unexplored areas listed below, chosen to fit what the visitor is looking for.",
		"- intent: one sentence (under 25 words) describing what the visitor seems to be evaluating, updated from the previous summary with the latest question. Describe their interest; do not invent employers or roles.",
		"Rules for the three questions: address Vansh as \"you\"; name a specific project, employer, tool, metric or skill; must be answerable from the facts or area summaries given, never combining two projects or implying work they do not state; open questions only, never yes/no questions such as 'Did you also use X?'; under 12 words; natural and polished; end with a question mark; never repeat a question already asked; never mention resume versions, documents, sources, search or how the assistant works.",
		"",
		`Previous intent summary: ${input.state.intent || "none yet"}`,
		`Questions asked so far: ${input.state.askedQuestions.join(" | ") || "none"}`,
		`Conversation focus with weights (recent interests weigh more): ${focus || "none"}`,
		`Latest question: ${input.question}`,
		`Current topic: ${current || "general"}`,
		"",
		"Facts on the current topic:",
		...formatEvidence(input.evidence),
		...bridgeLines,
		"",
		"Unexplored areas:",
		...exploreCandidates.map((topic) => `- ${topic.label}: ${topic.summary}`),
	].join("\n");
}

type SuggestionPlan = {
	deeper?: unknown;
	bridge?: unknown;
	explore?: unknown;
	intent?: unknown;
};

async function requestWithModelFallback(apiKeys: string[], prompt: string): Promise<SuggestionPlan> {
	return raceModels(apiKeys, SUGGESTION_MODELS, (apiKey, model) => requestSuggestions(apiKey, model, prompt));
}

async function requestSuggestions(apiKey: string, model: string, prompt: string): Promise<SuggestionPlan> {
	const response = await fetch(
		`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
		{
			method: "POST",
			signal: AbortSignal.timeout(SUGGESTION_TIMEOUT_MS),
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				contents: [{ role: "user", parts: [{ text: prompt }] }],
				generationConfig: {
					temperature: 0.5,
					maxOutputTokens: 300,
					responseMimeType: "application/json",
					responseSchema: {
						type: "OBJECT",
						properties: {
							deeper: { type: "STRING" },
							bridge: { type: "STRING" },
							explore: { type: "STRING" },
							intent: { type: "STRING" },
						},
						required: ["deeper", "bridge", "explore", "intent"],
					},
				},
			}),
		},
	);

	if (!response.ok) {
		throw new Error(`Gemini suggestion request failed: ${response.status} ${await response.text()}`);
	}

	const payload = (await response.json()) as {
		candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
	};
	const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
	const parsed = JSON.parse(text) as SuggestionPlan;

	if (!parsed || typeof parsed !== "object") {
		throw new Error("Gemini suggestion response was not an object.");
	}

	return parsed;
}

function buildFallbackSuggestions(input: SuggestionInput, exploreCandidates: Topic[]): string[] {
	const candidates: string[] = [];

	for (const id of input.currentTopics) {
		const topic = getTopic(id);

		if (topic) {
			candidates.push(topic.question);
		}
	}

	if (input.bridgeTopic) {
		candidates.push(input.bridgeTopic.question);
	}

	candidates.push(...exploreCandidates.map((topic) => topic.question));
	candidates.push(...STARTER_SUGGESTIONS);

	return cleanSuggestions(candidates, input.state.askedQuestions);
}

function cleanSuggestions(raw: unknown[], asked: string[]): string[] {
	const askedKeys = new Set(asked.map(normalise));
	const result: string[] = [];

	for (const value of raw) {
		if (typeof value !== "string") {
			continue;
		}

		let suggestion = value.replace(/\s+/g, " ").trim().replace(/^[-*\d.)\s]+/, "");

		if (!suggestion) {
			continue;
		}

		if (!suggestion.endsWith("?")) {
			suggestion = `${suggestion.replace(/[.!]+$/, "")}?`;
		}

		const key = normalise(suggestion);

		if (
			suggestion.length > MAX_SUGGESTION_CHARS ||
			FORBIDDEN_PATTERN.test(suggestion) ||
			YES_NO_PATTERN.test(suggestion) ||
			askedKeys.has(key) ||
			result.some((existing) => normalise(existing) === key)
		) {
			continue;
		}

		result.push(suggestion);
	}

	return result;
}

function mergeUnique(first: string[], second: string[]): string[] {
	const merged = first.slice(0, 3);

	for (const item of second) {
		if (merged.length >= 3) {
			break;
		}

		if (!merged.some((existing) => normalise(existing) === normalise(item))) {
			merged.push(item);
		}
	}

	return merged;
}

function describeError(error: unknown): string {
	return (error instanceof Error ? error.message : String(error)).slice(0, 200);
}

function normalise(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("Suggestion request timed out.")), timeoutMs);

		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				clearTimeout(timer);
				reject(error);
			},
		);
	});
}
