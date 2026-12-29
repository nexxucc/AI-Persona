// Gathers everything the site could learn and compares it with the live site.
// It only reads: nothing private leaves this computer here.
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { normaliseMarkdown, readPatterns, sha256 } from "../ingest/lib/content.mjs";
import { createSourceDocument, githubFetchJson } from "../ingest/lib/github.mjs";
import { sqlString } from "../ingest/lib/sql.mjs";
import { CONTRIBUTIONS_KEY, NOTE_PREFIX, buildItems, redactDocuments } from "./lib.mjs";

const run = promisify(execFile);
const wrangler = "node_modules/.bin/wrangler";
const maxBuffer = 1024 * 1024 * 128;
const githubPath = "local-data/generated/github-corpus-preview.json";
const resumePath = "local-data/generated/resume-corpus-preview.json";

export const syncDirectory = "local-data/sync";
export const notesDirectory = "local-data/notes";
export const pendingPath = `${syncDirectory}/pending.json`;
export const leftOutPath = `${syncDirectory}/left-out.json`;
export const resumeTextPath = `${syncDirectory}/resume-pdf.txt`;
const notifiedPath = `${syncDirectory}/notified.json`;
const resumePdf =
	process.env.RESUME_PDF || join(homedir(), "Downloads/Vansh_Jain_Resume_Standard/Vansh_Jain_Resume.pdf");

export async function readJson(path, fallback) {
	return existsSync(path) ? JSON.parse(await readFile(path, "utf8")) : fallback;
}

export async function queryLive(sql) {
	const { stdout } = await run(
		wrangler,
		["d1", "execute", "persona-db-prod", "--remote", "--json", "--command", sql],
		{ maxBuffer },
	);
	return JSON.parse(stdout.slice(stdout.indexOf("[")))[0].results;
}

export async function liveRows(table, column, keys) {
	const rows = [];
	for (let index = 0; index < keys.length; index += 40) {
		const list = keys.slice(index, index + 40).map(sqlString).join(", ");
		rows.push(...(await queryLive(`SELECT * FROM ${table} WHERE ${column} IN (${list})`)));
	}
	return rows.map(({ metadata_json, ...row }) => ({ ...row, metadata: JSON.parse(metadata_json) }));
}

async function collectPublicData(token) {
	if (process.argv.includes("--reuse") && existsSync(githubPath)) return "the last run";

	try {
		const { stdout } = await run("gh", [
			"run", "list", "--repo", "nexxucc/AI-Persona", "--workflow", "collect-public-data.yml",
			"--status", "success", "--limit", "1", "--json", "databaseId,createdAt",
		]);
		const [latest] = JSON.parse(stdout);
		if (latest && Date.now() - Date.parse(latest.createdAt) < 36 * 3600 * 1000) {
			const target = `${syncDirectory}/download`;
			await rm(target, { recursive: true, force: true });
			await run("gh", ["run", "download", String(latest.databaseId), "--repo", "nexxucc/AI-Persona", "--name", "public-data", "--dir", target]);
			await rename(`${target}/github-corpus-preview.json`, githubPath);
			return "GitHub's daily run";
		}
	} catch (error) {
		console.warn(`GitHub's daily run is not available: ${String(error.message).split("\n")[0]}`);
	}
	await run("node", ["scripts/ingest/prepare-github-corpus.mjs"], {
		env: { ...process.env, GITHUB_SOURCE_TOKEN: token },
		maxBuffer,
	});
	return "this computer";
}

async function contributions(token) {
	const query = encodeURIComponent("is:pr is:merged author:nexxucc -user:nexxucc");
	const found = await githubFetchJson(`https://api.github.com/search/issues?q=${query}&per_page=100&sort=updated`, token);
	if (found.incomplete_results || found.items.length === 0) throw new Error("The list of merged pull requests is incomplete.");
	const pulls = found.items
		.map((item) => ({ ...item, repo: item.repository_url.split("/repos/")[1], merged: item.pull_request.merged_at.slice(0, 10) }))
		.sort((a, b) => b.merged.localeCompare(a.merged) || a.html_url.localeCompare(b.html_url));
	const repos = new Set(pulls.map((pull) => pull.repo));
	const lines = [
		"# Vansh Jain's merged open source pull requests",
		"",
		`Vansh has ${pulls.length} merged pull requests in ${repos.size} open source projects owned by other people. Only merged work is listed.`,
		"",
		...pulls.map((pull) => `- ${pull.repo} #${pull.number}, merged ${pull.merged}: ${pull.title} (${pull.html_url})`),
	];

	return createSourceDocument({
		sourceType: "github_document",
		sourceKey: CONTRIBUTIONS_KEY,
		publicUrl: "https://vansh.runs-on.dev/open-source",
		title: "Vansh Jain merged open source pull requests",
		content: lines.join("\n"),
	});
}

export function noteDocument(name, content) {
	return createSourceDocument({
		sourceType: "resume",
		sourceKey: `${NOTE_PREFIX}${name}`,
		publicUrl: "https://vansh.runs-on.dev/about",
		title: `Vansh Jain ${name.replace(/[-_]/g, " ")}`,
		content,
		metadata: { resume_kind: "note", visibility: "public" },
	});
}

export async function gather() {
	await mkdir(syncDirectory, { recursive: true });
	await mkdir(notesDirectory, { recursive: true });
	const token = (await run("gh", ["auth", "token"])).stdout.trim();

	const [collectedOn, pulls, live] = await Promise.all([
		collectPublicData(token),
		contributions(token),
		queryLive("SELECT source_key, content_hash, title, repository_name FROM source_documents"),
		run("node", ["scripts/ingest/prepare-resume-corpus.mjs"], { maxBuffer }),
	]);

	const github = await readJson(githubPath);
	const failed = github.warnings.filter((warning) => ["tree", "commits"].includes(warning.source));
	if (failed.length > 0 || github.documents.length < 100) {
		throw new Error(`GitHub data is incomplete (${failed.map((item) => item.repository).join(", ") || "too few documents"}).`);
	}

	const redactions = await readPatterns("local-data/corpus-redactions.json");
	const notes = [];
	for (const file of (await readdir(notesDirectory)).filter((name) => name.endsWith(".md"))) {
		notes.push(noteDocument(file.slice(0, -3), await readFile(join(notesDirectory, file), "utf8")));
	}

	const publicDocuments = redactDocuments(github.documents, redactions).map((document) => {
		const content = normaliseMarkdown(document.content);
		return { ...document, content, content_hash: sha256(content) };
	});
	const documents = [...(await readJson(resumePath)).documents, ...notes, pulls, ...publicDocuments];
	const items = buildItems(live, documents, await readJson(leftOutPath, {}));
	const changed = new Set(items.flatMap((item) => item.documents.map((document) => document.key)));

	const { stdout: pdfText } = await run("pdftotext", ["-layout", resumePdf, "-"]);
	const pending = {
		gatheredAt: new Date().toISOString(),
		collectedOn,
		repositoryCount: github.report.repository_count,
		items,
		documents: documents.filter((document) => changed.has(document.source_key)),
		live: await liveRows("source_documents", "source_key", [...changed].filter((key) => live.some((row) => row.source_key === key))),
		onSite: live.filter((row) => row.source_key.startsWith("resume:")).map((row) => ({ key: row.source_key, title: row.title })),
		resumePdf: { before: existsSync(resumeTextPath) ? await readFile(resumeTextPath, "utf8") : null, after: pdfText },
	};
	await writeFile(pendingPath, JSON.stringify(pending), { mode: 0o600 });
	return pending;
}

if (process.argv[1]?.endsWith("gather.mjs")) {
	try {
		const { items, collectedOn, resumePdf: pdf } = await gather();
		const pdfChanged = pdf.before !== null && pdf.before !== pdf.after;
		const mine = items.filter((item) => item.private).length;
		console.log(`${items.length} updates to review, ${mine} from this laptop. Public data came from ${collectedOn}.`);
		// The same waiting updates are announced once, not every day.
		const waiting = sha256(JSON.stringify([items.map((item) => item.fingerprint), pdfChanged && pdf.after]));
		const isNew = waiting !== (await readJson(notifiedPath, null));
		if ((items.length > 0 || pdfChanged) && isNew && process.argv.includes("--notify")) {
			await writeFile(notifiedPath, JSON.stringify(waiting));
			const { stdout } = await run("notify-send", [
				"--app-name=AI Persona", "--expire-time=15000", "--action=review=Review",
				"AI Persona has updates to review",
				`${items.length} updates, ${mine} from this laptop.${pdfChanged ? " Your resume PDF changed." : ""} Nothing is sent until you approve it. Run persona-review any time.`,
			], { timeout: 30000 }).catch(() => ({ stdout: "" }));
			if (stdout.trim() === "review") {
				spawn("systemd-run", ["--user", "--collect", join(homedir(), ".local/bin/persona-review")], { stdio: "ignore", detached: true }).unref();
			}
		}
	} catch (error) {
		if (process.argv.includes("--notify")) {
			await run("notify-send", ["--app-name=AI Persona", "AI Persona's daily check failed", String(error.message).split("\n")[0].slice(0, 200)]).catch(() => {});
		}
		throw error;
	}
}
