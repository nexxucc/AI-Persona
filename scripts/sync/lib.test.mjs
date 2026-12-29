import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createChunksForDocument, createSourceDocument } from "../ingest/lib/github.mjs";
import { buildItems, createReplaceSql, diffLines, isWorse, redactDocuments } from "./lib.mjs";

const doc = (sourceKey, content, name = null) =>
	createSourceDocument({
		sourceType: sourceKey.startsWith("resume:") ? "resume" : "github_readme",
		sourceKey,
		publicUrl: "https://example.com",
		title: sourceKey,
		content,
		repository: name ? { name, full_name: `me/${name}` } : undefined,
	});

test("unchanged documents are not listed, and private items come first", () => {
	const live = [doc("resume:a", "old"), doc("github:me/x:README", "same", "x"), doc("github:me/y:README", "gone", "y")];
	const next = [doc("resume:a", "new"), doc("github:me/x:README", "same", "x")];
	const items = buildItems(live, next);
	assert.deepEqual(items.map((item) => [item.id, item.private, item.removesAll]), [
		["resume:a", true, false],
		["repository:y", false, true],
	]);
});

test("a version that was left out stays hidden until it changes", () => {
	const live = [doc("resume:a", "old")];
	const [item] = buildItems(live, [doc("resume:a", "new")]);
	assert.equal(buildItems(live, [doc("resume:a", "new")], { "resume:a": item.fingerprint }).length, 0);
	assert.equal(buildItems(live, [doc("resume:a", "newer")], { "resume:a": item.fingerprint }).length, 1);
	assert.equal(buildItems(live, [doc("resume:a", "newer")], { "resume:a": "always" }).length, 0);
});

test("the difference shows every changed line", () => {
	const rows = diffLines("a\nb\nc\nd\ne\nf", "a\nb\nc\nX\ne\nf\ng", 1);
	assert.deepEqual(rows.filter(([sign]) => sign === "-"), [["-", "d"]]);
	assert.deepEqual(rows.filter(([sign]) => sign === "+"), [["+", "X"], ["+", "g"]]);
	assert.deepEqual(diffLines("", "one"), [["+", "one"]]);
});

test("private patterns drop files and commit lines", () => {
	const commits = { ...doc("github:me/x:c", "one\nsecret plan\ntwo", "x"), source_type: "github_commit" };
	const file = { ...doc("github:me/x:s", "text", "x"), file_path: "docs/secret.md" };
	const kept = redactDocuments([commits, file], [/secret/i]);
	assert.equal(kept.length, 1);
	assert.equal(kept[0].content.includes("secret"), false);
});

test("publishing changes only the chosen documents, and undo restores them", () => {
	const db = new DatabaseSync(":memory:");
	db.exec(readFileSync("migrations/0001_create_source_corpus.sql", "utf8"));
	const chunksOf = (documents) => documents.flatMap((document) => createChunksForDocument(document));
	const live = [doc("resume:a", "# A\n\nit's old"), doc("github:me/x:README", "# X\n\nkeep", "x")];
	db.exec(createReplaceSql(live.map((d) => d.source_key), live, chunksOf(live), "2026-01-01T00:00:00.000Z"));
	const read = () =>
		JSON.stringify([
			db.prepare("SELECT source_key, content, content_hash FROM source_documents ORDER BY 1").all(),
			db.prepare("SELECT id, vector_id, content FROM source_chunks ORDER BY 1").all(),
		]);
	const before = read();
	const next = [doc("resume:a", "# A\n\nit's new")];
	db.exec(createReplaceSql(["resume:a"], next, chunksOf(next), "2026-01-02T00:00:00.000Z"));
	assert.match(read(), /it's new/);
	assert.match(read(), /keep/);
	assert.equal(db.prepare("SELECT COUNT(*) n FROM source_chunks_fts WHERE source_chunks_fts MATCH 'old'").get().n, 0);
	db.exec(createReplaceSql(["resume:a"], [live[0]], chunksOf([live[0]]), "2026-01-03T00:00:00.000Z"));
	assert.equal(read(), before);
});

test("a worse answer check is caught", () => {
	const good = { totalQuestions: 12, groundednessRate: 0.917, hallucinationRate: 0 };
	assert.equal(isWorse(good, good), false);
	assert.equal(isWorse(good, { ...good, groundednessRate: 0.834 }), false);
	assert.equal(isWorse(good, { ...good, groundednessRate: 0.75 }), true);
	assert.equal(isWorse(good, { ...good, hallucinationRate: 0.083 }), true);
});
