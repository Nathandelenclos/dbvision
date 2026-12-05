import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import type { SessionVariables } from "../../auth/auth.ts";
import {
	answerChat,
	type ChatDeps,
} from "../application/commands/answer-chat.ts";

const requestSchema = z.strictObject({
	message: z.string().max(8_000).trim().min(1),
});

export function chatRoutes(deps: ChatDeps<Response>) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof HTTPException && error.status === 400)
				return c.json({ error: "Invalid chat request" }, 400);
			console.error("Chat request failed", {
				errorClass: error.constructor.name,
			});
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.post(
			"/:id/chat",
			bodyLimit({
				// A character can take six bytes when escaped in JSON.
				maxSize: 49_152,
				onError: (c) => c.json({ error: "Request body too large" }, 413),
			}),
			validator("json", (input, c) => {
				const parsed = requestSchema.safeParse(input);
				return parsed.success
					? parsed.data
					: c.json({ error: "Invalid chat request" }, 400);
			}),
			async (c) => {
				const result = await answerChat(deps, {
					message: c.req.valid("json").message,
					userId: c.get("user").id,
					connectionId: c.req.param("id"),
					signal: c.req.raw.signal,
				});
				if (!("error" in result)) return result.reply;
				if (result.error === "connection-not-found")
					return c.json({ error: "Connection not found" }, 404);
				return c.json(result, 409);
			},
		);
}
