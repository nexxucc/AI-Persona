import type { EvidenceResult } from "../retrieval/types";
import { findTopics, getTopic, getTopicForRepository } from "./topics";

// How the conversation's focus evolves: every turn, existing topic weights
// decay and the topics of the current turn are boosted. Interests the visitor
// keeps returning to stay strong; ones mentioned once fade within a few turns.
const DECAY = 0.6;
const QUESTION_BOOST = 1;
const EVIDENCE_BOOST = 0.35;
const MIN_WEIGHT = 0.08;
const MAX_TOPICS = 12;
const MAX_COVERED = 24;
const MAX_ASKED = 8;
const MAX_INTENT_CHARS = 240;
const MAX_QUESTION_CHARS = 300;
const ANSWER_TOPIC_BOOST = 0.6;

export type TopicState = {
	label: string;
	weight: number;
	lastTurn: number;
	terms: string[];
};

export type ConversationState = {
	version: 1;
	turn: number;
	topics: Record<string, TopicState>;
	covered: string[];
	askedQuestions: string[];
	intent: string;
	lastQuestion: string;
	lastAnswerTopics: string[];
};

export function createConversationState(): ConversationState {
	return {
		version: 1,
		turn: 0,
		topics: {},
		covered: [],
		askedQuestions: [],
		intent: "",
		lastQuestion: "",
		lastAnswerTopics: [],
	};
}

/** The state comes back from the browser, so accept only known, bounded values. */
export function sanitizeConversationState(raw: unknown, legacyQuestions: string[] = []): ConversationState {
	const state = createConversationState();

	if (raw && typeof raw === "object") {
		const value = raw as Record<string, unknown>;
		state.turn = clampInteger(value.turn, 0, 1000);
		state.intent = cleanText(value.intent, MAX_INTENT_CHARS);
		state.lastQuestion = cleanText(value.lastQuestion, MAX_QUESTION_CHARS);
		state.covered = stringList(value.covered, MAX_COVERED, 40).filter((id) => getTopic(id));
		state.askedQuestions = stringList(value.askedQuestions, MAX_ASKED, MAX_QUESTION_CHARS);
		state.lastAnswerTopics = stringList(value.lastAnswerTopics, 4, 40).filter((id) => getTopic(id));

		if (value.topics && typeof value.topics === "object") {
			for (const [id, topic] of Object.entries(value.topics as Record<string, unknown>)) {
				const known = getTopic(id);

				if (!known || !topic || typeof topic !== "object") {
					continue;
				}

				const weight = Number((topic as Record<string, unknown>).weight);

				if (Number.isFinite(weight) && weight > 0) {
					state.topics[id] = {
						label: known.label,
						weight: Math.min(weight, 10),
						lastTurn: clampInteger((topic as Record<string, unknown>).lastTurn, 0, state.turn),
						terms: known.aliases.slice(0, 6),
					};
				}
			}
		}
	}

	if (state.askedQuestions.length === 0 && legacyQuestions.length > 0) {
		state.askedQuestions = legacyQuestions.map((item) => cleanText(item, MAX_QUESTION_CHARS)).slice(-MAX_ASKED);
	}

	return state;
}

/**
 * A follow-up that leans on earlier turns: it names no project, employer or
 * credential of its own, and either refers back ("how did you test it?") or
 * continues the thread ("what about testing?", "and the deployment?").
 */
export function isVagueFollowUp(question: string, state: ConversationState): boolean {
	if (state.turn === 0 || (Object.keys(state.topics).length === 0 && state.lastAnswerTopics.length === 0)) {
		return false;
	}

	const namesEntity = findTopics(question).some((id) => {
		const kind = getTopic(id)?.kind;
		return kind === "project" || kind === "employer" || kind === "achievement" || kind === "credential";
	});

	if (namesEntity) {
		return false;
	}

	const text = question.toLowerCase().trim();
	const refersBack =
		/\b(it|its|that|those|this|these|they|them|their|there|one|ones|same|above|previous|earlier|elaborate|example|how so)\b/.test(text) ||
		/\b(tell me more|say more|go deeper|more detail|more details)\b/.test(text);
	const continuesThread = /^(and|also|what about|how about|why|so|but)\b/.test(text);
	const wordCount = text.match(/[a-z']+/g)?.length ?? 0;

	return refersBack || continuesThread || wordCount <= 2;
}

/**
 * Tie a vague follow-up to the conversation's strongest topic, so search finds
 * the right material ("how did you deploy it? (about AI Persona)"). The answer
 * model also sees the earlier questions, so it reads the wording correctly.
 */
export function resolveFollowUp(question: string, state: ConversationState): string {
	const focus = topTopics(state, 1)[0];
	return focus ? `${question} (about ${focus.label})` : question;
}

/** Decay the old focus, then boost what this turn is about. */
export function advanceConversationState(
	state: ConversationState,
	question: string,
	resolvedQuestion: string,
	evidence: EvidenceResult[],
): { state: ConversationState; currentTopics: string[] } {
	const turn = state.turn + 1;
	const topics: Record<string, TopicState> = {};

	for (const [id, topic] of Object.entries(state.topics)) {
		const weight = topic.weight * DECAY;

		if (weight >= MIN_WEIGHT) {
			topics[id] = { ...topic, weight };
		}
	}

	const boost = (id: string, amount: number) => {
		const known = getTopic(id);

		if (!known) {
			return;
		}

		const existing = topics[id];
		topics[id] = {
			label: known.label,
			weight: Math.min((existing?.weight ?? 0) + amount, 10),
			lastTurn: turn,
			terms: known.aliases.slice(0, 6),
		};
	};

	const questionTopics = findTopics(resolvedQuestion);

	for (const id of questionTopics) {
		boost(id, QUESTION_BOOST);
	}

	// When the question names no topic ("what are you proudest of?"), the top
	// evidence shows what the answer is about. Otherwise evidence is ignored:
	// repositories that appear in many results would build up weight the
	// visitor never gave them.
	const evidenceTopics = new Set<string>();

	if (questionTopics.length === 0) {
		for (const item of evidence.slice(0, 2)) {
			const topic = getTopicForRepository(item.repositoryName);

			if (topic) {
				evidenceTopics.add(topic.id);
			}
		}
	}

	for (const id of evidenceTopics) {
		boost(id, EVIDENCE_BOOST);
	}

	const kept = Object.fromEntries(
		Object.entries(topics)
			.sort(([, left], [, right]) => right.weight - left.weight)
			.slice(0, MAX_TOPICS),
	);
	const currentTopics = questionTopics.length > 0 ? questionTopics : [...evidenceTopics].slice(0, 2);

	return {
		currentTopics,
		state: {
			version: 1,
			turn,
			topics: kept,
			covered: [...new Set([...state.covered, ...currentTopics])].slice(-MAX_COVERED),
			askedQuestions: [...state.askedQuestions, cleanText(question, MAX_QUESTION_CHARS)].slice(-MAX_ASKED),
			intent: state.intent,
			lastQuestion: cleanText(resolvedQuestion, MAX_QUESTION_CHARS),
			lastAnswerTopics: [],
		},
	};
}

/**
 * The search query: the question plus the names behind any project, employer
 * or credential it mentions, so "your internships" also finds "ML Development
 * Intern at Integra". Used for searching only, never shown or answered.
 */
export function buildRetrievalQuery(resolvedQuestion: string): string {
	const topics = findTopics(resolvedQuestion).map((id) => getTopic(id));
	const isSkill = (kind?: string) => kind === "skill" || kind === "theme";
	// "What experience do you have with voice AI?" asks about the skill. Listing
	// the employers instead would crowd out the work that answers it.
	const asksSkillExperience =
		topics.some((topic) => topic?.id === "experience") && topics.some((topic) => isSkill(topic?.kind));
	const expansions = topics
		// Projects are found by their name; their summary would only add generic words.
		.filter((topic) => topic && !topic.repository)
		.filter((topic) =>
			asksSkillExperience ? topic!.id !== "experience" : !isSkill(topic!.kind),
		)
		.slice(0, 2)
		.map((topic) => `${topic!.label}: ${topic!.summary}`);

	return expansions.length > 0 ? `${resolvedQuestion} (${expansions.join(" ")})` : resolvedQuestion;
}

/**
 * Whether the question names a specific project or employer. Keyword search
 * finds those reliably, so the slower semantic search can be skipped.
 * Broader subjects such as certifications still need semantic search.
 */
export function namesKnownSubject(question: string): boolean {
	return findTopics(question).some((id) => {
		const topic = getTopic(id);
		return Boolean(topic?.repository) || (topic?.kind === "employer" && id !== "experience");
	});
}

export function topTopics(state: ConversationState, count: number): Array<TopicState & { id: string }> {
	return Object.entries(state.topics)
		.map(([id, topic]) => ({ id, ...topic }))
		.sort((left, right) => right.weight - left.weight)
		.slice(0, count);
}

/**
 * Record what the answer was about. When the question named no project or
 * employer ("what are you proudest of?"), the answer's subject becomes part of
 * the focus, so "how did you test it?" can resolve to it next turn.
 */
export function recordAnswerTopics(
	state: ConversationState,
	answer: string,
	currentTopics: string[],
): ConversationState {
	const isEntity = (id: string) => {
		const kind = getTopic(id)?.kind;
		return kind === "project" || kind === "employer" || kind === "achievement" || kind === "credential";
	};
	// The answer's main subjects come first; later mentions are often asides.
	const answerTopics = findTopics(answer).filter(isEntity).slice(0, 2);

	if (answerTopics.length === 0) {
		return state;
	}

	const topics = { ...state.topics };

	if (!currentTopics.some(isEntity)) {
		for (const id of answerTopics) {
			const known = getTopic(id)!;
			topics[id] = {
				label: known.label,
				weight: Math.min((topics[id]?.weight ?? 0) + ANSWER_TOPIC_BOOST, 10),
				lastTurn: state.turn,
				terms: known.aliases.slice(0, 6),
			};
		}
	}

	return {
		...state,
		topics,
		lastAnswerTopics: answerTopics,
		covered: [...new Set([...state.covered, ...answerTopics])].slice(-MAX_COVERED),
	};
}

export function withIntent(state: ConversationState, intent: string | null): ConversationState {
	const cleaned = cleanText(intent, MAX_INTENT_CHARS);
	return cleaned ? { ...state, intent: cleaned } : state;
}

function cleanText(value: unknown, maxLength: number): string {
	return typeof value === "string" ? value.replace(/\s+/g, " ").trim().replace(/^"|"$/g, "").slice(0, maxLength) : "";
}

function stringList(value: unknown, maxItems: number, maxLength: number): string[] {
	return Array.isArray(value)
		? value
				.map((item) => cleanText(item, maxLength))
				.filter(Boolean)
				.slice(-maxItems)
		: [];
}

function clampInteger(value: unknown, min: number, max: number): number {
	const number = Math.floor(Number(value));
	return Number.isFinite(number) ? Math.min(Math.max(number, min), max) : min;
}
