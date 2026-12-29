export function buildEmbeddingText(chunk) {
	const fields = [
		`Title: ${chunk.title}`,
		chunk.source_type ? `Source type: ${chunk.source_type}` : null,
		chunk.repository_name ? `Repository: ${chunk.repository_name}` : null,
		chunk.file_path ? `File path: ${chunk.file_path}` : null,
		"",
		chunk.content,
	];

	return fields.filter((value) => value !== null).join("\n");
}
