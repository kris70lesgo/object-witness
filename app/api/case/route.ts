import OpenAI from "openai";
import { casePrompt, parseCase } from "../../../lib/case";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!process.env.OPENAI_API_KEY) {
    return Response.json({ error: "Photo cases need OPENAI_API_KEY in .env.local. The sample case is ready to play." }, { status: 503 });
  }

  try {
    const photo = (await request.formData()).get("photo");
    if (!(photo instanceof File) || !["image/jpeg", "image/png", "image/webp"].includes(photo.type) || photo.size > 5_000_000) {
      return Response.json({ error: "Choose a JPEG, PNG, or WebP photo under 5 MB." }, { status: 400 });
    }

    const client = new OpenAI({ timeout: 35_000, maxRetries: 0 });
    const photoUrl = `data:${photo.type};base64,${Buffer.from(await photo.arrayBuffer()).toString("base64")}`;
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      instructions: casePrompt,
      input: [{
        role: "user",
        content: [
          { type: "input_text", text: "Make the objects in this room into a new mystery." },
          { type: "input_image", image_url: photoUrl, detail: "low" },
        ],
      }],
      max_output_tokens: 1300,
      store: false,
    });

    return Response.json({ mystery: parseCase(response.output_text) });
  } catch (error) {
    console.error("Photo case generation failed", error instanceof Error ? error.message : "Unknown error");
    return Response.json({ error: "Could not generate a valid case. Try another photo or play the sample case." }, { status: 502 });
  }
}
