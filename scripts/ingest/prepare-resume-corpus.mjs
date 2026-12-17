import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
	DEFAULT_MAX_CHARS,
	chunkMarkdown,
	createStableId,
	normaliseMarkdown,
	sha256,
} from "./lib/content.mjs";

const manifestPath = "sources/source-manifest.json";
const privateIndexPath = "private/resume-variants/index.json";
const outputPath = "local-data/generated/resume-corpus-preview.json";

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

// The manifest lists the primary resume ("resumes", or the older single
// "resume" entry). Supplementary resume sources live in a gitignored index
// written by import-resume-variants.mjs. Visitors see them under the primary
// resume's title and link; only metadata marks them as supporting evidence.
const manifestResumes = Array.isArray(manifest.resumes)
	? manifest.resumes
	: [{ ...manifest.resume, kind: "primary" }];
const primaryResume = manifestResumes.find((source) => source.kind === "primary");
const privateVariants = existsSync(privateIndexPath)
	? JSON.parse(await readFile(privateIndexPath, "utf8")).map((variant) => ({
			...variant,
			kind: "variant",
			title: primaryResume?.title,
			publicUrl: primaryResume?.publicUrl,
		}))
	: [];
const resumeSources = [...manifestResumes, ...privateVariants];

const primaryCount = resumeSources.filter((source) => source.kind === "primary").length;

if (primaryCount !== 1) {
	throw new Error(`The source manifest must define exactly one primary resume (found ${primaryCount}).`);
}

const documents = [];
const chunks = [];
let characterCount = 0;

for (const resumeSource of resumeSources) {
	if (!resumeSource?.id || !resumeSource?.path || !resumeSource?.publicUrl || !resumeSource?.title) {
		throw new Error(`The source manifest has an incomplete resume entry: ${JSON.stringify(resumeSource)}`);
	}

	const kind = resumeSource.kind === "primary" ? "primary" : "variant";
	const rawResume = await readFile(resumeSource.path, "utf8");
	const content = normaliseMarkdown(rawResume);
	const contentChunks = chunkMarkdown(content);
	const documentId = createStableId("document", resumeSource.id);
	const resumeMetadata = { resume_kind: kind };

	characterCount += content.length;

	documents.push({
		id: documentId,
		source_type: "resume",
		source_key: resumeSource.id,
		public_url: resumeSource.publicUrl,
		title: resumeSource.title,
		content,
		content_hash: sha256(content),
		metadata: {
			path: kind === "primary" ? resumeSource.path : null,
			visibility: "public",
			...resumeMetadata,
		},
	});

	for (const [index, chunk] of contentChunks.entries()) {
		// The primary resume keeps its original seed so its ids stay stable.
		const identitySeed = `${resumeSource.id}:${index}:${chunk.content}`;

		chunks.push({
			id: createStableId("chunk", identitySeed),
			document_id: documentId,
			chunk_index: index,
			content: chunk.content,
			title: resumeSource.title,
			source_type: "resume",
			public_url: resumeSource.publicUrl,
			content_hash: sha256(chunk.content),
			vector_id: createStableId("vector", identitySeed),
			metadata: {
				heading_path: chunk.headingPath,
				...resumeMetadata,
			},
		});
	}
}

const largestChunkChars = Math.max(
	...chunks.map((chunk) => chunk.content.length),
);

const preview = {
	manifest_version: manifest.version,
	documents,
	chunks,
	report: {
		document_count: documents.length,
		variant_count: documents.length - 1,
		chunk_count: chunks.length,
		character_count: characterCount,
		max_chunk_chars: DEFAULT_MAX_CHARS,
		largest_chunk_chars: largestChunkChars,
	},
};

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(preview, null, 2)}\n`, "utf8");

console.log(`Resume documents prepared: ${preview.report.document_count} (1 primary, ${preview.report.variant_count} supplementary)`);
console.log(`Resume chunks prepared: ${preview.report.chunk_count}`);
console.log(`Resume characters indexed: ${preview.report.character_count}`);
console.log(`Largest chunk characters: ${preview.report.largest_chunk_chars}`);
console.log(`Local preview written to: ${outputPath}`);
