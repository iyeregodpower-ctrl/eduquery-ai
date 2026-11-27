# AGENTS.md — EduQuery AI

## Project Overview
EduQuery AI is an EdTech study assistant built with Next.js App Router, TypeScript, Tailwind CSS, Zod, and the Vercel AI SDK (`ai` / `@ai-sdk/google`) using Gemini.

## Key Files
- `app/api/chat/route.ts`: Streaming chat endpoint with Zod `generateStudyCard` tool, role-based prompts (`summarizer`, `quiz`, `tutor`), bounded context window, and input/payload guardrails.
- `app/page.tsx`: Main chat UI with fixed `useChat` ID (`"eduquery-chat"`), PDF/TXT upload handling, agent role switcher, Eval Suite telemetry, file/input guardrails, memoized messages, and lazy-loaded study cards.
- `lib/agent-workflow.ts`: Structured frontend coding-agent task definitions and verification checklists.

## Engineering Rules for Coding Agents
1. Inspect relevant files and types before editing; keep changes scoped to the requested task.
2. Preserve Vercel AI SDK v5 patterns (`DefaultChatTransport`, `sendMessage`, UIMessage parts, `toUIMessageStreamResponse`).
3. Maintain strict TypeScript types, client/server hydration safety, and non-overlapping Flexbox viewport layout.
4. Enforce file type (`.pdf`, `.txt`), file size (`<= 10MB`), and prompt length (`<= 4000` chars) guardrails.
5. Run type/lint/build verification and check runtime behavior before finishing.