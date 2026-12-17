import { Hono } from "hono";
import { getGeminiApiKeys } from "./ai/geminiKeys";
import { getAvailability, bookCalendarEvent } from "./calendar/googleCalendar";
import { calendarUnavailableResponse, handleCalendarChatMessage } from "./chat/calendarIntent";
import { generateGroundedAnswer } from "./chat/groundedAnswer";
import {
	advanceConversationState,
	buildRetrievalQuery,
	isVagueFollowUp,
	recordAnswerTopics,
	resolveFollowUp,
	sanitizeConversationState,
	topTopics,
	withIntent,
} from "./chat/conversationState";
import { generateFollowUpSuggestions } from "./chat/suggestions";
import { getTopic } from "./chat/topics";
import { searchExactEvidence } from "./retrieval/exactSearch";
import { retrieveHybridEvidence } from "./retrieval/hybridRetrieval";
import { handleVapiToolCalls, isAuthorizedVapiRequest } from "./voice/vapi";
import type { HealthResponse } from "../shared/types/health";
import type { AppBindings } from "./types/bindings";

const app = new Hono<{ Bindings: AppBindings }>();

app.get("/api/health", (c) => {
	const response: HealthResponse = {
		status: "ok",
		service: "ai-persona-api",
		environment: c.env?.APP_ENV ?? "development",
		timestamp: new Date().toISOString(),
	};

	return c.json(response);
});


app.post("/api/retrieval/search", async (c) => {
	const body = await c.req.json<{ query?: string }>().catch(() => null);
	const query = body?.query?.trim();

	if (!query) {
		return c.json({ error: "A non-empty query is required." }, 400);
	}

	const evidence = await retrieveHybridEvidence(
		c.env.DB,
		c.env.VECTORIZE,
		getGeminiApiKeys(c.env),
		query,
	);

	return c.json({
		query,
		evidence,
	});
});



app.post("/api/calendar/availability", async (c) => {
	const body = await c.req.json().catch(() => ({}));

	try {
		const availability = await getAvailability(c.env, body);
		return c.json(availability);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return c.json({ error: message }, 500);
	}
});

app.post("/api/calendar/book", async (c) => {
	const body = await c.req.json().catch(() => ({}));

	try {
		const booking = await bookCalendarEvent(c.env, body);
		return c.json(booking);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return c.json({ error: message }, 400);
	}
});


app.post("/api/vapi/tools", async (c) => {
	if (!isAuthorizedVapiRequest(c.env, c.req.raw)) {
		return c.json({ error: "Unauthorized Vapi tool request." }, 401);
	}

	const body = await c.req.json().catch(() => null);

	if (!body) {
		return c.json({ error: "Invalid Vapi tool payload." }, 400);
	}

	const response = await handleVapiToolCalls(c.env, body);

	return c.json(response);
});

app.post("/api/chat", async (c) => {
	const body = await c.req
		.json<{
			message?: string;
			conversationId?: string;
			conversationState?: unknown;
			recentQuestions?: unknown;
		}>()
		.catch(() => null);
	const message = body?.message?.trim();

	if (!message) {
		return c.json({ error: "A non-empty message is required." }, 400);
	}

	let calendarResponse;

	try {
		calendarResponse = await handleCalendarChatMessage(c.env, message, body?.conversationId);
	} catch (error) {
		console.error(
			"Chat booking failed:",
			(error instanceof Error ? error.message : String(error)).slice(0, 300),
		);
		calendarResponse = calendarUnavailableResponse();
	}

	if (calendarResponse) {
		return c.json(calendarResponse);
	}

	const geminiApiKeys = getGeminiApiKeys(c.env);
	const legacyQuestions = Array.isArray(body?.recentQuestions)
		? body.recentQuestions.filter((item): item is string => typeof item === "string")
		: [];
	const previousState = sanitizeConversationState(body?.conversationState, legacyQuestions);

	// A follow-up such as "how did you test it?" is rewritten into a standalone
	// question from the conversation's current focus before searching.
	const resolvedQuestion = isVagueFollowUp(message, previousState)
		? await resolveFollowUp(geminiApiKeys, message, previousState)
		: message;

	const evidence = await retrieveHybridEvidence(
		c.env.DB,
		c.env.VECTORIZE,
		geminiApiKeys,
		buildRetrievalQuery(resolvedQuestion),
		{
			finalLimit: 8,
		},
	);

	const { state: advancedState, currentTopics } = advanceConversationState(
		previousState,
		message,
		resolvedQuestion,
		evidence,
	);

	// The strongest earlier interest that is not the current topic, with a few
	// facts about it, so one suggestion can connect the two.
	const bridgeCandidate = topTopics(advancedState, 6).find((topic) => !currentTopics.includes(topic.id));
	const bridgeTopic = bridgeCandidate ? getTopic(bridgeCandidate.id) ?? null : null;
	const bridgeEvidence = bridgeTopic
		? await searchExactEvidence(c.env.DB, `${bridgeTopic.label} ${bridgeTopic.aliases[0] ?? ""}`, {
				limit: 3,
			}).catch(() => [])
		: [];

	// Follow-up suggestions are generated alongside the answer, so they add no wait.
	const [groundedAnswer, suggestionResult] = await Promise.all([
		generateGroundedAnswer(geminiApiKeys, resolvedQuestion, evidence),
		generateFollowUpSuggestions(geminiApiKeys, {
			question: resolvedQuestion,
			state: advancedState,
			currentTopics,
			evidence,
			bridgeTopic,
			bridgeEvidence,
		}),
	]);

	return c.json({
		answer: groundedAnswer.answer,
		supported: groundedAnswer.supported,
		model: groundedAnswer.model,
		citations: groundedAnswer.citations,
		suggestions: suggestionResult.suggestions,
		conversationState: withIntent(
			recordAnswerTopics(advancedState, groundedAnswer.answer, currentTopics),
			suggestionResult.intent,
		),
		evidence,
	});
});

export default app;
