import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { readPatterns } from "./lib/content.mjs";
import {
	applyCorrections,
	applyRepositoryOverride,
	classifyEvidenceSourceType,
	createChunksForDocument,
	createCommitHistoryMarkdown,
	createRepositoryEvidenceSummaryMarkdown,
	createRepositoryMetadataMarkdown,
	createSourceDocument,
	fetchAllPublicRepositories,
	fetchCommitDetails,
	fetchRawTextFile,
	fetchRecentCommits,
	fetchRepositoryContributors,
	fetchRepositoryReadme,
	fetchRepositoryTree,
	getGitHubToken,
	getRepositoryOverride,
	isLowSignalRepository,
	redactCommits,
	redactTreeEntries,
	selectEvidenceTreeEntries,
	shouldIngestRepository,
} from "./lib/github.mjs";

const manifestPath = "sources/source-manifest.json";
const repositoryOverridesPath = "sources/github-repository-overrides.json";
const redactionsPath = "local-data/corpus-redactions.json";
const outputPath = "local-data/generated/github-corpus-preview.json";

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const repositoryOverrides = await readOptionalJson(repositoryOverridesPath, {
	repositories: {},
});
const redactions = await readPatterns(redactionsPath);
const owner = manifest.github?.owner;

if (!owner) {
	throw new Error("The source manifest does not define a GitHub owner.");
}

const token = getGitHubToken();

if (!token) {
	console.warn(
		"Warning: GITHUB_SOURCE_TOKEN is not set. GitHub API rate limits may produce an incomplete corpus.",
	);
}

const repositories = (await fetchAllPublicRepositories(owner, token))
	.map((repository) => {
		const override = getRepositoryOverride(repository, repositoryOverrides);

		return shouldIngestRepository(repository, override) ? applyRepositoryOverride(repository, override) : null;
	})
	.filter((repository) => repository !== null);
const documents = [];
const warnings = [];
const repoReports = [];

async function collectRepository(repository) {
	const repositoryOverride = getRepositoryOverride(repository, repositoryOverrides);
	// Corrections quote the outdated text, so they stay out of the stored metadata.
	const curation = repositoryOverride && { ...repositoryOverride, corrections: undefined };
	let readme = null;
	let treeEntries = [];
	let selectedEntries = [];
	let commits = [];
	let commitDetails = [];
	let contributors = [];

	try {
		contributors = await fetchRepositoryContributors(
			owner,
			repository.name,
			20,
			token,
		);
	} catch (error) {
		warnings.push({
			repository: repository.full_name,
			source: "contributors",
			message: error instanceof Error ? error.message : String(error),
		});
	}

	try {
		readme = await fetchRepositoryReadme(owner, repository.name, token);
	} catch (error) {
		warnings.push({
			repository: repository.full_name,
			source: "readme",
			message: error instanceof Error ? error.message : String(error),
		});
	}

	try {
		treeEntries = redactTreeEntries(
			await fetchRepositoryTree(owner, repository.name, repository.default_branch, token),
			redactions,
		);

		selectedEntries = selectEvidenceTreeEntries(treeEntries).filter(
			(entry) => !entry.path.toLowerCase().startsWith("readme."),
		);
	} catch (error) {
		warnings.push({
			repository: repository.full_name,
			source: "tree",
			message: error instanceof Error ? error.message : String(error),
		});
	}

	try {
		commits = redactCommits(
			await fetchRecentCommits(owner, repository.name, undefined, token),
			redactions,
		);

		for (const commit of commits.slice(0, 10)) {
			try {
				commitDetails.push(
					...redactCommits(
						[await fetchCommitDetails(owner, repository.name, commit.sha, token)],
						redactions,
					),
				);
			} catch (error) {
				warnings.push({
					repository: repository.full_name,
					source: `commit:${commit.sha.slice(0, 12)}`,
					message: error instanceof Error ? error.message : String(error),
				});
			}
		}
	} catch (error) {
		warnings.push({
			repository: repository.full_name,
			source: "commits",
			message: error instanceof Error ? error.message : String(error),
		});
	}

	documents.push(
		createSourceDocument({
			sourceType: "github_repository",
			sourceKey: `github:${repository.full_name}:metadata`,
			publicUrl: repository.html_url,
			title: `${repository.full_name} Repository Metadata`,
			content: createRepositoryMetadataMarkdown(
				repository,
				contributors,
				repositoryOverride,
			),
			repository,
			metadata: {
				fork: repository.fork,
				archived: repository.archived,
				language: repository.language,
				default_branch: repository.default_branch,
				low_signal: isLowSignalRepository(repository, repositoryOverride),
				curation,
				contributor_count: contributors.length,
			},
		}),
	);

	documents.push(
		createSourceDocument({
			sourceType: "github_repository",
			sourceKey: `github:${repository.full_name}:evidence-summary`,
			publicUrl: repository.html_url,
			title: `${repository.full_name} Evidence Summary`,
			content: createRepositoryEvidenceSummaryMarkdown({
				repository,
				readme,
				selectedEntries,
				commits,
				commitDetails,
				contributors,
				override: repositoryOverride,
			}),
			repository,
			metadata: {
				fork: repository.fork,
				archived: repository.archived,
				language: repository.language,
				default_branch: repository.default_branch,
				low_signal: isLowSignalRepository(repository, repositoryOverride),
				curation,
				selected_file_count: selectedEntries.length,
				commit_count: commits.length,
				commit_detail_count: commitDetails.length,
				contributor_count: contributors.length,
			},
		}),
	);

	if (readme?.content?.trim()) {
		documents.push(
			createSourceDocument({
				sourceType: "github_readme",
				sourceKey: `github:${repository.full_name}:${readme.path}`,
				publicUrl: readme.publicUrl,
				title: `${repository.full_name} ${readme.path}`,
				content: applyCorrections(readme.content, repositoryOverride),
				repository,
				filePath: readme.path,
				metadata: {
					fork: repository.fork,
					archived: repository.archived,
					default_branch: repository.default_branch,
					low_signal: isLowSignalRepository(repository, repositoryOverride),
				curation,
				},
			}),
		);
	}

	for (const entry of selectedEntries) {
		try {
			const content = applyCorrections(
				await fetchRawTextFile(repository, entry.path),
				repositoryOverride,
			);

			if (!content.trim()) {
				continue;
			}

			documents.push(
				createSourceDocument({
					sourceType: classifyEvidenceSourceType(entry.path),
					sourceKey: `github:${repository.full_name}:${entry.path}`,
					publicUrl: `${repository.html_url}/blob/${repository.default_branch}/${entry.path}`,
					title: `${repository.full_name} ${entry.path}`,
					content,
					repository,
					filePath: entry.path,
					metadata: {
						fork: repository.fork,
						archived: repository.archived,
						default_branch: repository.default_branch,
						low_signal: isLowSignalRepository(repository, repositoryOverride),
				curation,
						size_bytes: entry.size ?? null,
						path_priority: entry.path,
					},
				}),
			);
		} catch (error) {
			warnings.push({
				repository: repository.full_name,
				source: entry.path,
				message: error instanceof Error ? error.message : String(error),
			});
		}
	}

	if (commits.length > 0) {
		documents.push(
			createSourceDocument({
				sourceType: "github_commit",
				sourceKey: `github:${repository.full_name}:recent-commits`,
				publicUrl: `${repository.html_url}/commits/${repository.default_branch}`,
				title: `${repository.full_name} Recent Commit Metadata`,
				content: createCommitHistoryMarkdown(repository, commits, commitDetails),
				repository,
				metadata: {
					fork: repository.fork,
					archived: repository.archived,
					default_branch: repository.default_branch,
					low_signal: isLowSignalRepository(repository, repositoryOverride),
				curation,
					commit_count: commits.length,
					commit_detail_count: commitDetails.length,
				},
			}),
		);
	}

	repoReports.push({
		name: repository.name,
		full_name: repository.full_name,
		fork: repository.fork,
		archived: repository.archived,
		default_branch: repository.default_branch,
		language: repository.language,
		public_url: repository.html_url,
		low_signal: isLowSignalRepository(repository, repositoryOverride),
		status: repositoryOverride?.status ?? "unreviewed",
		priority: repositoryOverride?.priority ?? "medium",
		canonical_repository: repositoryOverride?.canonical_repository ?? null,
		curation_notes: repositoryOverride?.notes ?? "",
		selected_file_count: selectedEntries.length,
		commit_count: commits.length,
		commit_detail_count: commitDetails.length,
		contributor_count: contributors.length,
		has_readme: Boolean(readme?.content?.trim()),
	});
}

const queue = [...repositories];
await Promise.all(
	Array.from({ length: 4 }, async () => {
		while (queue.length > 0) await collectRepository(queue.shift());
	}),
);
documents.sort((a, b) => a.source_key.localeCompare(b.source_key));
repoReports.sort((a, b) => a.name.localeCompare(b.name));

const chunks = documents.flatMap((document) => createChunksForDocument(document));

const preview = {
	manifest_version: manifest.version,
	github_owner: owner,
	repositories: repoReports,
	documents,
	chunks,
	warnings,
	report: {
		repository_count: repositories.length,
		fork_count: repositories.filter((repository) => repository.fork).length,
		archived_count: repositories.filter((repository) => repository.archived).length,
		low_signal_count: repoReports.filter((repository) => repository.low_signal).length,
		document_count: documents.length,
		chunk_count: chunks.length,
		warning_count: warnings.length,
	},
};

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(preview, null, 2)}\n`, "utf8");

console.log(`GitHub repositories found: ${preview.report.repository_count}`);
console.log(`Fork repositories found: ${preview.report.fork_count}`);
console.log(`Archived repositories found: ${preview.report.archived_count}`);
console.log(`Low-signal repositories marked: ${preview.report.low_signal_count}`);
console.log(`GitHub documents prepared: ${preview.report.document_count}`);
console.log(`GitHub chunks prepared: ${preview.report.chunk_count}`);
console.log(`Warnings: ${preview.report.warning_count}`);
console.log(`Local preview written to: ${outputPath}`);

if (warnings.length > 0) {
	console.log("");
	console.log("Warnings:");
	for (const warning of warnings) {
		console.log(`- ${warning.repository} ${warning.source}: ${warning.message}`);
	}
}

async function readOptionalJson(path, fallback) {
	try {
		return JSON.parse(await readFile(path, "utf8"));
	} catch (error) {
		if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
			return fallback;
		}

		throw error;
	}
}
