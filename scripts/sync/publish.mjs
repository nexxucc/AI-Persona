// Sends only the approved items, checks the live answers, and undoes everything if they got worse.
import { GoogleGenAI } from "@google/genai";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, VECTORIZE_INDEX_NAME } from "../embedding/config.mjs";
import { buildEmbeddingText } from "../embedding/text.mjs";
import { createChunksForDocument } from "../ingest/lib/github.mjs";
import { liveRows, queryLive, syncDirectory } from "./gather.mjs";
import { createReplaceSql, isWorse } from "./lib.mjs";

const run = promisify(execFile);
const wrangler = "node_modules/.bin/wrangler";
const maxBuffer = 1024 * 1024 * 128;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function geminiClients() {
	const text = await readFile(".dev.vars", "utf8");
	const value = (name) => text.match(new RegExp(`^${name}\\s*=\\s*"?([^"\\n]*)"?`, "m"))?.[1] ?? "";
	const keys = [...value("GEMINI_API_KEYS").split(","), value("GEMINI_API_KEY")].map((key) => key.trim()).filter(Boolean);
	return [...new Set(keys)].map((apiKey) => new GoogleGenAI({ apiKey }));
}

async function embed(chunks, report) {
	const clients = await geminiClients();
	const queue = [...chunks];
	const vectors = [];

	await Promise.all(
		clients.map(async (client) => {
			let failures = 0;
			while (queue.length > 0) {
				const chunk = queue.shift();
				try {
					const response = await client.models.embedContent({
						model: EMBEDDING_MODEL,
						contents: [{ parts: [{ text: buildEmbeddingText(chunk) }] }],
						config: { outputDimensionality: EMBEDDING_DIMENSIONS },
					});
					const values = response.embeddings?.[0]?.values ?? [];
					if (values.length !== EMBEDDING_DIMENSIONS) throw new Error("Gemini returned an incomplete vector.");
					const { id, source_type, repository_name, file_path, title, public_url } = chunk;
					vectors.push({ id: chunk.vector_id, values, metadata: { chunk_id: id, source_type, repository_name, file_path, title, public_url } });
					failures = 0;
					if (vectors.length % 20 === 0) report(`Preparing search data: ${vectors.length} of ${chunks.length}`);
					await pause(1000);
				} catch (error) {
					queue.push(chunk);
					failures += 1;
					// This key is used up or down; the other keys carry on.
					if (failures === 5) return;
					await pause(/429|RESOURCE_EXHAUSTED/.test(String(error.message)) ? 65000 : 10000);
				}
			}
		}),
	);

	if (vectors.length < chunks.length) {
		throw new Error(`Gemini prepared only ${vectors.length} of ${chunks.length} pieces, probably because today's free quota ran out. Nothing was changed.`);
	}
	return vectors;
}

async function runSql(path) {
	await run(wrangler, ["d1", "execute", "persona-db-prod", "--remote", "--yes", "--file", path], { maxBuffer });
}

async function checkAnswers(name) {
	const path = `${syncDirectory}/answers-${name}.json`;
	await run("node", ["scripts/eval/run-chat-eval.mjs"], { env: { ...process.env, EVAL_OUTPUT: path }, maxBuffer, timeout: 300000 });
	return JSON.parse(await readFile(path, "utf8")).summary;
}

export async function publish(keys, documents, report) {
	const stamp = new Date().toISOString().replace(/[-:.]/g, "");
	const chunks = documents.flatMap((document) => createChunksForDocument(document));

	report("Saving a copy of what is live now");
	const liveDocuments = await liveRows("source_documents", "source_key", keys);
	const liveChunks = await liveRows("source_chunks", "document_id", liveDocuments.map((document) => document.id));
	const undoPath = `${syncDirectory}/undo-${stamp}.sql`;
	const applyPath = `${syncDirectory}/publish-${stamp}.sql`;
	await writeFile(undoPath, createReplaceSql(keys, liveDocuments, liveChunks), { mode: 0o600 });
	await writeFile(applyPath, createReplaceSql(keys, documents, chunks), { mode: 0o600 });

	report("Checking the live answers before the change");
	const before = await checkAnswers("before");

	const known = new Set(liveChunks.map((chunk) => chunk.vector_id));
	const fresh = chunks.filter((chunk) => !known.has(chunk.vector_id));
	if (fresh.length > 0) {
		report(`Preparing search data for ${fresh.length} pieces`);
		const vectorPath = `${syncDirectory}/vectors.ndjson`;
		const vectors = await embed(fresh, report);
		await writeFile(vectorPath, `${vectors.map((vector) => JSON.stringify(vector)).join("\n")}\n`, { mode: 0o600 });
		await run(wrangler, ["vectorize", "upsert", VECTORIZE_INDEX_NAME, "--file", vectorPath], { maxBuffer });
	}

	report("Updating the live site");
	let problem = null;
	try {
		await runSql(applyPath);
		const [{ n }] = await queryLive("SELECT COUNT(*) AS n FROM source_documents WHERE source_type = 'resume'");
		if (n === 0) throw new Error("The resume went missing.");
		report("Checking the live answers after the change");
		await pause(5000);
		const after = await checkAnswers("after");
		if (isWorse(before, after)) {
			problem = `the answers got worse (${Math.round(before.groundednessRate * 100)}% to ${Math.round(after.groundednessRate * 100)}% correct)`;
		}
	} catch (error) {
		problem = String(error.message).split("\n")[0];
	}

	if (problem) {
		report("Undoing the change");
		await runSql(undoPath);
		throw new Error(`Undone, because ${problem}. The site is back to how it was.`);
	}
	return { undoPath, documents: documents.length, removed: keys.length - documents.length };
}

if (process.argv[1]?.endsWith("publish.mjs") && process.argv[2] === "--undo" && process.argv[3]) {
	await runSql(process.argv[3]);
	console.log("Undone.");
}
