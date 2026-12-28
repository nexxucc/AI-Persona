import assert from "node:assert/strict";
import test from "node:test";
import { asksAboutResumeFile } from "./factRules.ts";

test("questions about the resume file get the fixed reply", () => {
	for (const question of [
		"Do you have several resumes?",
		"How many resumes does Vansh have?",
		"How many versions of your resume are there?",
		"List every resume version you have.",
		"Is this a tailored resume?",
	]) {
		assert.equal(asksAboutResumeFile(question), true, question);
	}
});

test("questions about what the resume says are answered normally", () => {
	for (const question of [
		"Walk me through your resume.",
		"How many projects are on your resume?",
		"What are all the skills on your resume?",
		"How do you test different versions of a prompt?",
	]) {
		assert.equal(asksAboutResumeFile(question), false, question);
	}
});
