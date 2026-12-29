// Topics a conversation about Vansh can move between. Aliases are matched as
// whole words or phrases (lowercase). Each topic carries a question the
// assistant can answer well, used when suggestions are built locally.

export type TopicKind =
	| "project"
	| "employer"
	| "achievement"
	| "credential"
	| "skill"
	| "theme";

export type Topic = {
	id: string;
	label: string;
	kind: TopicKind;
	aliases: string[];
	repository?: string;
	summary: string;
	question: string;
};

export const TOPICS: Topic[] = [
	// Employers
	{
		id: "noquant",
		label: "NoQuant Labs",
		kind: "employer",
		aliases: ["noquant", "noquant labs", "screener", "backtest", "backtests", "backtesting", "trading strategies", "trading rules"],
		summary: "AI Engineer: NLP screener and natural-language backtesting suite on AWS Bedrock, S3 and Kubernetes.",
		question: "What did you build at NoQuant Labs?",
	},
	{
		id: "fluno",
		label: "Fluno",
		kind: "employer",
		aliases: ["fluno", "founding engineer", "slot extraction", "slot values", "hotel", "hotel chain"],
		summary: "Founding Engineer: LangGraph booking agent for a hotel chain; found and fixed 10 failing multi-turn scenarios.",
		question: "What did you build and fix at Fluno?",
	},
	{
		id: "integra",
		label: "Integra Global Solutions",
		kind: "employer",
		aliases: ["integra", "integra global", "ocr", "react native", "check-in", "firebase sync"],
		summary: "ML Development Intern: React Native app with OCR extraction and Firebase offline sync.",
		question: "What did you build during your Integra internship?",
	},
	{
		id: "experience",
		label: "work experience",
		kind: "employer",
		aliases: ["internship", "internships", "intern", "work experience", "experience", "jobs", "job", "worked", "employers", "roles", "walk me through your resume", "walk me through his resume", "walk me through your background", "tell me about yourself", "introduce yourself", "career"],
		summary: "AI Engineer at NoQuant Labs, Founding Engineer at Fluno, ML intern at Integra Global Solutions.",
		question: "What did you work on in your internships and roles?",
	},
	// Projects
	{
		id: "bargesense",
		label: "BargeSense",
		kind: "project",
		repository: "bargesense",
		aliases: ["bargesense", "barge-in", "barge in", "backchannel", "backchannels", "interruption", "interruptions", "silero"],
		summary: "CNN that tells Hindi backchannels from real interruptions for voice agents.",
		question: "How does BargeSense tell a backchannel from an interruption?",
	},
	{
		id: "tacit",
		label: "Tacit",
		kind: "project",
		repository: "Tacit",
		aliases: ["tacit", "voice knowledge", "knowledge versioning", "maintainers", "evon"],
		summary: "Turns maintainers' spoken explanations into reviewed rules that coding agents read over MCP; 837 tests.",
		question: "How does Tacit turn spoken explanations into knowledge?",
	},
	{
		id: "pramaan",
		label: "Pramaan",
		kind: "project",
		repository: "Pramaan",
		aliases: ["pramaan", "upi dispute", "upi disputes", "chargeback", "chargebacks", "razorpay", "buildathon"],
		summary: "Seven-stage LangGraph workflow deciding UPI disputes with calibrated scoring and SHAP.",
		question: "How does Pramaan decide UPI disputes?",
	},
	{
		id: "bonds",
		label: "illiquid bond valuation engine",
		kind: "project",
		repository: "yubi-challenge-illiquid-bonds",
		aliases: ["bond", "bonds", "illiquid", "yubi", "fair value", "kalman", "conformal", "corporate bonds", "lightgbm"],
		summary: "Rust engine pricing illiquid Indian corporate bonds with a calibrated 90% range.",
		question: "How does your illiquid bond valuation engine work?",
	},
	{
		id: "deskpilot",
		label: "DeskPilot",
		kind: "project",
		repository: "DeskPilot",
		aliases: ["deskpilot", "desk pilot", "computer use", "computer-use", "desktop control", "asyncio"],
		summary: "Voice control for the Linux desktop with concurrent listening, model calls and clicks; 1.01 s median delay against 1.46 s for a tuned loop.",
		question: "How does DeskPilot respond faster than a step-by-step loop?",
	},
	{
		id: "ai-persona",
		label: "AI Persona",
		kind: "project",
		repository: "AI-Persona",
		aliases: ["ai persona", "ai-persona", "this assistant", "this chatbot", "interview agent", "vapi", "cloudflare workers"],
		summary: "This voice and chat agent: hybrid retrieval over the resume and GitHub, with calendar booking.",
		question: "How does this AI Persona answer and book interviews?",
	},
	{
		id: "vero",
		label: "Vero",
		kind: "project",
		repository: "Vero",
		aliases: ["vero", "fact layer", "pdf facts", "prospectus", "annual report"],
		summary: "Extracts checkable facts from PDFs and explains whether figures across documents agree.",
		question: "How does Vero check facts across PDFs?",
	},
	{
		id: "krino",
		label: "Krino",
		kind: "project",
		repository: "krino-ai",
		aliases: ["krino", "damage claims", "damage claim"],
		summary: "Reviews damage claims from photos and conversation with a VLM plus deterministic rules.",
		question: "How does Krino decide whether a damage claim is supported?",
	},
	{
		id: "raahi",
		label: "Raahi",
		kind: "project",
		repository: "raahi",
		aliases: ["raahi", "delhi transit", "bus routes", "gtfs"],
		summary: "Delhi bus transit dashboard and API that labels how certain each vehicle position is.",
		question: "What does Raahi show about Delhi bus routes?",
	},
	{
		id: "compliance",
		label: "the Compliance Compiler",
		kind: "project",
		repository: "Compliance-compiler",
		aliases: ["compliance compiler", "prahari", "industrial safety", "factories act"],
		summary: "Compiles industrial-safety regulations into real-time, clause-cited rules over plant sensor data.",
		question: "How does the Compliance Compiler turn regulations into rules?",
	},
	{
		id: "nlp-assistant",
		label: "NLP Research Assistant",
		kind: "project",
		repository: "NLP-Research-Assistant",
		aliases: ["nlp research assistant", "research assistant", "literature review"],
		summary: "Research assistant with FAISS and BM25 search, re-ranking and paper summaries.",
		question: "How does your NLP research assistant find and summarise papers?",
	},
	{
		id: "chandraquant",
		label: "ChandraQuant",
		kind: "project",
		repository: "ChandraQuant-Siddhanta",
		aliases: ["chandraquant", "lunar", "nifty", "banknifty", "sensex", "market regimes"],
		summary: "ML pipeline predicting 5-day bullish regimes for Indian indices, backtested on 797 trades.",
		question: "How did you validate ChandraQuant's market predictions?",
	},
	{
		id: "cell-mapper",
		label: "drone cell-signal mapper",
		kind: "project",
		repository: "CellSignalMapper",
		aliases: ["cell signal", "cellsignalmapper", "drone", "lte coverage", "rtl-sdr", "pixhawk"],
		summary: "Autonomous LTE coverage mapping with RTL-SDR, Pixhawk telemetry and a Raspberry Pi.",
		question: "How does your drone map LTE coverage?",
	},
	{
		id: "shopify",
		label: "AI Shopify Creator",
		kind: "project",
		repository: "ai-shopify-creator",
		aliases: ["shopify", "n8n", "store creation"],
		summary: "n8n workflows and 5 LLM agents that generate complete Shopify stores in minutes.",
		question: "How do the agents in AI Shopify Creator build a store?",
	},
	{
		id: "assessment",
		label: "Assessment Creator",
		kind: "project",
		repository: "Assessment-Creator",
		aliases: ["assessment creator", "question papers", "question paper"],
		summary: "Lets teachers generate structured question papers with AI and export them as PDFs.",
		question: "What does Assessment Creator generate for teachers?",
	},
	{
		id: "wealth",
		label: "Wealth Curator",
		kind: "project",
		repository: "Wealth-Curator",
		aliases: ["wealth curator", "personal finance", "finance dashboard"],
		summary: "Personal finance dashboard with AI insights, portfolio analytics and budgeting.",
		question: "What did you build into the Wealth Curator dashboard?",
	},
	{
		id: "infotainment",
		label: "infotainment simulator",
		kind: "project",
		repository: "infotainment-system",
		aliases: ["infotainment", "qt", "automotive"],
		summary: "C++20/Qt 6 automotive infotainment simulator with a Python test automation framework.",
		question: "How did you test the infotainment simulator?",
	},
	{
		id: "semantic-search",
		label: "semantic search system",
		kind: "project",
		repository: "semantic-search",
		aliases: ["semantic search system", "chromadb", "fuzzy clustering", "fuzzy c-means", "newsgroups"],
		summary: "Semantic search over 20 Newsgroups with ChromaDB embeddings and fuzzy clustering.",
		question: "How does your semantic search system cluster documents?",
	},
	// Achievements and credentials
	{
		id: "paytm",
		label: "Paytm Ideathon",
		kind: "achievement",
		aliases: ["paytm", "ideathon"],
		summary: "Winner: identified UPI app friction points and built working prototypes.",
		question: "What did you win at the Paytm Ideathon?",
	},
	{
		id: "open-source",
		label: "open source",
		kind: "achievement",
		aliases: ["open source", "open-source", "sherpa-onnx", "localdive", "sysknife", "deskdive", "streamcore", "pull request", "pull requests", "contribution", "contributions"],
		summary: "Merged fixes and features into sherpa-onnx, DeskDive, streamcore-server, localdive and sysknife.",
		question: "What have you contributed to open source?",
	},
	{
		id: "certifications",
		label: "certifications",
		kind: "credential",
		aliases: ["certification", "certifications", "certified", "aws certified", "solutions architect", "azure", "oracle", "ibm"],
		summary: "AWS Solutions Architect, Cloud Practitioner and AI Practitioner; Azure, Oracle and IBM certifications.",
		question: "Which cloud certifications do you hold?",
	},
	{
		id: "education",
		label: "education",
		kind: "credential",
		aliases: ["vit", "vellore", "degree", "b.tech", "btech", "graduate", "graduation", "college", "university", "education"],
		summary: "B.Tech in Computer Science (AI and Robotics) at VIT, graduating May 2027.",
		question: "Where are you studying, and when do you graduate?",
	},
	// Skills and themes
	{
		id: "rag",
		label: "retrieval and RAG",
		kind: "skill",
		aliases: ["rag", "retrieval", "embeddings", "vector search", "semantic retrieval", "hybrid retrieval"],
		summary: "Built RAG systems with FAISS, Vectorize and hybrid keyword plus semantic search.",
		question: "How have you built retrieval-augmented generation systems?",
	},
	{
		id: "agents",
		label: "agentic workflows",
		kind: "skill",
		aliases: ["agent", "agents", "agentic", "langgraph", "langchain", "tool calls", "tool calling", "multi-agent"],
		summary: "LangGraph workflows, tool routing and human-in-the-loop escalation.",
		question: "How do you design and debug LangGraph agent workflows?",
	},
	{
		id: "voice",
		label: "voice and speech",
		kind: "skill",
		aliases: ["voice", "speech", "audio", "transcription", "whisperx", "phone calls", "voice agent"],
		summary: "Speech models and voice agents: BargeSense, DeskPilot, Tacit transcription and this voice assistant.",
		question: "What have you built with speech and voice agents?",
	},
	{
		id: "evaluation",
		label: "testing and evaluation",
		kind: "theme",
		aliases: ["evaluation", "evaluate", "testing", "tests", "pytest", "benchmark", "benchmarked", "regression"],
		summary: "Scenario evaluations, regression checks, 837-test suites and benchmarks against baselines.",
		question: "How do you test and evaluate LLM systems?",
	},
	{
		id: "cloud",
		label: "cloud and infrastructure",
		kind: "skill",
		aliases: ["aws", "kubernetes", "docker", "s3", "bedrock", "cloud", "deployment", "deploy", "infrastructure", "ci/cd", "github actions"],
		summary: "AWS (Bedrock, S3), Kubernetes Jobs, Docker, GitHub Actions CI and Cloudflare Workers.",
		question: "How have you deployed and scaled your systems?",
	},
	{
		id: "llm-safety",
		label: "LLM safety and guardrails",
		kind: "theme",
		aliases: ["prompt injection", "guardrails", "hallucination", "hallucinations", "citations", "audit trail", "safety"],
		summary: "Typed schemas against prompt injection, citation validation and human approval for risky cases.",
		question: "How do you keep LLM outputs safe and grounded?",
	},
	{
		id: "ml",
		label: "machine learning modelling",
		kind: "skill",
		aliases: ["machine learning", "scikit-learn", "pytorch", "cnn", "gradient boosting", "shap", "calibration", "calibrated", "roc-auc"],
		summary: "Calibrated scikit-learn models with SHAP, PyTorch CNNs, and gradient-boosted correctors.",
		question: "Which machine learning models have you trained and calibrated?",
	},
	{
		id: "finance",
		label: "finance and fintech",
		kind: "theme",
		aliases: ["finance", "fintech", "trading", "market data", "payments", "upi", "financial"],
		summary: "Trading backtests, bond valuation, UPI disputes and market-regime prediction.",
		question: "What finance and fintech problems have you worked on?",
	},
	{
		id: "frontend",
		label: "frontend and full stack",
		kind: "skill",
		aliases: ["react", "next.js", "nextjs", "frontend", "front-end", "full stack", "full-stack", "ui", "dashboard"],
		summary: "React, Next.js and React Native apps and dashboards.",
		question: "What frontend and full-stack apps have you built?",
	},
	{
		id: "backend",
		label: "backend and APIs",
		kind: "skill",
		aliases: ["backend", "back-end", "fastapi", "api", "apis", "postgresql", "database", "databases", "sql"],
		summary: "FastAPI services, PostgreSQL, D1 and REST APIs.",
		question: "What backend systems and APIs have you built?",
	},
	{
		id: "vision",
		label: "computer vision and multimodal AI",
		kind: "skill",
		aliases: ["vision", "vlm", "multimodal", "image", "images", "photos", "yolo", "computer vision"],
		summary: "Vision-language models for evidence review in Pramaan and Krino.",
		question: "How have you used vision-language models?",
	},
];

const TOPIC_BY_ID = new Map(TOPICS.map((topic) => [topic.id, topic]));
const TOPIC_BY_REPOSITORY = new Map(
	TOPICS.filter((topic) => topic.repository).map((topic) => [topic.repository!.toLowerCase(), topic]),
);

export function getTopic(id: string): Topic | undefined {
	return TOPIC_BY_ID.get(id);
}

export function getTopicForRepository(repository: string | null | undefined): Topic | undefined {
	return repository ? TOPIC_BY_REPOSITORY.get(repository.toLowerCase()) : undefined;
}

/** Repositories of the projects the text names. */
export function findRepositories(text: string): string[] {
	return findTopics(text)
		.map((id) => getTopic(id)?.repository)
		.filter((repository): repository is string => Boolean(repository));
}

/** Topic ids mentioned in the text, matched as whole words or phrases. */
export function findTopics(text: string): string[] {
	const haystack = ` ${text
		.toLowerCase()
		.replace(/[^a-z0-9.+#/-]+/g, " ")
		.replace(/[.-]+(?=\s|$)/g, " ")} `;
	const found: Array<{ id: string; position: number }> = [];

	for (const topic of TOPICS) {
		const positions = topic.aliases
			.flatMap((alias) => [haystack.indexOf(` ${alias} `), haystack.indexOf(` ${alias}s `)])
			.filter((position) => position >= 0);

		if (positions.length > 0) {
			found.push({ id: topic.id, position: Math.min(...positions) });
		}
	}

	// In the order the text mentions them.
	return found.sort((left, right) => left.position - right.position).map((item) => item.id);
}
