// The review page. It runs on this computer only, and Publish sends just the ticked items.
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { normaliseMarkdown, sha256 } from "../ingest/lib/content.mjs";
import { gather, leftOutPath, notesDirectory, pendingPath, readJson, resumeTextPath } from "./gather.mjs";
import { RESUME_KEY, NOTE_PREFIX, diffLines, isFromLaptop } from "./lib.mjs";
import { publish } from "./publish.mjs";

const port = Number(process.env.PORT) || 4655;
const token = randomBytes(18).toString("base64url");
const page = await readFile(new URL("./review.html", import.meta.url), "utf8");
let pending = await readJson(pendingPath, null);
let state = { busy: false, message: "", error: "" };
let lastUse = Date.now();

if (!pending) pending = await gather();

function view() {
	const next = new Map(pending.documents.map((document) => [document.source_key, document]));
	const live = new Map(pending.live.map((document) => [document.source_key, document]));
	const { before, after } = pending.resumePdf;

	return {
		gatheredAt: pending.gatheredAt,
		collectedOn: pending.collectedOn,
		repositoryCount: pending.repositoryCount,
		resumePdf: before !== null && before !== after ? diffLines(before, after, 1) : null,
		onSite: pending.onSite,
		notesDirectory,
		items: pending.items.map((item) => ({
			...item,
			text: item.private && item.documents.length === 1 ? (next.get(item.id)?.content ?? null) : null,
			documents: item.documents.map((document) => ({
				...document,
				rows: diffLines(live.get(document.key)?.content ?? "", next.get(document.key)?.content ?? "").slice(0, 400),
			})),
		})),
	};
}

async function start(choice) {
	const chosen = pending.items.filter((item) => choice.include.includes(item.id));
	const removals = choice.remove.filter((key) => isFromLaptop(key) && key !== RESUME_KEY && pending.onSite.some((row) => row.key === key));
	const keys = [...new Set([...chosen.flatMap((item) => item.documents.map((document) => document.key)), ...removals])];
	const documents = pending.documents
		.filter((document) => keys.includes(document.source_key) && !removals.includes(document.source_key))
		.map((document) => {
			const edited = isFromLaptop(document.source_key) ? choice.edits[document.source_key] : undefined;
			if (typeof edited !== "string") return document;
			const content = normaliseMarkdown(edited);
			return { ...document, content, content_hash: sha256(content) };
		});

	const leftOut = await readJson(leftOutPath, {});
	for (const item of pending.items) {
		if (choice.always.includes(item.id)) leftOut[item.id] = "always";
		else if (choice.skip.includes(item.id)) leftOut[item.id] = item.fingerprint;
	}
	for (const key of removals) leftOut[key] = "always";
	await writeFile(leftOutPath, `${JSON.stringify(leftOut, null, 2)}\n`);

	if (keys.length > 0) {
		await publish(keys, documents, (message) => {
			state.message = message;
		});
		// Keep the edited wording here too, so tomorrow's comparison starts from it.
		for (const document of documents) {
			if (document.source_key === RESUME_KEY) await writeFile("sources/resume/vansh-jain-resume.md", document.content);
			if (document.source_key.startsWith(NOTE_PREFIX)) {
				await writeFile(`${notesDirectory}/${document.source_key.slice(NOTE_PREFIX.length)}.md`, document.content);
			}
		}
	}
	await writeFile(resumeTextPath, pending.resumePdf.after, { mode: 0o600 });
	state.message = "Refreshing the list";
	pending = await gather();
	return keys.length > 0 ? "Published, and the live answers still pass their check." : "Saved. Nothing was sent.";
}

const server = createServer(async (request, response) => {
	const url = new URL(request.url, `http://127.0.0.1:${port}`);
	const send = (status, body, type = "application/json") => {
		response.writeHead(status, {
			"Content-Type": `${type}; charset=utf-8`,
			"Cache-Control": "no-store",
			"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
			"Referrer-Policy": "no-referrer",
		});
		response.end(type === "application/json" ? JSON.stringify(body) : body);
	};

	if (request.headers.host !== `127.0.0.1:${port}`) return send(403, { error: "Not allowed" });
	lastUse = Date.now();
	if (request.method === "GET" && url.pathname === "/") return send(200, page, "text/html");
	if (request.headers["x-review-token"] !== token) return send(403, { error: "Open this page again with persona-review." });

	try {
		if (request.method === "GET" && url.pathname === "/data") return send(200, { ...view(), state });
		if (request.method === "GET" && url.pathname === "/state") return send(200, state);
		if (request.method === "POST" && ["/publish", "/refresh"].includes(url.pathname)) {
			if (state.busy) return send(409, { error: "Already working" });
			let body = "";
			for await (const part of request) {
				body += part;
				if (body.length > 5_000_000) return send(413, { error: "Too large" });
			}
			const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);
			const input = body ? JSON.parse(body) : {};
			const choice = { include: list(input.include), skip: list(input.skip), always: list(input.always), remove: list(input.remove), edits: input.edits ?? {} };
			state = { busy: true, message: "Starting", error: "" };
			const work = url.pathname === "/publish" ? start(choice) : gather().then((result) => { pending = result; return "Up to date."; });
			work.then(
				(message) => { state = { busy: false, message, error: "" }; },
				(error) => { state = { busy: false, message: "", error: String(error.message).split("\n")[0] }; },
			);
			return send(202, state);
		}
		return send(404, { error: "Not found" });
	} catch (error) {
		return send(500, { error: String(error.message).split("\n")[0] });
	}
});

server.on("error", (error) => {
	console.error(error.code === "EADDRINUSE" ? "The review page is already open in another window." : error.message);
	process.exit(1);
});
server.listen(port, "127.0.0.1", () => {
	const address = `http://127.0.0.1:${port}/#${token}`;
	console.log(`Review page: ${address}\nPress Ctrl+C to close it.`);
	if (!process.argv.includes("--no-open") && existsSync("/usr/bin/xdg-open")) execFile("xdg-open", [address], () => {});
});
setInterval(() => {
	if (!state.busy && Date.now() - lastUse > 45 * 60 * 1000) process.exit(0);
}, 60000).unref();
