// Imports supplementary resume sources (LaTeX or PDF) as private Markdown.
//
// Input: local-data/resume-sources.json (kept out of Git because it holds local
// paths), an array of { path, target_role, date } objects, newest first.
//
// Each source keeps only what the primary resume and earlier sources do not
// already say: contact details, education and dates are dropped (the primary
// resume is the source of truth for those), and any bullet that closely matches
// one already kept is skipped.
//
// local-data/resume-claim-exclusions.json (optional) lists regular expressions
// for claims that must not be imported; a matching bullet, or any bullet under
// a matching heading, is dropped.
//
// Output goes to private/resume-variants/ (gitignored): one Markdown file per
// source plus index.json, which prepare-resume-corpus.mjs reads. Visitors see
// every resume source under the primary resume's title and link.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { matchesAny, readPatterns } from "./lib/content.mjs";

const configPath = "local-data/resume-sources.json";
const manifestPath = "sources/source-manifest.json";
const exclusionsPath = "local-data/resume-claim-exclusions.json";
const variantsDir = "private/resume-variants";
const indexPath = `${variantsDir}/index.json`;
const similarityThreshold = 0.8;

// The primary resume is complete and current for these sections.
const droppedSections = new Set([
	"education",
	"contact",
	"heading",
	"certifications",
	"skills",
	"technical skills",
]);

// Shorter bullets are usually fragments of wrapped lines, and short text
// outranks fuller primary-resume text in keyword search.
const MIN_BULLET_WORDS = 4;

// Links that appeared in older resume versions and no longer resolve.
const linkReplacements = new Map([
	[
		"https://github.com/Ayoush/mandi-rows/pull/38",
		"https://github.com/agam1000/mandi-rows/commit/c3d0c9f93f6c8138e6239be197833e20322d8708",
	],
]);

const PASS_THROUGH = new Set([
	"textbf",
	"textit",
	"emph",
	"underline",
	"mbox",
	"small",
	"textsc",
	"texttt",
	"text",
]);

const DROP_WITH_ARGS = new Map([
	["vspace", 1],
	["hspace", 1],
	["definecolor", 3],
	["includegraphics", 1],
	["resumeItemListStart", 0],
	["resumeItemListEnd", 0],
	["resumeSubHeadingListStart", 0],
	["resumeSubHeadingListEnd", 0],
]);

const KNOWN_SECTIONS = [
	"Summary",
	"Education",
	"Experience",
	"Projects",
	"Technical Skills",
	"Skills",
	"Achievements",
	"Certifications",
	"Publications",
	"Leadership",
];

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const primary = manifest.resumes?.find((entry) => entry.kind === "primary") ?? {
	...manifest.resume,
	kind: "primary",
};

if (!primary?.path) {
	throw new Error("The source manifest does not define a primary resume.");
}

const sources = JSON.parse(await readFile(configPath, "utf8"));
const excludedClaims = await readPatterns(exclusionsPath);
const keptBullets = [];

for (const bullet of parseMarkdownBullets(await readFile(primary.path, "utf8"))) {
	keptBullets.push(tokenSet(bullet));
}

await rm(variantsDir, { recursive: true, force: true });
await mkdir(variantsDir, { recursive: true });

const variants = [];
const usedSlugs = new Set();
const report = [];

for (const source of sources) {
	if (!existsSync(source.path)) {
		throw new Error(`Resume source not found: ${source.path}`);
	}

	const sections = source.path.endsWith(".tex")
		? parseLatexResume(await readFile(source.path, "utf8"))
		: parsePdfResume(execFileSync("pdftotext", ["-layout", source.path, "-"], { encoding: "utf8" }));

	let keptCount = 0;
	let skippedCount = 0;
	let excludedCount = 0;
	const lines = [];

	for (const section of sections) {
		if (droppedSections.has(section.name.toLowerCase())) {
			continue;
		}

		const sectionLines = [];

		for (const entry of section.entries) {
			const bullets = [];

			for (const bullet of entry.bullets) {
				const tokens = tokenSet(bullet);

				if (tokens.size === 0 || bullet.split(" ").length < MIN_BULLET_WORDS) {
					continue;
				}

				if (matchesAny(excludedClaims, `${entry.heading ?? ""}\n${bullet}`)) {
					excludedCount += 1;
					continue;
				}

				if (keptBullets.some((kept) => jaccard(kept, tokens) >= similarityThreshold)) {
					skippedCount += 1;
					continue;
				}

				keptBullets.push(tokens);
				bullets.push(bullet);
			}

			if (bullets.length === 0) {
				continue;
			}

			if (entry.heading) {
				sectionLines.push(`### ${entry.heading}`, "");
			}

			sectionLines.push(...bullets.map((bullet) => `* ${bullet}`), "");
			keptCount += bullets.length;
		}

		if (sectionLines.length > 0) {
			lines.push(`## ${section.name}`, "", ...sectionLines);
		}
	}

	report.push({ path: source.path, kept: keptCount, skipped: skippedCount, excluded: excludedCount });

	if (keptCount === 0) {
		continue;
	}

	const slug = uniqueSlug(`${slugify(source.target_role)}-${source.date}`, usedSlugs);
	const path = `${variantsDir}/${slug}.md`;

	await writeFile(path, `${[`# ${primary.title}`, "", ...lines].join("\n").trimEnd()}\n`, "utf8");

	variants.push({
		id: `resume:variant:${slug}`,
		kind: "variant",
		path,
		target_role: source.target_role,
		date: source.date,
	});
}

await writeFile(indexPath, `${JSON.stringify(variants, null, 2)}\n`, "utf8");

const written = (await readdir(variantsDir)).filter((name) => name.endsWith(".md")).length;

for (const row of report) {
	console.log(`${String(row.kept).padStart(3)} kept, ${String(row.skipped).padStart(3)} skipped, ${String(row.excluded).padStart(3)} excluded  ${row.path}`);
}

console.log(`Resume sources read: ${sources.length}`);
console.log(`Variant documents written: ${written}`);

// ---------------------------------------------------------------------------
// LaTeX

function parseLatexResume(raw) {
	const body = stripLatexComments(raw)
		.replace(/^[\s\S]*?\\begin\{document\}/, "")
		.replace(/\\end\{document\}[\s\S]*$/, "");

	// Drop everything before the first section: name and contact block.
	const firstSection = body.indexOf("\\section");
	const text = renderLatex(firstSection >= 0 ? body.slice(firstSection) : body);

	return parseRenderedMarkup(text);
}

function stripLatexComments(text) {
	return text
		.split("\n")
		.map((line) => line.replace(/(^|[^\\])%.*$/, "$1"))
		.join("\n");
}



function renderLatex(input) {
	let output = "";
	let index = 0;

	while (index < input.length) {
		const character = input[index];

		if (character === "\\") {
			const match = /^\\([a-zA-Z]+)\*?|^\\(.)/.exec(input.slice(index));
			const name = match[1] ?? match[2];
			index += match[0].length;

			if (!match[1]) {
				output += { "\\": "\n", "&": "&", "%": "%", "#": "#", _: "_", $: "$", " ": " ", ",": " " }[name] ?? "";
				continue;
			}

			if (name === "begin" || name === "end") {
				index = skipArguments(input, index, 1);
				index = skipOptional(input, index);
				continue;
			}

			if (name === "newcommand" || name === "renewcommand") {
				index = skipArguments(input, index, 1);
				index = skipOptional(input, index);
				index = skipArguments(input, index, 1);
				continue;
			}

			if (DROP_WITH_ARGS.has(name)) {
				index = skipOptional(input, index);
				index = skipArguments(input, index, DROP_WITH_ARGS.get(name));
				continue;
			}

			if (name === "section") {
				const [title, next] = readArgument(input, index);
				index = next;
				output += `\n@@SECTION ${clean(renderLatex(title))}\n`;
				continue;
			}

			if (name === "resumeSubheading") {
				const args = readArguments(input, index, 4);
				index = args.next;
				output += `\n@@ENTRY ${clean(renderLatex(args.values[0]))} — ${clean(renderLatex(args.values[2]))}\n`;
				continue;
			}

			if (name === "resumeLayoutProjectHeading" || name === "resumeProjectHeading" || name === "resumeSubSubheading") {
				const args = readArguments(input, index, 2);
				index = args.next;
				output += `\n@@ENTRY ${clean(renderLatex(args.values[0]))}\n`;
				continue;
			}

			if (name === "resumeItem" || name === "resumeSubItem") {
				const [content, next] = readArgument(input, index);
				index = next;
				output += `\n@@BULLET ${clean(renderLatex(content))}\n`;
				continue;
			}

			if (name === "item") {
				output += "\n@@ITEM ";
				continue;
			}

			if (name === "livelink" || name === "href" || name === "tl") {
				const args = readArguments(input, index, 2);
				index = args.next;
				const url = fixLink(clean(renderLatex(args.values[0])));
				const label = clean(renderLatex(args.values[1]));
				output += url.startsWith("http") ? `${label} (${url})` : label;
				continue;
			}

			if (name === "textcolor") {
				const args = readArguments(input, index, 2);
				index = args.next;
				output += renderLatex(args.values[1]);
				continue;
			}

			if (name === "textbar") {
				output += "|";
				continue;
			}

			if (PASS_THROUGH.has(name)) {
				continue;
			}

			// Unknown command: keep the text of any arguments it has.
			continue;
		}

		if (character === "{" || character === "}") {
			index += 1;
			continue;
		}

		if (character === "$") {
			index += 1;
			continue;
		}

		if (character === "~") {
			output += " ";
			index += 1;
			continue;
		}

		output += character;
		index += 1;
	}

	return output.replace(/---/g, "—").replace(/--/g, "–");
}

function readArgument(input, index) {
	let position = index;

	while (/\s/.test(input[position] ?? "")) {
		position += 1;
	}

	if (input[position] !== "{") {
		return ["", index];
	}

	let depth = 0;

	for (let cursor = position; cursor < input.length; cursor += 1) {
		if (input[cursor] === "\\") {
			cursor += 1;
			continue;
		}

		if (input[cursor] === "{") {
			depth += 1;
		} else if (input[cursor] === "}") {
			depth -= 1;

			if (depth === 0) {
				return [input.slice(position + 1, cursor), cursor + 1];
			}
		}
	}

	throw new Error("Unbalanced braces in LaTeX resume.");
}

function readArguments(input, index, count) {
	const values = [];
	let next = index;

	for (let argument = 0; argument < count; argument += 1) {
		const [value, after] = readArgument(input, next);
		values.push(value);
		next = after;
	}

	return { values, next };
}

function skipArguments(input, index, count) {
	return readArguments(input, index, count).next;
}

function skipOptional(input, index) {
	let position = index;

	while (/\s/.test(input[position] ?? "")) {
		position += 1;
	}

	if (input[position] !== "[") {
		return index;
	}

	const end = input.indexOf("]", position);
	return end === -1 ? index : end + 1;
}

function parseRenderedMarkup(text) {
	const sections = [];
	let section = null;
	let entry = null;

	const startEntry = (heading) => {
		entry = { heading, bullets: [] };
		section.entries.push(entry);
	};

	for (const rawLine of text.split("\n")) {
		const line = rawLine.trim();

		if (line.startsWith("@@SECTION ")) {
			section = { name: line.slice(10).trim(), entries: [] };
			sections.push(section);
			entry = null;
			continue;
		}

		if (!section) {
			continue;
		}

		if (line.startsWith("@@ENTRY ")) {
			const heading = line.slice(8).trim();

			// Headings with nothing under them (achievements, one-line awards)
			// carry their content in the heading itself: keep them as bullets.
			startEntry(heading);
			entry.headingOnly = true;
			entry.bullets.push(heading);
			continue;
		}

		if (line.startsWith("@@BULLET ")) {
			if (!entry || entry.headingOnly) {
				if (entry?.headingOnly) {
					entry.bullets = [];
					entry.headingOnly = false;
				} else {
					startEntry(null);
				}
			}

			entry.bullets.push(line.slice(9).trim());
			continue;
		}

		if (line.startsWith("@@ITEM")) {
			const content = line.slice(6).trim();

			if (!entry || entry.headingOnly) {
				startEntry(null);
			}

			if (content) {
				entry.bullets.push(content);
			}

			continue;
		}

		if (line && entry && !entry.headingOnly) {
			// Continuation lines inside an itemize block, such as skill rows.
			entry.bullets.push(clean(line));
		} else if (line) {
			startEntry(null);
			entry.bullets.push(clean(line));
		}
	}

	return sections.map((current) => ({
		name: current.name,
		entries: current.entries
			.map((item) => ({
				heading: item.headingOnly ? null : item.heading,
				bullets: item.bullets.map(clean).filter((bullet) => bullet.length > 2),
			}))
			.filter((item) => item.bullets.length > 0),
	}));
}

// ---------------------------------------------------------------------------
// PDF (only for resumes that have no LaTeX source)


function parsePdfResume(text) {
	const sections = [];
	let section = null;
	let entry = null;
	let bulletOpen = false;

	for (const rawLine of text.split("\n")) {
		const line = rawLine.trim();

		if (!line) {
			bulletOpen = false;
			continue;
		}

		// Some PDFs space out heading letters ("P ro j e c t s"), so compare without spaces.
		const compact = line.replace(/\s+/g, "").toLowerCase();
		const sectionName = KNOWN_SECTIONS.find((name) => name.replace(/\s+/g, "").toLowerCase() === compact);

		if (sectionName) {
			section = { name: sectionName, entries: [] };
			sections.push(section);
			entry = null;
			bulletOpen = false;
			continue;
		}

		if (!section) {
			continue;
		}

		const bulletMatch = /^[–•\-·▪◦]\s+(.*)$/.exec(line);

		if (bulletMatch) {
			if (!entry) {
				entry = { heading: null, bullets: [] };
				section.entries.push(entry);
			}

			entry.bullets.push(bulletMatch[1]);
			bulletOpen = true;
			continue;
		}

		// A wrapped bullet line is indented further than its heading in -layout output.
		if (bulletOpen && /^\s{4,}/.test(rawLine) && entry) {
			entry.bullets[entry.bullets.length - 1] += ` ${line}`;
			continue;
		}

		bulletOpen = false;
		const heading = line.split(/\s{3,}/)[0];

		if (section.name === "Technical Skills" || section.name === "Skills" || section.name === "Certifications" || section.name === "Achievements") {
			entry = { heading: null, bullets: [line.replace(/\s{2,}/g, " ")] };
			section.entries.push(entry);
			continue;
		}

		entry = { heading, bullets: [] };
		section.entries.push(entry);
	}

	return sections.map((current) => ({
		name: current.name,
		entries: current.entries
			// One-word lines are fragments of wrapped text, not content.
			.map((item) => ({ heading: item.heading, bullets: item.bullets.map(clean).filter((b) => b.split(" ").length > 1) }))
			.filter((item) => item.bullets.length > 0),
	}));
}

// ---------------------------------------------------------------------------
// Helpers

function parseMarkdownBullets(markdown) {
	return markdown
		.split("\n")
		.map((line) => /^\s*[*-]\s+(.*)$/.exec(line)?.[1])
		.filter(Boolean);
}

function clean(text) {
	let result = text.replace(/\s+/g, " ").replace(/\s+([,.;:)])/g, "$1").replace(/\(\s+/g, "(").trim();

	for (const [from, to] of linkReplacements) {
		result = result.split(from).join(to);
	}

	return result;
}

function fixLink(url) {
	return linkReplacements.get(url) ?? url;
}

function tokenSet(text) {
	return new Set(
		text
			.toLowerCase()
			.replace(/https?:\/\/\S+/g, " ")
			.split(/[^a-z0-9+#.]+/)
			.map((token) => token.replace(/^\.+|\.+$/g, ""))
			.filter((token) => token.length > 1),
	);
}

function jaccard(left, right) {
	let shared = 0;

	for (const token of right) {
		if (left.has(token)) {
			shared += 1;
		}
	}

	const union = left.size + right.size - shared;
	return union === 0 ? 0 : shared / union;
}

function slugify(text) {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
}

function uniqueSlug(base, used) {
	let slug = base;
	let counter = 2;

	while (used.has(slug)) {
		slug = `${base}-${counter}`;
		counter += 1;
	}

	used.add(slug);
	return slug;
}
