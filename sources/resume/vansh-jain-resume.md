# Vansh Jain

## Contact

* Phone: +91 9108218530
* Email: [vanshatarch@gmail.com](mailto:vanshatarch@gmail.com)
* LinkedIn: https://www.linkedin.com/in/vanshjain05
* GitHub: https://github.com/nexxucc
* Portfolio: https://vansh.runs-on.dev
* Location: Bengaluru, India

## Experience

### NoQuant Labs — AI Engineer

* Duration: August 2026 - December 2026
* Built a backtesting suite where AWS Bedrock models turn written trading strategies into executable rules, so an idea can be tested without coding it first. Added an NLP screener that filters 14 financial instruments by plain-English criteria.
* Used prompt caching and token budgets on the model calls, and ran backtests as parallel Kubernetes Jobs, testing 60+ strategies on 20+ years of market data in AWS S3.

### Fluno — Founding Engineer

* Location: Remote
* Duration: May 2026 - July 2026
* With my tech lead, built a booking agent in LangGraph for a hotel chain. It uses LLM intent detection and slot extraction to remember what guests reveal over several messages, then suggests and books rooms.
* Used trace logs and state-transition analysis to find 10 failing multi-turn scenarios, with faults like wrong tool calls, hallucinated slot values and bad fallbacks, then fixed all 10 and re-ran them as regression tests.

### Integra Global Solutions — ML Development Intern

* Location: Remote
* Duration: June 2025 - July 2025
* Built booking, check-in/out and billing modules in React Native, using OCR extraction to fill in fields, human review as a fallback, and offline caching for Firebase real-time sync.
* Cut typed fields from about 8 to under 2, corrections to about a third, and weekly sync failures from 30+ to under 5.

## Projects

### AI Persona — Voice and Chat Interview Agent

* Technologies: React 19, TypeScript, Cloudflare Workers, D1, Vectorize, Groq, Gemini, Vapi
* Repository: https://github.com/nexxucc/AI-Persona
* Live demo: https://ai-persona.vansh.runs-on.dev
* Full-stack site that answers follow-up questions a resume cannot. A React chat page calls a Cloudflare Workers API that runs RAG over the resume and 30+ repositories, using embeddings and SQL full-text search in D1.
* One model writes each answer: gpt-oss-120b on Groq (Qwen as the backup there), with Llama 3.3 70B on Workers AI and then Gemini as fallbacks when it is unavailable. Gemini also makes the embeddings. A whole answer takes about 0.85 to 1.7 s on the server.
* A voice agent books interviews through Google Calendar tool calls. In a 12-question evaluation, search found the right source for 8 of 9 factual questions, and the answers repeated none of the 3 planted false claims.

### Illiquid Bonds — Daily Valuation Engine for Rarely Traded Debt

* Technologies: Rust, Python, Kalman filters, LightGBM
* Repository: https://github.com/nexxucc/yubi-challenge-illiquid-bonds
* Live demo: https://illiquid-bonds.vansh.runs-on.dev
* Most Indian corporate bonds do not trade on a given day, yet holders need a daily value. Fitted Kalman filters and LightGBM trees in Python, then built a Rust engine with no external libraries that prices each bond with a calibrated 90% range.
* Using earlier trades only, the range held 90.2% of 76,697 actual daily yields. Average error was 12% lower than reusing a bond's last spread over government yields, and 29% lower on 1,919 cases with recent trades hidden.

### DeskPilot — Real-Time Voice Control for the Linux Desktop

* Technologies: Python, asyncio, Qwen, on-device speech recognition
* Repository: https://github.com/nexxucc/DeskPilot
* Live demo: https://deskpilot.vansh.runs-on.dev
* Voice agents that control a computer feel slow because each step waits for the one before it. DeskPilot captures the screen, recognizes speech on-device, streams model calls and clicks in concurrent loops, so model calls can start mid-sentence.
* Median time from end of speech to browser action was 1.01 s (11 of 12 correct), against 1.46 s (11 of 12) for a tuned sequential loop on the same model and 1.94 s (12 of 12) for a basic one.

### Tacit — Reviewed Project Knowledge for Coding Agents

* Technologies: Python, FastAPI, PostgreSQL, Docker, MCP, llama.cpp, GitHub Actions
* Repository: https://github.com/nexxucc/Tacit
* Live demo: https://tacit.vansh.runs-on.dev
* Coding agents break rules that exist only in maintainers' heads. Built a backend where a self-hosted 30B LLM on llama.cpp drafts rules from speech transcripts, maintainers approve them, and agents read them over MCP.
* A coding agent using Tacit got 30 of 30 synthetic cases right, and 837 tests pass in GitHub Actions CI.

### BargeSense — Interruption Detection for Hindi Voice Agents

* Technologies: Python, PyTorch, torchaudio, WhisperX, Silero VAD, ONNX
* Repository: https://github.com/nexxucc/bargesense
* Live demo: https://bargesense.vansh.runs-on.dev
* Voice agents often stop talking at a passing "haan" or "hmm". Trained a small CNN to tell these backchannels from real interruptions, on speech labelled with WhisperX timestamps and simulated 8 kHz phone calls with noise.
* On 1,055 simulated phone clips from unseen speakers, false stops fell to 17% from 38% for Silero VAD at the same 500 ms wait (F1 0.90 against 0.85). The trade-off: missed interruptions rose from 3.4% to 7.0%.

### Pramaan — UPI Dispute Resolution (Razorpay AI Buildathon)

* Technologies: Python, FastAPI, LangGraph, scikit-learn, SHAP
* Repository: https://github.com/nexxucc/Pramaan
* Live API: https://pramaan.vansh.runs-on.dev/docs
* Built a seven-stage workflow that weighs transaction and delivery evidence and routes each UPI dispute to automatic resolution, human review or more evidence, with SHAP explanations and a calibrated scorer at 0.878 cross-validated ROC-AUC on 216 cases with synthetic dispute labels.
* Quarantined untrusted text behind a typed schema against prompt injection, checked every LLM citation against real evidence, and kept an audit trail with human approval for risky cases.

## Technical Skills

* Languages: Python, TypeScript, JavaScript, Rust, Java, C++, SQL, Bash
* AI and ML: PyTorch, scikit-learn, LightGBM, pandas, NumPy, LangGraph, LangChain, RAG, MCP, LLM evaluation, ONNX
* Backend and Web: FastAPI, Node.js, REST APIs, React, React Native, Next.js, HTML, CSS, PostgreSQL, MongoDB, Firebase
* Cloud and DevOps: AWS (S3, Bedrock), Docker, Kubernetes, GitHub Actions, CI/CD, Cloudflare Workers, Linux, Git
* Fundamentals: Data Structures and Algorithms, Operating Systems, DBMS, Computer Networks, PyTest

## Achievements

### Open Source Contributions

Seven merged pull requests in total, across five projects:

* sherpa-onnx (speech toolkit, 16k+ stars): fixed unreleased code that could crash when voice detection was started from Rust, by adding missing config fields and a test (https://github.com/k2-fsa/sherpa-onnx/pull/4592).
* DeskDive (6k+ stars): kept sessions running when stderr is closed, which used to crash them (https://github.com/lymvista/DeskDive/pull/298).
* streamcore-server: load test in Go for how many concurrent voice calls a server holds (https://github.com/streamcoreai/streamcore-server/pull/107).
* localdive (desktop assistant), two: browser control through Playwright MCP, with approval for risky clicks (https://github.com/EschatiaLabs/localdive/pull/341), and a log of decision probabilities to correct the model's confidence (https://github.com/EschatiaLabs/localdive/pull/343).
* sysknife, two: a timeout that works while waiting for input (https://github.com/lacs-project/sysknife/pull/968), and JSON output for the history command (https://github.com/lacs-project/sysknife/pull/966).

### Awards and Clubs

* Winner, Paytm Ideathon 2026: found where people get stuck in UPI apps and built working prototypes (https://upi-pulse-and-planner.lovable.app).
* Third prize, Scribble Pad Hackathon: built a JavaScript Othello game with a playable computer opponent (https://othello.vansh.runs-on.dev).
* Tech Member, GDG VIT Chennai, 2023-2025.

## Certifications

* AWS Certified Solutions Architect - Associate (SAA-C03)
* AWS Certified Cloud Practitioner (CLF-C02)
* AWS Certified AI Practitioner (AIF-C01)
* Microsoft Certified: Azure AI Apps and Agents Developer Associate
* Oracle OCI and Agentic AI Foundations Associate
* IBM Data Literacy

## Education

### Vellore Institute of Technology

* Location: Tamil Nadu, India
* Degree: B.Tech, Computer Science and Engineering (AI and Robotics)
* Duration: August 2023 - May 2027
