import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

// The worker sources import each other without extensions, as the bundler allows.
registerHooks({
	resolve(specifier, context, nextResolve) {
		return specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)
			? nextResolve(`${specifier}.ts`, context)
			: nextResolve(specifier, context);
	},
});

const { buildRetrievalQuery, namesKnownSubject } = await import("../chat/conversationState.ts");
const { findRepositories } = await import("../chat/topics.ts");
const { searchExactEvidence } = await import("./exactSearch.ts");
const { mergeEvidenceResults, retrieveHybridEvidence } = await import("./hybridRetrieval.ts");

const schema = readFileSync(new URL("../../../migrations/0001_create_source_corpus.sql", import.meta.url), "utf8");

const resumeSections = {
	noquant: "Experience: NoQuant Labs, AI Engineer. Built a backtesting suite that turns trading strategies into rules.",
	fluno: "Experience: Fluno, Founding Engineer. Built a LangGraph booking agent for a hotel chain and tested it on multi-turn scenarios.",
	integra: "Experience: Integra Global Solutions, ML Development Intern. Built a React Native app with OCR extraction.",
	tacit: "Projects: Tacit. A backend where an LLM drafts rules, with tests in CI. Built with FastAPI.",
	bargesense: "Projects: BargeSense. A CNN tested on phone clips from unseen speakers.",
	skills: "Technical Skills: Python, LangGraph, LLM evaluation, PyTest, React.",
};

function createDatabase() {
	const database = new DatabaseSync(":memory:");
	database.exec(schema);
	const addDocument = database.prepare(
		"INSERT INTO source_documents (id, source_type, source_key, public_url, title, content, content_hash, indexed_at) VALUES (?, ?, ?, 'https://example.com', ?, '', '', '')",
	);
	const addChunk = database.prepare(
		"INSERT INTO source_chunks (id, document_id, chunk_index, content, title, source_type, repository_name, file_path, public_url, content_hash, vector_id, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'https://example.com', '', ?, ?)",
	);

	addDocument.run("resume", "resume", "resume", "Resume");
	Object.entries(resumeSections).forEach(([id, content], index) => {
		addChunk.run(id, "resume", index, content, "Resume", "resume", null, null, id, JSON.stringify({ resume_kind: "primary" }));
	});

	const repositories = {
		"ai-shopify-creator": "Generates complete Shopify stores. An n8n workflow runs five agents.",
		Tacit: "Reviewed knowledge for coding agents, drafted by an LLM.",
		Pramaan: "Dispute workflow with LLM agents and citation checks.",
	};

	for (const [name, content] of Object.entries(repositories)) {
		addDocument.run(name, "github_readme", name, name);
		addChunk.run(
			`${name}-readme`, name, 0, content, name, "github_readme", name, "README.md", `${name}-readme`,
			JSON.stringify({ curation: { status: "canonical", priority: "high" } }),
		);
	}

	// The subset of the D1 interface that retrieval uses.
	return {
		prepare(sql) {
			const statement = database.prepare(sql);
			const all = (...values) => Promise.resolve({ results: statement.all(...values) });
			return { all, bind: (...values) => ({ all: () => all(...values) }) };
		},
	};
}

function ask(question) {
	assert.equal(namesKnownSubject(question), true);

	return retrieveHybridEvidence(createDatabase(), null, [], buildRetrievalQuery(question), {
		finalLimit: 8,
		keywordOnly: true,
		repositoryHints: findRepositories(question),
	});
}

test("exact search scores the best match highest", async () => {
	const results = await searchExactEvidence(createDatabase(), "Fluno LangGraph");

	assert.equal(results[0].chunkId, "fluno");
	assert.ok(results.length > 1);
	assert.ok(results.every((result) => result.score > 0));
	assert.deepEqual(
		results.map((result) => result.score),
		results.map((result) => result.score).sort((left, right) => right - left),
	);
});

test("a stronger keyword match adds a larger bonus to a semantic match", () => {
	const result = (chunkId, score, retrievalMode) => ({ chunkId, score, retrievalMode, metadata: {} });
	const merged = mergeEvidenceResults(
		[result("weak", 1, "exact"), result("strong", 20, "exact")],
		[result("weak", 0.7, "semantic"), result("strong", 0.7, "semantic")],
	);

	assert.deepEqual(merged.map((item) => item.chunkId), ["strong", "weak"]);
});

for (const [question, expected] of [
	["What did Vansh work on at Fluno?", "fluno"],
	["What did you do at Fluno?", "fluno"],
	["What did you do at NoQuant Labs?", "noquant"],
	["What did you do at Integra?", "integra"],
]) {
	test(`"${question}" leads with that employer's section`, async () => {
		assert.equal((await ask(question))[0]?.chunkId, expected);
	});
}

test("a question that points at a repository without naming it finds that repository", async () => {
	const evidence = await ask("What did Vansh build with n8n and LLM agents?");

	assert.equal(evidence[0]?.repositoryName, "ai-shopify-creator");
	assert.ok(evidence.every((item) => !item.repositoryName || item.repositoryName === "ai-shopify-creator"));
});
