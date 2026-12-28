import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// The worker sources import each other without extensions, as the bundler allows.
registerHooks({
	resolve(specifier, context, nextResolve) {
		return specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)
			? nextResolve(`${specifier}.ts`, context)
			: nextResolve(specifier, context);
	},
});

const { buildRetrievalQuery } = await import("./conversationState.ts");

test("experience with a skill searches for the skill, not the employers", () => {
	for (const question of [
		"What experience does Vansh have with voice AI?",
		"Has Vansh worked on real-time speech systems?",
	]) {
		const query = buildRetrievalQuery(question);

		assert.match(query, /DeskPilot/, question);
		assert.match(query, /BargeSense/, question);
		assert.doesNotMatch(query, /NoQuant/, question);
	}
});

test("overview questions search for the employers", () => {
	for (const question of ["Walk me through your resume", "Tell me about yourself", "What is your work experience?"]) {
		assert.match(buildRetrievalQuery(question), /NoQuant Labs.*Fluno.*Integra/, question);
	}
});

test("a plain skill question is searched as asked", () => {
	const question = "How do you build speech systems?";
	assert.equal(buildRetrievalQuery(question), question);
});
