import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

const RESUME_URL =
	"https://drive.google.com/file/d/1hohX868KATfnP8y42eBjhwBso-bc1iPF/view";
const GITHUB_URL = "https://github.com/nexxucc";
const SOURCE_URL = "https://github.com/nexxucc/AI-Persona";
const EMAIL = "vanshatarch@gmail.com";
const PHONE_DISPLAY = "+91 9108218530";
const PHONE_LINK = "tel:+919108218530";
const AGENT_CALL_LINK = "tel:+12396869043";
const CONVERSATION_ID_STORAGE_KEY = "ai-persona-conversation-id";
const MESSAGES_STORAGE_KEY = "ai-persona-messages";
const STATE_STORAGE_KEY = "ai-persona-conversation-state";

type Citation = {
	index: number;
	title: string;
	sourceType: string;
	repositoryName: string | null;
	filePath: string | null;
	publicUrl: string;
};

type Evidence = {
	chunkId: string;
	title: string;
	sourceType: string;
	repositoryName: string | null;
	filePath: string | null;
	publicUrl: string;
	retrievalMode: "exact" | "semantic" | "hybrid";
};

// The server owns this object; the browser keeps it for the session and sends
// it back with each message. Only the topic weights are read here.
type ConversationState = {
	topics?: Record<string, { label: string; weight: number; terms?: string[] }>;
	[key: string]: unknown;
};

type ChatResponse = {
	answer: string;
	supported: boolean;
	model: string;
	citations: Citation[];
	suggestions?: string[];
	conversationState?: ConversationState;
	evidence: Evidence[];
};

type ChatMessage = {
	role: "user" | "assistant";
	content: string;
	response?: ChatResponse;
};

// Shown before the first question.
const starterSuggestions = [
	"What did you build at NoQuant Labs?",
	"How does BargeSense tell a backchannel from an interruption?",
	"Which project best shows your AI engineering skills?",
];

// Questions the assistant can answer well. While the visitor types, these and
// every suggestion seen so far are ranked against what they are writing.
const suggestionCatalog = [
	"What did you build at NoQuant Labs?",
	"How did you run 60+ strategy backtests on Kubernetes?",
	"What did you build and fix at Fluno?",
	"What did you build during your Integra internship?",
	"How does BargeSense tell a backchannel from an interruption?",
	"How did you benchmark BargeSense against Silero VAD?",
	"How does Tacit turn spoken explanations into knowledge?",
	"How did you test Tacit with 837 pytest tests?",
	"How does Pramaan decide UPI disputes?",
	"How does Pramaan guard against prompt injection?",
	"How does your illiquid bond valuation engine work?",
	"How does DeskPilot respond faster than a step-by-step loop?",
	"How does Vero check facts across PDFs?",
	"How does this AI Persona answer and book interviews?",
	"Which project best shows your AI engineering skills?",
	"What are your strongest technical skills?",
	"Which cloud certifications do you hold?",
	"What did you win at the Paytm Ideathon?",
	"What have you contributed to open source?",
	"Where are you studying, and when do you graduate?",
	"Can I book an interview with you?",
];

const SUGGESTION_STOPWORDS = new Set([
	"the", "and", "you", "your", "what", "how", "did", "does", "can", "about", "with", "for", "are", "tell", "have", "which", "who", "why", "when", "where", "this", "that", "from", "any",
]);

function App() {
	const [conversationId] = useState(() => getOrCreateConversationId());
	const [messages, setMessages] = useState<ChatMessage[]>(() => loadStoredMessages());
	const [input, setInput] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [suggestions, setSuggestions] = useState(() => getLatestSuggestions(loadStoredMessages()));
	const [conversationState, setConversationState] = useState<ConversationState | null>(() =>
		loadStoredState(),
	);
	const [isContactOpen, setIsContactOpen] = useState(false);
	const [isDarkMode, setIsDarkMode] = useState(() => {
		// Dark by default; light only if the visitor chose it before.
		return window.localStorage.getItem("theme") !== "light";
	});
	const [showInitials, setShowInitials] = useState(false);
	const chatEndRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [messages, isLoading]);

	useEffect(() => {
		window.localStorage.setItem("theme", isDarkMode ? "dark" : "light");
	}, [isDarkMode]);

	useEffect(() => {
		sessionStorage.setItem(MESSAGES_STORAGE_KEY, JSON.stringify(messages));
	}, [messages]);

	useEffect(() => {
		if (conversationState) {
			sessionStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(conversationState));
		}
	}, [conversationState]);

	// Re-rank suggestions live as the visitor types.
	const visibleSuggestions = useMemo(() => {
		const askedQuestions = new Set(
			messages.filter((message) => message.role === "user").map((message) => normaliseQuestion(message.content)),
		);
		const pool = [
			...suggestions,
			...messages.flatMap((message) => message.response?.suggestions ?? []),
			...suggestionCatalog,
		];

		return rankSuggestions(input, pool, suggestions, conversationState).filter(
			(question) => !askedQuestions.has(normaliseQuestion(question)),
		);
	}, [input, messages, suggestions, conversationState]);

	const themeLabel = useMemo(
		() => (isDarkMode ? "Switch to light mode" : "Switch to dark mode"),
		[isDarkMode],
	);

	async function submitQuestion(question: string) {
		const trimmedQuestion = question.trim();

		if (!trimmedQuestion || isLoading) {
			return;
		}

		setInput("");
		setError(null);
		setIsLoading(true);


		setMessages((currentMessages) => [
			...currentMessages,
			{
				role: "user",
				content: trimmedQuestion,
			},
		]);

		try {
			const response = await fetch("/api/chat", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					message: trimmedQuestion,
					conversationId,
					conversationState,
					stream: true,
				}),
			});

			if (!response.ok) {
				const body = await response.text();
				throw new Error(response.status === 429 ? "The chat is temporarily rate limited. Please try again shortly." : `Chat request failed: ${response.status} ${body}`);
			}

			// Calendar replies come back as plain JSON; answers stream as events.
			if (!response.headers.get("Content-Type")?.includes("text/event-stream") || !response.body) {
				const payload = (await response.json()) as ChatResponse;
				applyExtras(payload);
				setMessages((currentMessages) => [
					...currentMessages,
					{ role: "assistant", content: payload.answer, response: payload },
				]);
				return;
			}

			let started = false;
			const showAnswer = (content: string, response?: ChatResponse) =>
				setMessages((currentMessages) => {
					const message: ChatMessage = { role: "assistant", content, response };
					return started
						? [...currentMessages.slice(0, -1), message]
						: ((started = true), [...currentMessages, message]);
				});

			let text = "";

			await readEvents(response.body, (event, data) => {
				if (event === "text") {
					text += (data as { text: string }).text;
					showAnswer(text);
				} else if (event === "answer") {
					const payload = data as ChatResponse;
					text = payload.answer;
					showAnswer(text, payload);
				} else if (event === "done") {
					applyExtras(data as Partial<ChatResponse>);
				} else if (event === "error") {
					throw new Error((data as { message: string }).message);
				}
			});
		} catch (requestError) {
			const message =
				requestError instanceof Error
					? requestError.message
					: "The chat request failed.";

			setError(message);
		} finally {
			setIsLoading(false);
		}
	}

	function applyExtras(payload: Partial<ChatResponse>) {
		if (payload.suggestions && payload.suggestions.length > 0) {
			setSuggestions(payload.suggestions);
		}

		if (payload.conversationState) {
			setConversationState(payload.conversationState);
		}
	}

	function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		void submitQuestion(input);
	}

	return (
		<div className={`app-shell ${isDarkMode ? "theme-dark" : ""}`}>
			<aside className="sidebar">
				<div className="profile-block">
					<div className="avatar" aria-hidden="true">
						{showInitials ? (
							"VJ"
						) : (
							<img
								src="/profile.jpg"
								alt=""
								onError={() => setShowInitials(true)}
							/>
						)}
					</div>
					<h1>Vansh Jain</h1>
				</div>

				<nav className="nav-list" aria-label="Page navigation">
					<a className="nav-link active" href="#conversation">
						Conversation
					</a>
					<a
						className="nav-link"
						href={GITHUB_URL}
						target="_blank"
						rel="noreferrer"
					>
						GitHub
					</a>
					<a
						className="nav-link"
						href={SOURCE_URL}
						target="_blank"
						rel="noreferrer"
					>
						Source code
					</a>
					<button
						className="nav-link nav-button"
						type="button"
						onClick={() => setIsContactOpen(true)}
					>
						Contact me
					</button>
				</nav>

				<div className="sidebar-footer">
					<a className="primary-link" href={RESUME_URL} target="_blank" rel="noreferrer">
						View Resume
					</a>
				</div>
			</aside>

			<main className="main-canvas" id="conversation">
				<header className="mobile-header">
					<div className="avatar small" aria-hidden="true">
						{showInitials ? (
							"VJ"
						) : (
							<img
								src="/profile.jpg"
								alt=""
								onError={() => setShowInitials(true)}
							/>
						)}
					</div>
					<strong>Vansh Jain</strong>
				</header>

				<button
					className="theme-toggle"
					type="button"
					aria-label={themeLabel}
					onClick={() => setIsDarkMode((currentValue) => !currentValue)}
				>
					{isDarkMode ? <SunIcon /> : <MoonIcon />}
				</button>

				<section className="conversation">
					<div className="intro-panel">
						<h2>Ask away</h2>
					</div>

					<div className="chat-list" aria-label="Chat messages">
						{messages.length === 0 ? (
							<div className="empty-chat">
								<p>Start with anything you would ask in an interview.</p>
							</div>
						) : (
							messages.map((message, index) => (
								<article
									className={`chat-message ${message.role}`}
									key={`${message.role}-${index}`}
								>
									<div className="message-meta">
										{message.role === "user" ? "You" : "Vansh"}
									</div>

									<div className="message-content">
										<p>{message.content}</p>
									</div>
								</article>
							))
						)}

						{isLoading && messages[messages.length - 1]?.role !== "assistant" ? (
							<article className="chat-message assistant">
								<div className="message-meta">Vansh</div>
								<div className="message-content muted">
									<TypingIndicator />
								</div>
							</article>
						) : null}

						{error ? (
							<div className="error-card">
								<strong>Something went wrong</strong>
								<p>{error}</p>
							</div>
						) : null}

						<div ref={chatEndRef} />
					</div>
				</section>

				<form className="composer" onSubmit={handleSubmit}>
					<div className="suggestion-row">
						{visibleSuggestions.map((question) => (
							<button
								type="button"
								key={question}
								onClick={() => void submitQuestion(question)}
								disabled={isLoading}
							>
								{question}
							</button>
						))}
					</div>

					<div className="input-box">
						<input
							value={input}
							onChange={(event) => setInput(event.target.value)}
							placeholder="Ask about projects, skills, or experience..."
							aria-label="Ask a question"
						/>
						<button type="submit" disabled={isLoading || !input.trim()}>
							Send
						</button>
					</div>
				</form>
			</main>

			{isContactOpen ? (
				<div
					className="modal-backdrop"
					role="presentation"
					onClick={() => setIsContactOpen(false)}
				>
					<section
						className="contact-modal"
						role="dialog"
						aria-modal="true"
						aria-labelledby="contact-title"
						onClick={(event) => event.stopPropagation()}
					>
						<button
							className="modal-close"
							type="button"
							aria-label="Close contact options"
							onClick={() => setIsContactOpen(false)}
						>
							Close
						</button>

						<p className="overline">Contact</p>
						<h2 id="contact-title">Reach me</h2>

						<div className="contact-list">
							<a href={`mailto:${EMAIL}`}>{EMAIL}</a>
							<a href={PHONE_LINK}>{PHONE_DISPLAY}</a>
							<a href={AGENT_CALL_LINK}>Call AI agent</a>
						</div>
					</section>
				</div>
			) : null}
		</div>
	);
}

function getOrCreateConversationId(): string {
	const existingId = sessionStorage.getItem(CONVERSATION_ID_STORAGE_KEY);

	if (existingId) {
		return existingId;
	}

	const nextId =
		globalThis.crypto?.randomUUID?.() ??
		`conversation-${Date.now()}-${Math.random().toString(16).slice(2)}`;

	sessionStorage.setItem(CONVERSATION_ID_STORAGE_KEY, nextId);

	return nextId;
}

function loadStoredMessages(): ChatMessage[] {
	const storedMessages = sessionStorage.getItem(MESSAGES_STORAGE_KEY);

	if (!storedMessages) {
		return [];
	}

	try {
		const parsedMessages = JSON.parse(storedMessages);

		if (!Array.isArray(parsedMessages)) {
			return [];
		}

		return parsedMessages.filter(isChatMessage);
	} catch {
		return [];
	}
}

function isChatMessage(value: unknown): value is ChatMessage {
	if (!value || typeof value !== "object") {
		return false;
	}

	const candidate = value as Partial<ChatMessage>;

	return (
		(candidate.role === "user" || candidate.role === "assistant") &&
		typeof candidate.content === "string"
	);
}

function getLatestSuggestions(messages: ChatMessage[]): string[] {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const stored = messages[index].response?.suggestions;

		if (stored && stored.length > 0) {
			return stored;
		}
	}

	return starterSuggestions;
}

/** Read a server-sent event stream, calling `onEvent` for each complete event. */
async function readEvents(
	body: ReadableStream<Uint8Array>,
	onEvent: (event: string, data: unknown) => void,
): Promise<void> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";

	for (;;) {
		const { value, done } = await reader.read();

		if (done) {
			return;
		}

		buffer += decoder.decode(value, { stream: true });
		const blocks = buffer.split("\n\n");
		buffer = blocks.pop() ?? "";

		for (const block of blocks) {
			const event = /^event: (.+)$/m.exec(block)?.[1];
			const data = /^data: (.+)$/m.exec(block)?.[1];

			if (event && data) {
				onEvent(event, JSON.parse(data));
			}
		}
	}
}

function getTopicAffinity(question: string, state: ConversationState | null): number {
	const text = ` ${normaliseQuestion(question)} `;
	let affinity = 0;

	for (const topic of Object.values(state?.topics ?? {})) {
		const terms = [topic.label, ...(topic.terms ?? [])].map(normaliseQuestion).filter(Boolean);

		if (terms.some((term) => text.includes(` ${term} `))) {
			affinity += Math.min(topic.weight, 1.5);
		}
	}

	return affinity;
}

function loadStoredState(): ConversationState | null {
	try {
		const stored = sessionStorage.getItem(STATE_STORAGE_KEY);
		const parsed: unknown = stored ? JSON.parse(stored) : null;
		return parsed && typeof parsed === "object" ? (parsed as ConversationState) : null;
	} catch {
		return null;
	}
}

function normaliseQuestion(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function rankSuggestions(
	input: string,
	pool: string[],
	fallback: string[],
	state: ConversationState | null,
): string[] {
	const terms = normaliseQuestion(input)
		.split(" ")
		.filter((term) => term.length >= 2 && !SUGGESTION_STOPWORDS.has(term));

	if (terms.length === 0) {
		return fallback.slice(0, 3);
	}

	const unique = [...new Map(pool.map((question) => [normaliseQuestion(question), question])).values()];
	const scored = unique
		.map((question) => {
			const words = normaliseQuestion(question).split(" ");
			const matches = terms.reduce(
				(total, term) => total + (words.some((word) => word.startsWith(term)) ? 1 : 0),
				0,
			);
			// Typed words decide; among equal matches, prefer what the conversation is about.
			const score = matches > 0 ? matches * 2 + getTopicAffinity(question, state) : 0;
			return { question, score };
		})
		.filter((item) => item.score > 0)
		.sort((left, right) => right.score - left.score);

	return scored.length > 0 ? scored.slice(0, 3).map((item) => item.question) : fallback.slice(0, 3);
}

function TypingIndicator() {
	return (
		<div className="typing-dots" aria-label="Vansh is typing">
			<span />
			<span />
			<span />
		</div>
	);
}

function SunIcon() {
	return (
		<svg aria-hidden="true" viewBox="0 0 24 24">
			<path d="M12 4V2M12 22v-2M4 12H2M22 12h-2M5.64 5.64 4.22 4.22M19.78 19.78l-1.42-1.42M18.36 5.64l1.42-1.42M4.22 19.78l1.42-1.42M12 16.5A4.5 4.5 0 1 0 12 7.5a4.5 4.5 0 0 0 0 9Z" />
		</svg>
	);
}

function MoonIcon() {
	return (
		<svg aria-hidden="true" viewBox="0 0 24 24">
			<path d="M20.25 14.5A8.5 8.5 0 0 1 9.5 3.75 8.5 8.5 0 1 0 20.25 14.5Z" />
		</svg>
	);
}

export default App;
