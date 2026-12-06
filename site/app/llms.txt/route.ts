import { publishedPath, siteUrl } from "../../lib/project";
import { source } from "../../lib/source";

export const dynamic = "force-static";

export function GET() {
  const pages = source.getPages().map(({ data, url }) => {
    const title = data.title.replace(/[\\[\]]/g, "\\$&");
    return `- [${title}](${siteUrl}${publishedPath(url)}): ${data.description?.replace(/\s+/g, " ").trim() ?? ""}`;
  });
  const index = [
    "# DBVision",
    "",
    "> Apache-2.0 self-hosted database explorer for PostgreSQL, MySQL, SQL Server, and SQLite, with an MCP server (OAuth 2.1) and built-in AI features using your own LLM key.",
    "",
    "## Documentation",
    "",
    ...pages,
    "",
  ].join("\n");

  return new Response(index, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
