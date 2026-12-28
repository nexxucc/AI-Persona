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

const { mentionsOnlyKnownNames } = await import("./suggestions.ts");
const knownText = "Pramaan: LangGraph workflow, 0.878 ROC-AUC. Built React Native modules at Fluno.";

test("suggestions keep names and numbers found in the evidence", () => {
	assert.equal(mentionsOnlyKnownNames("How did you reach 0.878 ROC-AUC in Pramaan?", knownText), true);
	assert.equal(mentionsOnlyKnownNames("What did you learn from Fluno's workflows?", knownText), true);
	assert.equal(mentionsOnlyKnownNames("How do you test your work?", knownText), true);
});

test("suggestions with unknown names or numbers are dropped", () => {
	assert.equal(mentionsOnlyKnownNames("How did you store the ledger in QuantumLedger?", knownText), false);
	assert.equal(mentionsOnlyKnownNames("How did you use Terraform?", knownText), false);
	assert.equal(mentionsOnlyKnownNames("How did you reach 0.91 ROC-AUC in Pramaan?", knownText), false);
});
