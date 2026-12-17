import { withGeminiKeyRotation } from "./geminiKeys";

/**
 * Ask several models at once and take the first successful result. Used for
 * small calls on the critical path, where one overloaded model would otherwise
 * stall the response.
 */
export async function raceModels<T>(
	apiKeys: string[],
	models: string[],
	request: (apiKey: string, model: string) => Promise<T>,
): Promise<T> {
	return Promise.any(
		models.map((model) => withGeminiKeyRotation(apiKeys, (apiKey) => request(apiKey, model))),
	);
}
