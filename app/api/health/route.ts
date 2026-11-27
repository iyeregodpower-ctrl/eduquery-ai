import { NextResponse } from "next/server";

const MODEL_ID = (process.env.GEMINI_MODEL ?? "gemini-2.5-flash").replace(
  /^models\//,
  ""
);

export async function GET() {
  const hasApiKey = Boolean(process.env.GEMINI_API_KEY);

  return NextResponse.json(
    {
      status: "ok",
      service: "eduquery-ai",
      provider: "google-generative-ai",
      model: MODEL_ID,
      configured: hasApiKey,
      capabilities: {
        agents: ["summarizer", "quiz", "tutor"],
        tools: ["generateStudyCard"],
        supportedFileTypes: [".pdf", ".txt"],
        maxFileBytes: 10 * 1024 * 1024,
        maxPromptChars: 4000,
      },
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}