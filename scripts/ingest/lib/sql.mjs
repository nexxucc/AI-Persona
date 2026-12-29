export function sqlString(value) {
	if (value === null || value === undefined) {
		return "NULL";
	}

	return `'${String(value).replace(/\u0000/g, "").replaceAll("'", "''")}'`;
}

export function sqlNumber(value) {
	if (!Number.isFinite(value)) {
		throw new Error(`Invalid SQL number: ${value}`);
	}

	return String(value);
}

export function sqlJson(value) {
	return sqlString(JSON.stringify(value ?? {}));
}

export function createIsoTimestamp() {
	return new Date().toISOString();
}

export function createRunId(timestamp = createIsoTimestamp()) {
	return `ingestion_${timestamp.replace(/[-:.]/g, "").replace("T", "_").replace("Z", "")}`;
}

export function createDocumentInsert(document, ingestionRunId, timestamp) {
	return [
		"INSERT INTO source_documents (",
		"\tid,",
		"\tsource_type,",
		"\tsource_key,",
		"\trepository_owner,",
		"\trepository_name,",
		"\tfile_path,",
		"\tcommit_sha,",
		"\tpublic_url,",
		"\ttitle,",
		"\tcontent,",
		"\tcontent_hash,",
		"\tmetadata_json,",
		"\tlast_ingestion_run_id,",
		"\tindexed_at",
		") VALUES (",
		`\t${sqlString(document.id)},`,
		`\t${sqlString(document.source_type)},`,
		`\t${sqlString(document.source_key)},`,
		`\t${sqlString(document.repository_owner ?? null)},`,
		`\t${sqlString(document.repository_name ?? null)},`,
		`\t${sqlString(document.file_path ?? null)},`,
		`\t${sqlString(document.commit_sha ?? null)},`,
		`\t${sqlString(document.public_url)},`,
		`\t${sqlString(document.title)},`,
		`\t${sqlString(document.content)},`,
		`\t${sqlString(document.content_hash)},`,
		`\t${sqlJson(document.metadata)},`,
		`\t${sqlString(ingestionRunId)},`,
		`\t${sqlString(timestamp)}`,
		");",
		"",
	].join("\n");
}

export function createChunkInsert(chunk) {
	return [
		"INSERT INTO source_chunks (",
		"\tid,",
		"\tdocument_id,",
		"\tchunk_index,",
		"\tcontent,",
		"\ttitle,",
		"\tsource_type,",
		"\trepository_name,",
		"\tfile_path,",
		"\tcommit_sha,",
		"\tpublic_url,",
		"\tcontent_hash,",
		"\tvector_id,",
		"\tmetadata_json",
		") VALUES (",
		`\t${sqlString(chunk.id)},`,
		`\t${sqlString(chunk.document_id)},`,
		`\t${sqlNumber(chunk.chunk_index)},`,
		`\t${sqlString(chunk.content)},`,
		`\t${sqlString(chunk.title)},`,
		`\t${sqlString(chunk.source_type)},`,
		`\t${sqlString(chunk.repository_name ?? null)},`,
		`\t${sqlString(chunk.file_path ?? null)},`,
		`\t${sqlString(chunk.commit_sha ?? null)},`,
		`\t${sqlString(chunk.public_url)},`,
		`\t${sqlString(chunk.content_hash)},`,
		`\t${sqlString(chunk.vector_id)},`,
		`\t${sqlJson(chunk.metadata)}`,
		");",
		"",
	].join("\n");
}
