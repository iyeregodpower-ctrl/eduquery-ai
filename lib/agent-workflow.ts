export type AgentTaskSpec = {
  id: string;
  phase: string;
  title: string;
  scopeFiles: string[];
  acceptanceCriteria: string[];
  verificationCommand: string;
};

export const EDUQUERY_AGENT_TASKS: AgentTaskSpec[] = [
  {
    id: "agent-task-rag-citations",
    phase: "Phase 3",
    title: "PDF Attachment & Source Citation Traceability",
    scopeFiles: ["app/api/chat/route.ts", "app/page.tsx"],
    acceptanceCriteria: [
      "Accepts .pdf and .txt files via AI SDK v5 sendMessage",
      "Renders structured generateStudyCard outputs and RAG source attribution",
    ],
    verificationCommand: "npm run lint",
  },
  {
    id: "agent-task-multi-agent",
    phase: "Phase 3 / 5",
    title: "Multi-Agent Personas & Evaluation Telemetry",
    scopeFiles: ["app/api/chat/route.ts", "app/page.tsx"],
    acceptanceCriteria: [
      "Routes requests across Study Summarizer, Quiz Master, and Socratic Tutor",
      "Persists response ratings, golden task checks, and TTFT latency",
    ],
    verificationCommand: "npm run build",
  },
  {
    id: "agent-task-guardrails-perf",
    phase: "Phase 6 / 8",
    title: "Guardrails, Lazy Loading & Agent Spec",
    scopeFiles: ["AGENTS.md", "lib/agent-workflow.ts", "app/page.tsx"],
    acceptanceCriteria: [
      "Blocks invalid file types/sizes and caps prompt length on client & server",
      "Memoizes chat items, lazy-loads study cards, and documents agent rules",
    ],
    verificationCommand: "npm run build",
  },
];