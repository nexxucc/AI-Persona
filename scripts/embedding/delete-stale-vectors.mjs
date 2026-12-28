// Deletes vectors whose chunk is no longer in the exported corpus. Leftovers
// take up semantic search results that then match no chunk in the database.
// Run it last: after the import, export, embed and upsert steps.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { VECTORIZE_INDEX_NAME } from "./config.mjs";

const execFileAsync = promisify(execFile);
const chunksPath = "local-data/generated/development-chunks.json";
const DELETE_BATCH_SIZE = 500;

const chunks = JSON.parse(await readFile(chunksPath, "utf8"));

if (!Array.isArray(chunks) || chunks.length === 0) {
	throw new Error("No chunks found. Run npm run vector:chunks:export first.");
}

const currentIds = new Set(chunks.map((chunk) => chunk.vector_id));
const indexedIds = await listVectorIds();
const staleIds = indexedIds.filter((id) => !currentIds.has(id));

console.log(`Vectors in the index: ${indexedIds.length}`);
console.log(`Current chunks: ${currentIds.size}`);
console.log(`Stale vectors: ${staleIds.length}`);

for (let index = 0; index < staleIds.length; index += DELETE_BATCH_SIZE) {
	const batch = staleIds.slice(index, index + DELETE_BATCH_SIZE);
	await wrangler(["delete-vectors", VECTORIZE_INDEX_NAME, "--ids", ...batch]);
	console.log(`Deleted ${index + batch.length} of ${staleIds.length}.`);
}

async function listVectorIds() {
	const ids = [];
	let cursor;

	do {
		const stdout = await wrangler([
			"list-vectors",
			VECTORIZE_INDEX_NAME,
			"--count",
			"1000",
			"--json",
			...(cursor ? ["--cursor", cursor] : []),
		]);
		const page = JSON.parse(stdout.slice(stdout.indexOf("{")));

		ids.push(...page.vectors.map((vector) => vector.id));
		cursor = page.isTruncated ? page.nextCursor : undefined;
	} while (cursor);

	return ids;
}

async function wrangler(args) {
	const { stdout } = await execFileAsync("npx", ["wrangler", "vectorize", ...args], {
		maxBuffer: 1024 * 1024 * 64,
	});

	return stdout;
}
