import { hc } from "hono/client";
import type { AppType } from "../server/app.ts";
import { RequestError } from "./lib/request-error.ts";

export const api = hc<AppType>("/");

export function requireOk(
	response: Pick<Response, "ok" | "status">,
	message: string,
) {
	if (!response.ok) throw new RequestError(message, response.status);
}
