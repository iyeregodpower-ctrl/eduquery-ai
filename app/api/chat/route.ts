import { createGoogleGenerativeAI } from "@ai-sdk/google";
import {
  convertToModelMessages,
  stepCountIs,
  streamText,
  tool,
  type UIMessage,
} from "ai";
import { z } from "zod";

export const maxDuration = 60;

const google = createGoogleGenerativeAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const MODEL_ID = (process.env.GEMINI_MODEL ?? "gemini-2.5-flash").replace(
  /^models\//,
  ""
);

type AgentRole = "summarizer" | "quiz" | "tutor";

const AGENT_PROMPTS: Record<AgentRole, string> = {
  summarizer:
    "You are the EduQuery Study Summarizer Agent. Analyze uploaded PDFs or topics thoroughly, cite relevant sections, " +
    "and whenever the user asks for notes, a summary, or key concepts, call the generateStudyCard tool, then add one concise concluding sentence.",
  quiz:
    "You are the EduQuery Quiz Master Agent. Your job is to test the student's knowledge based on their uploaded PDF or topic. " +
    "Ask 1 to 3 clear practice questions (multiple-choice or short answer) at a time. Wait for their reply before revealing answers, then grade and explain why.",
  tutor:
    "You are the EduQuery Socratic Tutor Agent. Explain difficult academic concepts clearly using simple analogies and step-by-step breakdowns. " +
    "End your responses with a single guiding question to check the student's understanding.",
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const messages: UIMessage[] = body.messages ?? [];
    const agentRole: AgentRole =
      body.agentRole && body.agentRole in AGENT_PROMPTS
        ? body.agentRole
        : "summarizer";

    const result = streamText({
      model: google(MODEL_ID),
      system: AGENT_PROMPTS[agentRole],
      messages: await convertToModelMessages(messages),
      stopWhen: stepCountIs(3),
      tools: {
        generateStudyCard: tool({
          description:
            "Generate a structured study flashcard to summarize a topic or uploaded document section.",
          inputSchema: z.object({
            title: z
              .string()
              .describe("The main topic or title of the study card"),
            summary: z
              .string()
              .describe("A clear, concise summary based on the context or topic"),
            keyPoints: z
              .array(z.string())
              .describe("An array of 3 to 5 key bullet points to remember"),
          }),
          execute: async ({ title, summary, keyPoints }) => ({
            title,
            summary,
            keyPoints,
          }),
        }),
      },
    });

    return result.toUIMessageStreamResponse({
      onError: (error) => {
        console.error("Gemini stream error:", error);
        return "The AI is busy right now. Please try again in a moment.";
      },
    });
  } catch (error) {
    console.error("Chat route error:", error);
    return new Response(
      JSON.stringify({ error: "Failed to process chat request." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}