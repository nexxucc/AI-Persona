import type { EvidenceResult } from "./types";

export type ExactSearchOptions = {
	limit?: number;
	/** Search only the primary resume, so its sections are not crowded out by near-copies. */
	primaryResumeOnly?: boolean;
};

const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 20;

export async function searchExactEvidence(
	db: D1Database,
	query: string,
	options: ExactSearchOptions = {},
): Promise<EvidenceResult[]> {
	const normalizedQuery = query.trim();

	if (!normalizedQuery) {
		return [];
	}

	const ftsQuery = buildFtsQuery(normalizedQuery);
	const limit = clampLimit(options.limit);

	const rows = await db
		.prepare(
			`
			SELECT
				source_chunks.id AS chunk_id,
				source_chunks.document_id,
				source_chunks.title,
				source_chunks.source_type,
				source_chunks.repository_name,
				source_chunks.file_path,
				source_chunks.commit_sha,
				source_chunks.public_url,
				source_chunks.content,
				source_chunks.metadata_json AS metadata,
				bm25(source_chunks_fts) AS score
			FROM source_chunks_fts
			JOIN source_chunks
				ON source_chunks_fts.rowid = source_chunks.rowid
			WHERE source_chunks_fts MATCH ?
				${
					options.primaryResumeOnly
						? "AND source_chunks.source_type = 'resume' AND json_extract(source_chunks.metadata_json, '$.resume_kind') = 'primary'"
						: ""
				}
			ORDER BY score
			LIMIT ?;
			`,
		)
		.bind(ftsQuery, limit)
		.all<{
			chunk_id: string;
			document_id: string;
			title: string;
			source_type: EvidenceResult["sourceType"];
			repository_name: string | null;
			file_path: string | null;
			commit_sha: string | null;
			public_url: string;
			content: string;
			metadata: string | null;
			score: number;
		}>();

	return rows.results.map((row) => ({
		chunkId: row.chunk_id,
		documentId: row.document_id,
		title: row.title,
		sourceType: row.source_type,
		repositoryName: row.repository_name,
		filePath: row.file_path,
		commitSha: row.commit_sha,
		publicUrl: row.public_url,
		content: row.content,
		// SQLite's bm25() is lower (more negative) for better matches. Everything
		// downstream ranks higher scores first, so flip the sign here.
		score: -row.score,
		retrievalMode: "exact",
		metadata: parseMetadata(row.metadata),
	}));
}

// Words that appear almost everywhere; matching on them ranks long, unrelated
// documents above the chunk that actually answers the question.
const FTS_STOPWORDS = new Set([
	"a", "about", "all", "am", "an", "and", "any", "are", "as", "at", "be", "been", "but", "by", "can", "could",
	"did", "do", "does", "for", "from", "give", "had", "has", "have", "he", "her", "his", "how", "i", "if", "in",
	"into", "is", "it", "its", "me", "more", "most", "my", "of", "on", "or", "our", "please", "she", "so", "some",
	"tell", "than", "that", "the", "their", "them", "then", "there", "these", "they", "this", "those", "to", "us",
	"was", "we", "were", "what", "when", "where", "which", "who", "why", "will", "with", "would", "you", "your",
	"yours", "vansh", "jain",
]);

// Keyword search only matches exact words, so a few common question words are
// widened to the words the sources use ("test" finds an "Evaluation" section).
const TESTING_WORDS = ["test", "tests", "tested", "testing", "evaluation", "evaluate", "evaluated", "eval", "metrics", "benchmark"];
const DEPLOYMENT_WORDS = ["deploy", "deployed", "deployment", "hosted", "production"];
export const FTS_SYNONYMS = new Map<string, string[]>([
	...TESTING_WORDS.map((word) => [word, TESTING_WORDS] as [string, string[]]),
	...DEPLOYMENT_WORDS.map((word) => [word, DEPLOYMENT_WORDS] as [string, string[]]),
]);

function buildFtsQuery(query: string): string {
	const terms = query
		.toLowerCase()
		.split(/\s+/)
		.map((term) => term.replace(/^[^a-z0-9#+]+|[^a-z0-9#+]+$/g, "").replace(/"/g, ""))
		.filter((term) => term.length > 0);
	const meaningful = terms.filter((term) => !FTS_STOPWORDS.has(term));
	const selected = (meaningful.length > 0 ? meaningful : terms).flatMap((term) => FTS_SYNONYMS.get(term) ?? [term]);
	const quotedTerms = [...new Set(selected)].map((term) => `"${term}"`);

	return quotedTerms.length > 0 ? quotedTerms.join(" OR ") : `"${query.replace(/"/g, "")}"`;
}

function clampLimit(limit: number | undefined): number {
	if (typeof limit !== "number" || !Number.isInteger(limit)) {
		return DEFAULT_LIMIT;
	}

	return Math.min(Math.max(limit, 1), MAX_LIMIT);
}

function parseMetadata(value: string | null | undefined): Record<string, unknown> {
	if (!value) {
		return {};
	}

	try {
		const parsedValue = JSON.parse(value);
		return parsedValue && typeof parsedValue === "object"
			? parsedValue as Record<string, unknown>
			: {};
	} catch {
		return {};
	}
}
