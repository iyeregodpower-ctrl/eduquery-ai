"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { EDUQUERY_AGENT_TASKS } from "@/lib/agent-workflow";

type AgentRole = "summarizer" | "quiz" | "tutor";
type FeedbackRating = "up" | "down";

type FeedbackEntry = {
  rating: FeedbackRating;
  agentRole: AgentRole;
  updatedAt: string;
};

type StudyCard = {
  title: string;
  summary: string;
  keyPoints: string[];
};

type GoldenTask = {
  id: string;
  title: string;
  expectedBehavior: string;
  targetAgent: AgentRole;
};

type BackendHealth = {
  status: string;
  service: string;
  model: string;
  configured: boolean;
  timestamp: string;
};

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_INPUT_CHARS = 4000;
const ALLOWED_EXTENSIONS = [".pdf", ".txt"];

const AGENTS: {
  id: AgentRole;
  label: string;
  badge: string;
  placeholder: string;
}[] = [
  {
    id: "summarizer",
    label: "Study Summarizer",
    badge: "📘 Summarizer Agent",
    placeholder: "Upload a PDF or ask for structured study cards...",
  },
  {
    id: "quiz",
    label: "Quiz Master",
    badge: "🎯 Quiz Master Agent",
    placeholder: "Ask me to quiz you on your uploaded PDF or topic...",
  },
  {
    id: "tutor",
    label: "Socratic Tutor",
    badge: "🧠 Socratic Tutor Agent",
    placeholder: "Ask me to break down a tough concept step-by-step...",
  },
];

const GOLDEN_TASKS: GoldenTask[] = [
  {
    id: "gt-summary",
    title: "Structured Study Card Generation",
    expectedBehavior:
      "Calls generateStudyCard with title, summary, and 3–5 key points + source footer.",
    targetAgent: "summarizer",
  },
  {
    id: "gt-quiz",
    title: "Active Recall Quiz Prompting",
    expectedBehavior:
      "Asks 1–3 focused questions and holds answers until the student responds.",
    targetAgent: "quiz",
  },
  {
    id: "gt-socratic",
    title: "Socratic Scaffolding & Guiding Question",
    expectedBehavior:
      "Explains step-by-step with analogies and ends with a guiding question.",
    targetAgent: "tutor",
  },
];

const FEEDBACK_STORAGE_KEY = "eduquery_eval_feedback_v1";
const GOLDEN_STORAGE_KEY = "eduquery_golden_checks_v1";

const initialMessages: UIMessage[] = [
  {
    id: "welcome-message",
    role: "assistant",
    parts: [
      {
        type: "text",
        text: "Welcome to EduQuery AI! Choose a specialist agent above, upload a study PDF, or ask a question to get started.",
      },
    ],
  },
];

const transport = new DefaultChatTransport({
  api: "/api/chat",
});

const StudyCardView = memo(function StudyCardView({ card }: { card: StudyCard }) {
  return (
    <div className="mt-1 w-full p-5 bg-blue-50 border-l-4 border-blue-600 rounded-r-xl shadow-sm text-left">
      <h4 className="font-bold text-blue-900 text-lg mb-2">
        📘 {card.title || "Study Card"}
      </h4>
      <p className="text-sm text-gray-700 mb-3 leading-relaxed">
        {card.summary}
      </p>
      {card.keyPoints?.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1.5">
          {card.keyPoints.map((point, i) => (
            <li key={i}>{point}</li>
          ))}
        </ul>
      )}
    </div>
  );
});

const LazyStudyCardView = dynamic(() => Promise.resolve(StudyCardView), {
  ssr: false,
  loading: () => (
    <div className="mt-1 w-full p-4 bg-blue-50/60 border-l-4 border-blue-300 rounded-r-xl text-xs text-blue-800">
      Loading study card component...
    </div>
  ),
});

type MessageItemProps = {
  msg: UIMessage;
  msgFeedback?: FeedbackEntry;
  agentBadge: string;
  latencyMs?: number;
  onFeedback: (messageId: string, rating: FeedbackRating) => void;
};

const MessageItem = memo(function MessageItem({
  msg,
  msgFeedback,
  agentBadge,
  latencyMs,
  onFeedback,
}: MessageItemProps) {
  const lastTextIndex = msg.parts.map((p) => p.type).lastIndexOf("text");

  return (
    <div
      className={`flex gap-4 ${msg.role === "user" ? "flex-row-reverse" : ""}`}
    >
      <div
        className={`flex-shrink-0 flex items-center justify-center w-8 h-8 rounded-full text-white font-bold text-sm ${
          msg.role === "user"
            ? "bg-blue-600"
            : "bg-gradient-to-br from-gray-700 to-gray-900"
        }`}
      >
        {msg.role === "user" ? "U" : "AI"}
      </div>

      <div
        className={`flex flex-col gap-2 max-w-[80%] ${
          msg.role === "user" ? "items-end" : "items-start"
        }`}
      >
        {msg.parts.map((part, idx) => {
          if (part.type === "file") {
            return (
              <div
                key={idx}
                className="text-xs bg-blue-700 text-white px-2.5 py-1 rounded-md flex items-center gap-1.5 shadow-sm"
              >
                📎 {part.filename || "Attached Study Document"}
              </div>
            );
          }

          if (part.type === "text") {
            if (!part.text) return null;
            const isLastTextPart = idx === lastTextIndex;

            return (
              <div
                key={idx}
                className={`px-4 py-3 shadow-sm ${
                  msg.role === "user"
                    ? "bg-blue-600 text-white rounded-2xl rounded-tr-sm"
                    : "bg-white border border-gray-100 text-gray-800 rounded-2xl rounded-tl-sm"
                }`}
              >
                <div className="text-[15px] leading-relaxed whitespace-pre-wrap">
                  {part.text}
                </div>

                {msg.role === "assistant" && isLastTextPart && (
                  <div className="mt-2.5 pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>🔍 Verified RAG Source</span>
                      <span className="font-medium text-blue-600/80">
                        {agentBadge}
                      </span>
                      {typeof latencyMs === "number" && (
                        <span className="text-gray-400">
                          • {(latencyMs / 1000).toFixed(2)}s
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onFeedback(msg.id, "up")}
                        title="Helpful response"
                        className={`px-1.5 py-0.5 rounded transition-colors ${
                          msgFeedback?.rating === "up"
                            ? "bg-emerald-100 text-emerald-800 font-semibold"
                            : "hover:bg-gray-100 text-gray-400"
                        }`}
                      >
                        👍
                      </button>
                      <button
                        type="button"
                        onClick={() => onFeedback(msg.id, "down")}
                        title="Needs improvement"
                        className={`px-1.5 py-0.5 rounded transition-colors ${
                          msgFeedback?.rating === "down"
                            ? "bg-red-100 text-red-800 font-semibold"
                            : "hover:bg-gray-100 text-gray-400"
                        }`}
                      >
                        👎
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          }

          if (part.type === "tool-generateStudyCard") {
            const toolPart = part as any;
            if (toolPart.state === "output-available") {
              return (
                <LazyStudyCardView
                  key={idx}
                  card={toolPart.output as StudyCard}
                />
              );
            }
            if (toolPart.state === "output-error") {
              return (
                <div
                  key={idx}
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                  Could not create the study card.
                </div>
              );
            }
            return (
              <div
                key={idx}
                className="rounded-xl border border-gray-100 bg-white px-4 py-3 text-sm text-gray-500 shadow-sm flex items-center gap-2"
              >
                <div className="w-3 h-3 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                Orchestrating specialist agent output...
              </div>
            );
          }

          return null;
        })}
      </div>
    </div>
  );
});

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const [activeAgent, setActiveAgent] = useState<AgentRole>("summarizer");
  const [showEvalPanel, setShowEvalPanel] = useState(false);
  const [showAgentSpecs, setShowAgentSpecs] = useState(false);
  const [backendHealth, setBackendHealth] = useState<BackendHealth | null>(
    null
  );
  const [guardrailNotice, setGuardrailNotice] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, FeedbackEntry>>(
    {}
  );
  const [checkedGoldenIds, setCheckedGoldenIds] = useState<string[]>([]);
  const [latencyByMsgId, setLatencyByMsgId] = useState<Record<string, number>>(
    {}
  );
  const [input, setInput] = useState("");
  const [files, setFiles] = useState<FileList | undefined>(undefined);
  const requestStartRef = useRef<number | null>(null);
  const measuredMsgIdsRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
    try {
      const savedFeedback = localStorage.getItem(FEEDBACK_STORAGE_KEY);
      if (savedFeedback) {
        setFeedbackMap(JSON.parse(savedFeedback));
      }
      const savedGolden = localStorage.getItem(GOLDEN_STORAGE_KEY);
      if (savedGolden) {
        setCheckedGoldenIds(JSON.parse(savedGolden));
      }
    } catch {
      // Ignore storage access errors in restricted environments
    }

    fetch("/api/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: BackendHealth | null) => {
        if (data) setBackendHealth(data);
      })
      .catch(() => {
        // Ignore network status probe failures
      });
  }, []);

  const persistFeedback = useCallback((next: Record<string, FeedbackEntry>) => {
    setFeedbackMap(next);
    try {
      localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleFeedback = useCallback(
    (messageId: string, rating: FeedbackRating) => {
      setFeedbackMap((prev) => {
        const existing = prev[messageId];
        const next = { ...prev };

        if (existing && existing.rating === rating) {
          delete next[messageId];
        } else {
          next[messageId] = {
            rating,
            agentRole: activeAgent,
            updatedAt: new Date().toISOString(),
          };
        }

        persistFeedback(next);
        return next;
      });
    },
    [activeAgent, persistFeedback]
  );

  const toggleGoldenTask = (taskId: string) => {
    setCheckedGoldenIds((prev) => {
      const next = prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId];
      try {
        localStorage.setItem(GOLDEN_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const resetTelemetry = () => {
    setFeedbackMap({});
    setCheckedGoldenIds([]);
    setLatencyByMsgId({});
    measuredMsgIdsRef.current.clear();
    try {
      localStorage.removeItem(FEEDBACK_STORAGE_KEY);
      localStorage.removeItem(GOLDEN_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const { messages, sendMessage, status, error } = useChat({
    id: "eduquery-chat",
    transport,
    messages: initialMessages,
  });

  const isLoading = status === "submitted" || status === "streaming";
  const hasFiles = !!files && files.length > 0;
  const currentAgentConfig = useMemo(
    () => AGENTS.find((a) => a.id === activeAgent) ?? AGENTS[0],
    [activeAgent]
  );

  useEffect(() => {
    if (!requestStartRef.current) return;
    const latestAssistant = [...messages]
      .reverse()
      .find(
        (m) =>
          m.role === "assistant" &&
          m.id !== "welcome-message" &&
          !measuredMsgIdsRef.current.has(m.id)
      );

    if (latestAssistant && status === "streaming") {
      const elapsed = Math.max(
        50,
        Math.round(performance.now() - requestStartRef.current)
      );
      measuredMsgIdsRef.current.add(latestAssistant.id);
      requestStartRef.current = null;
      setLatencyByMsgId((prev) => ({
        ...prev,
        [latestAssistant.id]: elapsed,
      }));
    }
  }, [messages, status]);

  const evalStats = useMemo(() => {
    const entries = Object.values(feedbackMap);
    const totalRatings = entries.length;
    const helpfulCount = entries.filter((f) => f.rating === "up").length;
    const helpfulRate =
      totalRatings > 0 ? Math.round((helpfulCount / totalRatings) * 100) : null;
    const latencies = Object.values(latencyByMsgId);
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : null;

    return { totalRatings, helpfulRate, avgLatencyMs };
  }, [feedbackMap, latencyByMsgId]);

  useEffect(() => {
    if (mounted) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, isLoading, mounted]);

  if (!mounted) {
    return null;
  }

  const clearFiles = () => {
    setFiles(undefined);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files;
    setGuardrailNotice(null);

    if (!selected || selected.length === 0) {
      setFiles(undefined);
      return;
    }

    for (let i = 0; i < selected.length; i += 1) {
      const file = selected[i];
      const lowerName = file.name.toLowerCase();
      const validExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

      if (!validExt) {
        setGuardrailNotice(
          `Blocked "${file.name}": only .pdf and .txt study files are allowed.`
        );
        if (fileInputRef.current) fileInputRef.current.value = "";
        setFiles(undefined);
        return;
      }

      if (file.size > MAX_FILE_BYTES) {
        setGuardrailNotice(
          `Blocked "${file.name}": file size exceeds the 10 MB guardrail limit.`
        );
        if (fileInputRef.current) fileInputRef.current.value = "";
        setFiles(undefined);
        return;
      }
    }

    setFiles(selected);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val.length > MAX_INPUT_CHARS) {
      setGuardrailNotice(
        `Input capped at ${MAX_INPUT_CHARS} characters for prompt safety.`
      );
      setInput(val.slice(0, MAX_INPUT_CHARS));
      return;
    }
    setInput(val);
  };

  const onSubmitWithFiles = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isLoading) return;
    const trimmed = input.trim();
    if (!trimmed && !hasFiles) return;

    if (trimmed.length > MAX_INPUT_CHARS) {
      setGuardrailNotice(
        `Prompt exceeds ${MAX_INPUT_CHARS} characters. Please shorten your message.`
      );
      return;
    }

    setGuardrailNotice(null);
    requestStartRef.current = performance.now();
    sendMessage(
      {
        text: trimmed || "Please analyze the attached document.",
        files,
      },
      {
        body: { agentRole: activeAgent },
      }
    );

    setInput("");
    clearFiles();
  };

  const lastMessage = messages[messages.length - 1];
  const showTyping = isLoading && lastMessage?.role === "user";

  return (
    <main className="flex flex-col h-screen bg-gray-50 text-gray-800 font-sans overflow-hidden">
      <header className="flex-shrink-0 flex flex-wrap items-center justify-between gap-3 bg-white border-b border-gray-200 px-6 py-3.5 shadow-sm z-10">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold tracking-tight text-gray-900">
            EduQuery <span className="text-blue-600">AI</span>
          </h1>
          <span
            title={
              backendHealth
                ? `Model: ${backendHealth.model} • API Key: ${backendHealth.configured ? "Ready" : "Missing"}`
                : "Checking full-stack API status..."
            }
            className="hidden sm:inline-flex text-xs font-medium px-2.5 py-0.5 bg-emerald-50 text-emerald-700 rounded-full border border-emerald-100 items-center gap-1.5"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
            {backendHealth
              ? `Full-Stack (${backendHealth.model})`
              : "Full-Stack Ready"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-full border border-gray-200">
            {AGENTS.map((agent) => {
              const isSelected = activeAgent === agent.id;
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => setActiveAgent(agent.id)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                    isSelected
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  {agent.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setShowAgentSpecs((prev) => !prev);
              setShowEvalPanel(false);
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all flex items-center gap-1.5 ${
              showAgentSpecs
                ? "bg-blue-900 text-white border-blue-900"
                : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
            }`}
          >
            <span>🤖 Agent Specs</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowEvalPanel((prev) => !prev);
              setShowAgentSpecs(false);
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all flex items-center gap-1.5 ${
              showEvalPanel
                ? "bg-gray-900 text-white border-gray-900"
                : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
            }`}
          >
            <span>📊 Eval Suite</span>
            <span className="px-1.5 py-0.2 bg-blue-100 text-blue-800 rounded-full text-[10px] font-semibold">
              {checkedGoldenIds.length}/{GOLDEN_TASKS.length}
            </span>
          </button>
        </div>
      </header>

      {showAgentSpecs && (
        <section className="flex-shrink-0 bg-blue-50/60 border-b border-blue-100 px-6 py-3.5">
          <div className="max-w-3xl mx-auto space-y-2.5">
            <div className="flex items-center justify-between text-xs text-blue-950">
              <span className="font-semibold">
                Coding Agent Workflow Specs (AGENTS.md + lib/agent-workflow.ts)
              </span>
              <span className="text-blue-700">Inspect • Edit • Verify</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {EDUQUERY_AGENT_TASKS.map((task) => (
                <div
                  key={task.id}
                  className="p-2.5 rounded-xl bg-white border border-blue-200/80 text-left space-y-1"
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-blue-600">
                    {task.phase}
                  </div>
                  <div className="text-xs font-bold text-gray-900">
                    {task.title}
                  </div>
                  <div className="text-[11px] text-gray-500">
                    Files: {task.scopeFiles.join(", ")}
                  </div>
                  <div className="text-[11px] font-mono text-gray-700 bg-gray-50 px-2 py-0.5 rounded">
                    {task.verificationCommand}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {showEvalPanel && (
        <section className="flex-shrink-0 bg-white border-b border-gray-200 px-6 py-3.5 shadow-inner">
          <div className="max-w-3xl mx-auto space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <span className="text-gray-500">Rated Responses: </span>
                  <strong className="text-gray-900">
                    {evalStats.totalRatings}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-500">Helpful Rate: </span>
                  <strong className="text-emerald-700">
                    {evalStats.helpfulRate !== null
                      ? `${evalStats.helpfulRate}%`
                      : "—"}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-500">Avg TTFT: </span>
                  <strong className="text-indigo-700">
                    {evalStats.avgLatencyMs !== null
                      ? `${(evalStats.avgLatencyMs / 1000).toFixed(2)}s`
                      : "—"}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-500">Golden Checks Passed: </span>
                  <strong className="text-blue-700">
                    {checkedGoldenIds.length}/{GOLDEN_TASKS.length}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                onClick={resetTelemetry}
                className="text-[11px] text-gray-500 hover:text-red-600 underline"
              >
                Reset Telemetry
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {GOLDEN_TASKS.map((task) => {
                const isChecked = checkedGoldenIds.includes(task.id);
                return (
                  <label
                    key={task.id}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all flex items-start gap-2.5 ${
                      isChecked
                        ? "bg-emerald-50/70 border-emerald-300"
                        : "bg-gray-50 border-gray-200 hover:border-blue-300"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleGoldenTask(task.id)}
                      className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-900 flex items-center justify-between gap-1">
                        <span className="truncate">{task.title}</span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">
                        {task.expectedBehavior}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <div className="flex-1 overflow-y-auto w-full scroll-smooth">
        <div className="max-w-3xl mx-auto p-4 md:p-6 space-y-6 pb-6">
          {messages.map((msg) => (
            <MessageItem
              key={msg.id}
              msg={msg}
              msgFeedback={feedbackMap[msg.id]}
              agentBadge={currentAgentConfig.badge}
              latencyMs={latencyByMsgId[msg.id]}
              onFeedback={handleFeedback}
            />
          ))}

          {showTyping && (
            <div className="flex gap-4">
              <div className="flex-shrink-0 flex items-center justify-center w-8 h-8 rounded-full bg-gradient-to-br from-gray-700 to-gray-900 text-white font-bold text-sm">
                AI
              </div>
              <div className="px-4 py-4 rounded-2xl bg-white border border-gray-100 shadow-sm rounded-tl-sm flex items-center gap-1.5">
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              Something went wrong. The AI may be busy, so please try again in a
              moment.
            </div>
          )}

          <div ref={messagesEndRef} className="h-2" />
        </div>
      </div>

      <div className="flex-shrink-0 w-full bg-gray-50 pt-2 pb-6 px-4 border-t border-gray-200/50">
        <div className="max-w-3xl mx-auto">
          {guardrailNotice && (
            <div className="mb-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-xl shadow-sm flex items-center justify-between text-xs text-amber-900">
              <span>🛡️ {guardrailNotice}</span>
              <button
                type="button"
                onClick={() => setGuardrailNotice(null)}
                className="text-amber-700 hover:text-amber-950 font-bold px-2"
              >
                ✕
              </button>
            </div>
          )}

          {hasFiles && (
            <div className="mb-2 px-4 py-2 bg-white border border-blue-200 rounded-xl shadow-sm flex items-center justify-between text-sm text-blue-800">
              <span className="flex items-center gap-2 truncate">
                📎 <strong>{files![0].name}</strong> queued for{" "}
                <strong>{currentAgentConfig.label}</strong>
              </span>
              <button
                type="button"
                onClick={clearFiles}
                className="text-gray-400 hover:text-red-600 font-bold px-2"
              >
                ✕
              </button>
            </div>
          )}

          <form
            onSubmit={onSubmitWithFiles}
            className="relative flex items-center shadow-lg bg-white rounded-full border border-gray-200 overflow-hidden focus-within:ring-2 focus-within:ring-blue-500/50 focus-within:border-blue-500 transition-all"
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".pdf,.txt"
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload Study Document (.pdf or .txt, max 10MB)"
              className="ml-3 p-2 text-gray-400 hover:text-blue-600 transition-colors rounded-full"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
                className="w-6 h-6"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m18.375 12.739-7.693 7.693a4.5 4.5 0 0 1-6.364-6.364l10.94-10.94A3 3 0 1 1 19.5 7.372L8.552 18.32m.009-.01-.01.01m5.699-9.941-7.81 7.81a1.5 1.5 0 0 0 2.112 2.13"
                />
              </svg>
            </button>

            <input
              type="text"
              value={input}
              onChange={handleInputChange}
              disabled={isLoading}
              placeholder={currentAgentConfig.placeholder}
              className="flex-1 px-4 py-4 outline-none text-[15px] bg-transparent disabled:opacity-50"
            />

            <button
              type="submit"
              disabled={(!input.trim() && !hasFiles) || isLoading}
              className="mr-2 p-2 w-10 h-10 bg-blue-600 text-white rounded-full hover:bg-blue-700 disabled:opacity-40 disabled:hover:bg-blue-600 transition-colors flex items-center justify-center"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="currentColor"
                className="w-5 h-5 ml-0.5"
              >
                <path d="M3.478 2.404a.75.75 0 0 0-.926.941l2.432 7.905H13.5a.75.75 0 0 1 0 1.5H4.984l-2.432 7.905a.75.75 0 0 0 .926.94 60.519 60.519 0 0 0 18.445-8.986.75.75 0 0 0 0-1.218A60.517 60.517 0 0 0 3.478 2.404Z" />
              </svg>
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}