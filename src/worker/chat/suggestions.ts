import { withGeminiKeyRotation } from "../ai/geminiKeys";
import type { EvidenceResult } from "../retrieval/types";
import { GROUNDED_CHAT_MODEL } from "./groundedAnswer";

// A light model first (fast, and less often overloaded), then the answer model.
const SUGGESTION_MODELS = ["gemini-flash-lite-latest", GROUNDED_CHAT_MODEL];

const SUGGESTION_COUNT = 3;
const MAX_EVIDENCE_ITEMS = 8;
const MAX_EVIDENCE_CHARS = 320;
const MAX_SUGGESTION_CHARS = 90;
const SUGGESTION_TIMEOUT_MS = 6000;

export const STARTER_SUGGESTIONS = [
	"What did you build at NoQuant Labs?",
	"How does BargeSense tell a backchannel from an interruption?",
	"Which project best shows your AI engineering skills?",
];

// Wording that would expose how the assistant works internally.
const FORBIDDEN_PATTERN =
	/\b(resume (versions?|variants?)|tailored resumes?|retrieved|indexed|chunks?|corpus)\b/i;

// Readable names for repositories, used when suggestions are built locally.
const REPOSITORY_DISPLAY_NAMES: Record<string, string> = {
	bargesense: "BargeSense",
	"yubi-challenge-illiquid-bonds": "your illiquid bond valuation engine",
	"AI-Persona": "AI Persona",
	"NLP-Research-Assistant": "your NLP research assistant",
	"ai-shopify-creator": "AI Shopify Creator",
	"ChandraQuant-Siddhanta": "ChandraQuant",
	CellSignalMapper: "your drone cell-signal mapper",
	"krino-ai": "Krino",
	raahi: "Raahi",
	"Compliance-compiler": "the Compliance Compiler",
};

/**
 * Suggest follow-up questions a visitor is likely to ask next, grounded in the
 * evidence retrieved for the current question so every suggestion can be
 * answered. Runs alongside answer generation; on any failure or timeout it
 * falls back to suggestions built from the evidence itself.
 */
export async function generateFollowUpSuggestions(
	apiKeys: string[],
	question: string,
	recentQuestions: string[],
	evidence: EvidenceResult[],
): Promise<string[]> {
	const asked = [...recentQuestions, question];
	const fallback = () => buildFallbackSuggestions(evidence, asked);

	if (apiKeys.length === 0 || evidence.length === 0) {
		return fallback();
	}

	try {
		const prompt = buildSuggestionPrompt(question, recentQuestions, evidence);
		const generated = await withTimeout(requestWithModelFallback(apiKeys, prompt), SUGGESTION_TIMEOUT_MS);
		const cleaned = cleanSuggestions(generated, asked);

		return cleaned.length >= 2 ? cleaned : mergeUnique(cleaned, fallback());
	} catch {
		return fallback();
	}
}

function buildSuggestionPrompt(
	question: string,
	recentQuestions: string[],
	evidence: EvidenceResult[],
): string {
	const evidenceLines = evidence.slice(0, MAX_EVIDENCE_ITEMS).map((item, index) => {
		const label = item.repositoryName ?? item.title;
		const content = item.content.replace(/\s+/g, " ").trim().slice(0, MAX_EVIDENCE_CHARS);
		return `${index + 1}. [${label}] ${content}`;
	});

	return [
		"You suggest follow-up questions for a recruiter chatting with Vansh Jain's interview assistant.",
		`Write exactly ${SUGGESTION_COUNT} short questions the visitor is most likely to want to ask next.`,
		"Rules:",
		"- Address Vansh as \"you\".",
		"- Each question must be answerable from the facts below and must name a specific project, employer, tool, metric or skill that appears in them.",
		"- Follow the thread of the conversation: go deeper on what was just asked, or move to a closely related project or skill.",
		"- Do not repeat or rephrase a question the visitor already asked.",
		"- Keep each question under 12 words, natural and polished, ending with a question mark.",
		"- Never mention resumes versions, documents, sources, evidence, search or how the assistant works.",
		"",
		recentQuestions.length > 0
			? `Earlier questions from the visitor:\n${recentQuestions.map((item) => `- ${item}`).join("\n")}`
			: "This is the visitor's first question.",
		"",
		`Latest question: ${question}`,
		"",
		"Facts available:",
		...evidenceLines,
	].join("\n");
}

async function requestWithModelFallback(apiKeys: string[], prompt: string): Promise<unknown> {
	let lastError: unknown = new Error("No suggestion model was tried.");

	for (const model of SUGGESTION_MODELS) {
		try {
			return await withGeminiKeyRotation(apiKeys, (apiKey) => requestSuggestions(apiKey, model, prompt));
		} catch (error) {
			lastError = error;
		}
	}

	throw lastError;
}

async function requestSuggestions(apiKey: string, model: string, prompt: string): Promise<unknown> {
	const response = await fetch(
		`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				contents: [{ role: "user", parts: [{ text: prompt }] }],
				generationConfig: {
					temperature: 0.6,
					maxOutputTokens: 200,
					responseMimeType: "application/json",
					responseSchema: {
						type: "ARRAY",
						items: { type: "STRING" },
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

	return JSON.parse(text);
}

function cleanSuggestions(raw: unknown, asked: string[]): string[] {
	if (!Array.isArray(raw)) {
		return [];
	}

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
			askedKeys.has(key) ||
			result.some((existing) => normalise(existing) === key)
		) {
			continue;
		}

		result.push(suggestion);

		if (result.length === SUGGESTION_COUNT) {
			break;
		}
	}

	return result;
}

function buildFallbackSuggestions(evidence: EvidenceResult[], asked: string[]): string[] {
	const repositories = [
		...new Set(
			evidence
				.filter((item) => item.repositoryName && isCuratedProject(item))
				.map((item) => item.repositoryName as string),
		),
	];
	const candidates: string[] = [];

	for (const repository of repositories.slice(0, 2)) {
		const name = displayRepositoryName(repository);
		candidates.push(`What problem does ${name} solve?`);
		candidates.push(`What was the hardest part of building ${name}?`);
	}

	candidates.push(...STARTER_SUGGESTIONS);

	return cleanSuggestions(candidates, asked);
}

function isCuratedProject(item: EvidenceResult): boolean {
	const curation = item.metadata?.curation as { status?: string; priority?: string } | undefined;

	return (
		curation?.status === "canonical" ||
		curation?.status === "active" ||
		curation?.priority === "high"
	);
}

function displayRepositoryName(repository: string): string {
	return (
		REPOSITORY_DISPLAY_NAMES[repository] ??
		repository
			.replace(/[-_]+/g, " ")
			.replace(/\b\w/g, (letter) => letter.toUpperCase())
	);
}

function mergeUnique(first: string[], second: string[]): string[] {
	const merged = [...first];

	for (const item of second) {
		if (merged.length >= SUGGESTION_COUNT) {
			break;
		}

		if (!merged.some((existing) => normalise(existing) === normalise(item))) {
			merged.push(item);
		}
	}

	return merged;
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
