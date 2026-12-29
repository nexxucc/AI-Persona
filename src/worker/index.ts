import { Hono } from "hono";
import { cors } from "hono/cors";
import { getGeminiApiKeys } from "./ai/geminiKeys";
import { getGroqApiKeys } from "./ai/groq";
import { getAvailability, bookCalendarEvent } from "./calendar/googleCalendar";
import { calendarUnavailableResponse, handleCalendarChatMessage } from "./chat/calendarIntent";
import { streamGroundedAnswer, type GroundedAnswer } from "./chat/groundedAnswer";
import {
	advanceConversationState,
	buildRetrievalQuery,
	isVagueFollowUp,
	namesKnownSubject,
	recordAnswerTopics,
	resolveFollowUp,
	sanitizeConversationState,
	topTopics,
	withIntent,
} from "./chat/conversationState";
import { generateFollowUpSuggestions } from "./chat/suggestions";
import { findRepositories, getTopic } from "./chat/topics";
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

// The portfolio site has its own chat page, which calls this API from the browser.
app.use("/api/chat", cors({ origin: "https://vansh.runs-on.dev", allowMethods: ["POST"] }));

app.post("/api/chat", async (c) => {
	const body = await c.req
		.json<{
			message?: string;
			conversationId?: string;
			conversationState?: unknown;
			recentQuestions?: unknown;
			stream?: boolean;
		}>()
		.catch(() => null);
	const message = body?.message?.trim();

	if (!message) {
		return c.json({ error: "A non-empty message is required." }, 400);
	}

	const startedAt = Date.now();

	// The booking check runs alongside the search; most messages are not about booking.
	const calendarPromise = handleCalendarChatMessage(c.env, message, body?.conversationId).catch((error) => {
		console.error(
			"Chat booking failed:",
			(error instanceof Error ? error.message : String(error)).slice(0, 300),
		);
		return calendarUnavailableResponse();
	});
	const geminiApiKeys = getGeminiApiKeys(c.env);
	const legacyQuestions = Array.isArray(body?.recentQuestions)
		? body.recentQuestions.filter((item): item is string => typeof item === "string")
		: [];
	const previousState = sanitizeConversationState(body?.conversationState, legacyQuestions);
	const earlierQuestions = previousState.askedQuestions.slice(-3);

	// A follow-up such as "how did you test it?" is tied to the conversation's
	// current focus, so search finds the right project.
	const resolvedQuestion = isVagueFollowUp(message, previousState)
		? resolveFollowUp(message, previousState)
		: message;

	const evidencePromise = retrieveHybridEvidence(
		c.env.DB,
		c.env.VECTORIZE,
		geminiApiKeys,
		buildRetrievalQuery(resolvedQuestion),
		{
			finalLimit: 8,
			keywordOnly: namesKnownSubject(resolvedQuestion),
			repositoryHints: findRepositories(resolvedQuestion),
		},
	);
	const calendarResponse = await calendarPromise;

	if (calendarResponse) {
		evidencePromise.catch(() => {});
		return c.json(calendarResponse);
	}

	const evidence = await evidencePromise;
	const retrievalMs = Date.now() - startedAt;

	const { state: advancedState, currentTopics } = advanceConversationState(
		previousState,
		message,
		resolvedQuestion,
		evidence,
	);

	// Suggestions are prepared while the answer streams, so they never delay it.
	const suggestionsPromise = (async () => {
		// The strongest earlier interest that is not the current topic, with a
		// few facts about it, so one suggestion can return to it.
		const bridgeCandidate = topTopics(advancedState, 6).find((topic) => !currentTopics.includes(topic.id));
		const bridgeTopic = bridgeCandidate ? getTopic(bridgeCandidate.id) ?? null : null;
		const bridgeEvidence = bridgeTopic
			? await searchExactEvidence(c.env.DB, `${bridgeTopic.label} ${bridgeTopic.aliases[0] ?? ""}`, {
					limit: 3,
				}).catch(() => [])
			: [];

		return generateFollowUpSuggestions(c.env.AI, geminiApiKeys, {
			question: resolvedQuestion,
			state: advancedState,
			currentTopics,
			evidence,
			bridgeTopic,
			bridgeEvidence,
		});
	})();

	let firstTextMs: number | null = null;
	const answerWith = (onText: (text: string) => void) =>
		streamGroundedAnswer(c.env.AI, getGroqApiKeys(c.env), geminiApiKeys, resolvedQuestion, evidence, earlierQuestions, (text) => {
			firstTextMs ??= Date.now() - startedAt;
			onText(text);
		});

	const finish = async (answer: GroundedAnswer) => {
		const answerMs = Date.now() - startedAt;
		const suggestionResult = await suggestionsPromise;
		console.log(
			JSON.stringify({
				chatTiming: { retrievalMs, firstTextMs, answerMs, suggestionsMs: Date.now() - startedAt },
				model: answer.model,
			}),
		);

		return {
			suggestions: suggestionResult.suggestions,
			conversationState: withIntent(
				recordAnswerTopics(advancedState, answer.answer, currentTopics),
				suggestionResult.intent,
			),
		};
	};

	if (body?.stream !== true) {
		const answer = await answerWith(() => {});
		const extras = await finish(answer);

		return c.json({ ...answer, ...extras, evidence });
	}

	// Server-sent events: "text" pieces as they are written, then "answer" with
	// the cleaned text and sources, then "done" with suggestions and state.
	const encoder = new TextEncoder();
	const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
	const writer = writable.getWriter();
	const send = (event: string, data: unknown) =>
		writer.write(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)).catch(() => {});

	c.executionCtx.waitUntil(
		(async () => {
			try {
				const answer = await answerWith((text) => void send("text", { text }));
				await send("answer", answer);
				await send("done", await finish(answer));
			} catch (error) {
				console.error("Chat stream failed:", error instanceof Error ? error.message : String(error));
				await send("error", { message: "The answer could not be completed. Please try again." });
			} finally {
				await writer.close().catch(() => {});
			}
		})(),
	);

	return new Response(readable, {
		headers: {
			"Content-Type": "text/event-stream; charset=utf-8",
			"Cache-Control": "no-cache",
		},
	});
});

export default app;
