import {
	createChunkInsert,
	createDocumentInsert,
	createIsoTimestamp,
	createRunId,
	sqlNumber,
	sqlString,
} from "../ingest/lib/sql.mjs";

export const RESUME_KEY = "resume:vansh-jain";
export const NOTE_PREFIX = "resume:note:";
export const CONTRIBUTIONS_KEY = "github:contributions:merged-pull-requests";

export function isFromLaptop(sourceKey) {
	return sourceKey.startsWith("resume:");
}

/** One reviewable item per private file, and one per public repository. */
export function groupOf(document) {
	if (isFromLaptop(document.source_key)) return document.source_key;
	return document.repository_name
		? `repository:${document.repository_name}`
		: document.source_key;
}

/**
 * Compares what the live site holds with what was just gathered.
 * leftOut maps an item to "always", or to the fingerprint of the version that was turned down.
 */
export function buildItems(live, next, leftOut = {}) {
	const liveByKey = new Map(live.map((document) => [document.source_key, document]));
	const nextByKey = new Map(next.map((document) => [document.source_key, document]));
	const groups = new Map();

	for (const key of new Set([...liveByKey.keys(), ...nextByKey.keys()])) {
		const before = liveByKey.get(key);
		const after = nextByKey.get(key);
		if (before?.content_hash === after?.content_hash) continue;

		const id = groupOf(after ?? before);
		if (!groups.has(id)) groups.set(id, []);
		groups.get(id).push({
			key,
			title: (after ?? before).title,
			kind: !before ? "added" : !after ? "removed" : "changed",
			hash: after?.content_hash ?? "removed",
		});
	}

	return [...groups]
		.map(([id, documents]) => {
			const fingerprint = documents
				.map((document) => `${document.key}=${document.hash}`)
				.sort()
				.join("|");

			return {
				id,
				private: isFromLaptop(id),
				removesAll: documents.every((document) => document.kind === "removed"),
				documents,
				fingerprint,
			};
		})
		.filter((item) => leftOut[item.id] !== "always" && leftOut[item.id] !== item.fingerprint)
		.sort((a, b) => Number(b.private) - Number(a.private) || a.id.localeCompare(b.id));
}

/** Line differences, as [" " | "+" | "-", text], with long unchanged stretches cut. */
export function diffLines(before, after, context = 2) {
	const a = before ? before.split("\n") : [];
	const b = after ? after.split("\n") : [];
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA -= 1;
		endB -= 1;
	}

	const midA = a.slice(start, endA);
	const midB = b.slice(start, endB);
	const rows = a.slice(0, start).map((text) => [" ", text]);

	if (midA.length * midB.length > 4_000_000) {
		rows.push(...midA.map((text) => ["-", text]), ...midB.map((text) => ["+", text]));
	} else {
		const width = midB.length + 1;
		const table = new Uint32Array((midA.length + 1) * width);
		for (let i = midA.length - 1; i >= 0; i -= 1) {
			for (let j = midB.length - 1; j >= 0; j -= 1) {
				table[i * width + j] =
					midA[i] === midB[j]
						? table[(i + 1) * width + j + 1] + 1
						: Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
			}
		}
		let i = 0;
		let j = 0;
		while (i < midA.length || j < midB.length) {
			if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
				rows.push([" ", midA[i]]);
				i += 1;
				j += 1;
			} else if (j === midB.length || (i < midA.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) {
				rows.push(["-", midA[i]]);
				i += 1;
			} else {
				rows.push(["+", midB[j]]);
				j += 1;
			}
		}
	}
	rows.push(...a.slice(endA).map((text) => [" ", text]));

	const keep = rows.map(() => false);
	rows.forEach(([sign], index) => {
		if (sign === " ") return;
		for (let near = index - context; near <= index + context; near += 1) {
			if (near >= 0 && near < rows.length) keep[near] = true;
		}
	});

	const shown = [];
	rows.forEach((row, index) => {
		if (keep[index]) shown.push(row);
		else if (shown.length === 0 || shown.at(-1)[0] !== "…") shown.push(["…", ""]);
	});
	return shown;
}

/** Drops documents and lines that match a private pattern. */
export function redactDocuments(documents, patterns) {
	const matches = (text) => patterns.some((pattern) => pattern.test(text));

	return documents
		.filter((document) => !matches(document.file_path ?? ""))
		.map((document) =>
			["github_commit", "github_repository"].includes(document.source_type)
				? {
						...document,
						content: document.content.split("\n").filter((line) => !matches(line)).join("\n"),
					}
				: document,
		);
}

function deleteDocuments(keys) {
	return keys.map((key) => `DELETE FROM source_documents WHERE source_key = ${sqlString(key)};`);
}

/** Replaces exactly the given keys and touches nothing else. */
export function createReplaceSql(keys, documents, chunks, timestamp = createIsoTimestamp()) {
	const runId = createRunId(timestamp);

	return [
		"PRAGMA foreign_keys=ON;",
		"INSERT INTO ingestion_runs (id, trigger_type, status, started_at, completed_at, documents_processed, chunks_indexed)",
		`VALUES (${sqlString(runId)}, 'scheduled', 'completed', ${sqlString(timestamp)}, ${sqlString(timestamp)}, ${sqlNumber(documents.length)}, ${sqlNumber(chunks.length)});`,
		...deleteDocuments(keys),
		...documents.map((document) => createDocumentInsert(document, runId, timestamp)),
		...chunks.map(createChunkInsert),
		"",
	].join("\n");
}

/** The site must answer about as well as it did just before the change. */
export function isWorse(before, after) {
	const oneQuestion = 1 / before.totalQuestions + 0.001;
	return (
		after.groundednessRate < before.groundednessRate - oneQuestion ||
		after.hallucinationRate > before.hallucinationRate + 0.001
	);
}
