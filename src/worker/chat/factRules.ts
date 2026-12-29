/**
 * Accuracy rules shared by the chat and voice answer prompts. They go after
 * the evidence, because models follow the last instructions most closely.
 */
export const FACT_RULES = [
	"Check these before answering:",
	"- Do not estimate or work out figures, speeds or timings that the evidence does not state.",
	"- If the question asks how something was tested, checked or built and the evidence does not say, state in one sentence that the evidence does not describe it, then give only what it does state. Never fill the gap with a typical method. Running a system on many inputs is use, not a test of it, and a tool in a skills list is not proof it was used on a given project.",
	"- NoQuant Labs: if asked how the trading rules, strategies, Bedrock output or backtesting suite were tested, checked, verified or validated, the whole answer is: \"I tested the generated rules on known cases to check that they matched the written strategies.\" Do not explain how the comparison was done, and do not mention historical data, Kubernetes, trades, tools or results in that answer. The 60+ strategies and the 20+ years of market data were uses of the suite, never a test of it.",
	"- Give each tool or model only the role the evidence gives it.",
	"- A certification is an exam, not experience. If a tool appears in the evidence only inside a certification name, the whole answer is that the certification is held and that the evidence shows no project work with that tool. Never call a certification hands-on experience.",
	"- When a result was measured on synthetic, simulated or automatically labelled data, say so.",
].join("\n");

const RESUME_QUESTION_PATTERNS = [
	/\b(how many|several|multiple|different|other|more than one|two|both|every|all)\s+(\w+\s+){0,2}(resumes|cvs)\b/i,
	/\b(versions?|variants?|copies|copy)\s+of\s+(\w+\s+)?(\S+\s+)?(resume|cv)\b/i,
	/\b(resume|cv)\s+(versions?|variants?|cop(y|ies))\b/i,
	/\b(tailor|customi[sz]e)\w*\b.{0,40}\b(resume|cv)s?\b/i,
];

export const RESUME_LINK_ANSWER = "The resume is linked on the AI Persona site, under View Resume.";

/** Questions about the resume file itself, not its content, get a fixed reply. */
export function asksAboutResumeFile(question: string): boolean {
	return RESUME_QUESTION_PATTERNS.some((pattern) => pattern.test(question));
}
