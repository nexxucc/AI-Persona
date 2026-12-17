# Vansh Jain

## Contact

* Phone: +91 9108218530
* Email: [vanshatarch@gmail.com](mailto:vanshatarch@gmail.com)
* LinkedIn: https://www.linkedin.com/in/vanshjain05
* GitHub: https://github.com/nexxucc
* Portfolio: https://vansh.runs-on.dev
* Location: Bangalore, India

## Experience

### NoQuant Labs — AI Engineer

* Duration: August 2026 - December 2026
* Built an NLP-based screener for 14 financial instruments and a backtesting suite where AWS Bedrock models turn natural-language trading strategies into rules, so users can test ideas without writing code.
* Ran 60+ strategies over 20+ years of market data in AWS S3 as parallel Kubernetes Jobs and compared performance metrics, cutting latency and cost with prompt caching and token budgeting. Shipped in agile iterations with code review.

### Fluno — Founding Engineer

* Location: Remote
* Duration: May 2026 - July 2026
* Triaged reliability issues in LangGraph conversational workflows, evaluating multi-turn behaviour across 10 scenarios with logs and state-transition analysis to find 3+ failures: routing errors, hallucinated slot values and fallbacks.
* Fixed each issue and re-ran the scenarios as regression checks to confirm the fix, working in agile iterations.

### Integra Global Solutions — ML Development Intern

* Location: Remote
* Duration: June 2025 - July 2025
* Built a React Native app with OCR extraction and human review for a booking, check-in/out and billing workflow, cutting manual entry from about 8 to under 2 fields with roughly 3x fewer corrections.
* Resolved unreliable Firebase sync with offline caching, cutting failures from 30+ to under 5 per week. Shipped iterative releases with Git, acting on bug reports.

## Projects

### BargeSense — Hinglish Barge-in Detection

* Technologies: Python, PyTorch, torchaudio, WhisperX, Silero VAD, Gradio
* Repository: https://github.com/nexxucc/bargesense
* Live demo: https://bargesense.vansh.runs-on.dev
* Voice agents stop at any caller sound. Trained a lightweight CNN on log-mel features that labels caller audio during agent speech as a backchannel ("haan", "hmm"), so the agent continues, or an interruption ("nahi, ruko"), so it yields.
* Trained on clips from open Hindi and Hinglish speech datasets, simulating calls with 8 kHz resampling and noise.
* Benchmarked against Silero VAD on false-stop rate, missed-interruption rate and latency.

### Tacit — Voice Knowledge Versioning

* Technologies: Python, FastAPI, PostgreSQL, Docker, GitHub Actions, vLLM
* Repository: https://github.com/nexxucc/Tacit
* Live demo: https://tacit.vansh.runs-on.dev
* Built a system that turns maintainers' spoken explanations into reviewed knowledge linked to Git commits, using Prisma transcription and a self-hosted 30B model on vLLM, retrievable via CLI and MCP with immutable revisions.
* Verified it with 837 pytest tests, including PostgreSQL integration and adversarial suites, in a GitHub Actions CI pipeline with Ruff and strict mypy, plus LLM-as-judge evaluation of 30 held-out scenarios.

### AI Persona — Voice and Chat Interview Agent

* Technologies: TypeScript, Cloudflare Workers, D1, Vectorize, Gemini
* Repository: https://github.com/nexxucc/AI-Persona
* Live demo: https://ai-persona.vansh.runs-on.dev
* Deployed a full-stack voice and chat agent that answers from a knowledge base with keyword and semantic retrieval and schedules interviews through Google Calendar tool calls.

### Pramaan — UPI Dispute Resolution (Razorpay AI Buildathon)

* Technologies: Python, FastAPI, LangGraph, scikit-learn, SHAP
* Repository: https://github.com/nexxucc/Pramaan
* Live API: https://pramaan.vansh.runs-on.dev/docs
* Built a seven-stage workflow that decides UPI disputes from transaction and delivery evidence, routing each case to automatic resolution, human review or more evidence, with calibrated 0.91 ROC-AUC scoring and SHAP explanations.
* Controlled LLM risk by quarantining untrusted free text behind a typed schema against prompt injection, validating every LLM citation against real evidence, and keeping an audit trail with human approval for risky cases.

## Technical Skills

* Languages: Java, Python, C++, SQL, TypeScript, JavaScript, Bash
* Software Engineering: Full software lifecycle, OOP, unit and integration testing, PyTest, REST APIs, Git branching and pull requests, code review, Agile, JIRA
* CI/CD and Cloud: GitHub Actions, Docker, Kubernetes, Terraform, AWS Lambda, ECS, S3, RDS, Bedrock, CloudWatch, Azure, Linux/Unix
* Frameworks and Databases: FastAPI, React, Next.js, Node.js, PostgreSQL, MongoDB, SQLite, Firebase
* Speech and Audio: torchaudio, WhisperX, Silero VAD, log-mel features, speech-to-text, voice agents
* AI/ML: scikit-learn, PyTorch, SHAP, LangChain, LangGraph, RAG, LLM evaluation, prompt injection mitigation
* Data and Tools: pandas, NumPy, Excel, Power BI, Git, GitHub
* CS Fundamentals: Data Structures and Algorithms, Operating Systems, DBMS, Computer Networks

## Achievements

* Paytm Ideathon 2026 — Winner; identified UPI app friction points and built working prototypes (https://upi-pulse-and-planner.lovable.app).
* Open Source — Merged PR #38 to mandi-rows: market-state validator with 57 mappings and a mismatch flag (https://github.com/agam1000/mandi-rows/commit/c3d0c9f93f6c8138e6239be197833e20322d8708).
* Scribble Pad Hackathon — Third prize; built a JavaScript Othello game with a playable computer opponent (https://othello.vansh.runs-on.dev).
* Tech Member, GDG VIT Chennai, 2023-2025.
* Member, Projects Department, Robotics Club, 2024-2026.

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
