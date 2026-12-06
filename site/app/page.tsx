import Link from "next/link";
import {
  Bot,
  Code2,
  FlaskConical,
  GitBranch,
  Plug,
  ShieldCheck,
  Table2,
  Terminal,
} from "lucide-react";
import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { UiPreview } from "../components/ui-preview";
import { navigation } from "../lib/navigation";
import { installCommand, releases, repository, siteUrl } from "../lib/project";
import { JsonLd, pageMetadata } from "../lib/seo";

export const metadata = pageMetadata(
  "/",
  "Self-hosted database explorer with MCP and built-in AI",
  "Explore any database from your browser: schema, data, SQL, ER diagrams, an MCP server with OAuth 2.1, and built-in AI features with your own LLM key.",
);

const software = {
  "@context": "https://schema.org",
  "@type": "SoftwareSourceCode",
  name: "DBVision",
  description: metadata.description,
  url: `${siteUrl}/`,
  codeRepository: repository,
  license: `${repository}/blob/main/LICENSE`,
  author: {
    "@type": "Person",
    name: "Nathan Delenclos",
    url: "https://github.com/Nathandelenclos",
  },
};

const website = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: software.name,
  url: software.url,
};

const features = [
  {
    title: "Explorer & Data Grid",
    summary: "Browse schemas, tables, views, columns, indexes, and foreign keys with a virtualized data grid.",
    href: "/docs/explorer-and-data/",
    icon: Table2,
  },
  {
    title: "SQL Editor & History",
    summary: "Write and run read-only SQL queries in CodeMirror 6 with an audited execution history.",
    href: "/docs/sql-editor/",
    icon: Code2,
  },
  {
    title: "ER Diagram",
    summary: "Inspect table relationships on an interactive schema diagram laid out with React Flow and ELK.js.",
    href: "/docs/diagram/",
    icon: GitBranch,
  },
  {
    title: "Built-in AI",
    summary: "Chat with your schema, generate SQL from natural language, and render ECharts using your own LLM key.",
    href: "/docs/chat-and-ai-keys/",
    icon: Bot,
  },
  {
    title: "MCP Server",
    summary: "Connect Claude Code or Codex over Streamable HTTP with OAuth 2.1, consent, and per-client grants.",
    href: "/docs/mcp/",
    icon: Plug,
  },
];

export default function HomePage() {
  return (
    <HomeLayout {...navigation}>
      <JsonLd data={software} />
      <JsonLd data={website} />
      <div className="landing">
        <section className="hero" aria-labelledby="home-title">
          <div className="landing-wrap hero-layout">
            <div>
              <h1 id="home-title">Explore any database from your browser</h1>
              <p className="hero-intro">
                DBVision is a self-hosted database explorer. Inspect schemas, browse data, run read-only SQL, connect
                AI clients through an MCP server with OAuth 2.1, and use built-in AI features with your own LLM key.
              </p>
              <div className="hero-actions">
                <Link className="primary-action" href="/docs/install/">Get started</Link>
                <Link className="secondary-action" href="/docs/">Read the docs</Link>
              </div>
              <CodeBlock
                className="install-command"
                title="Run with Docker"
                icon={<Terminal size={16} aria-hidden="true" />}
              >
                <Pre><code>{installCommand}</code></Pre>
              </CodeBlock>
              <Link className="install-alternatives" href="/docs/install/#docker-compose">
                Docker Compose and Cosign signature verification
              </Link>
            </div>
            <UiPreview />
          </div>
        </section>

        <section className="landing-wrap integrations" aria-labelledby="engines-title">
          <h2 id="engines-title">Supported database engines</h2>
          <ul>
            <li>PostgreSQL</li>
            <li>MySQL</li>
            <li>SQL Server</li>
            <li>SQLite</li>
          </ul>
          <Link href="/docs/first-run/">Connect your first database</Link>
        </section>

        <section className="landing-wrap views" aria-labelledby="features-title">
          <h2 id="features-title">Schema, SQL, diagrams, AI, and MCP</h2>
          <div className="view-grid">
            {features.map(({ title, summary, href, icon: Icon }) => (
              <article className="view" key={title}>
                <Icon className="view-icon" size={25} aria-hidden="true" />
                <h3><Link href={href}>{title}</Link></h3>
                <p>{summary}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-wrap demo-wrap" aria-labelledby="demo-title">
          <div className="demo-panel">
            <FlaskConical size={28} aria-hidden="true" />
            <div>
              <span className="demo-tag">Read-only SQL</span>
              <h2 id="demo-title">Try DBVision</h2>
              <p>
                <a href="https://demo.dbvision.delenclosnathan.fr">Open the public demo</a> and sign in with email{" "}
                <code>demo@dbvision.delenclosnathan.fr</code> and password <code>dbvision-demo</code>.
              </p>
              <p>
                The demo signs everyone out at the top of each hour (UTC). See the{" "}
                <Link href="/docs/#try-the-public-demo">demo features and limits</Link>.
              </p>
            </div>
          </div>
        </section>

        <section className="landing-wrap privacy-wrap" aria-labelledby="security-title">
          <div className="privacy-panel">
            <ShieldCheck size={30} aria-hidden="true" />
            <div>
              <h2 id="security-title">Read-only queries, encrypted secrets, and per-connection AI modes.</h2>
              <p>
                DBVision enforces read-only database access, encrypts stored connection passwords and LLM keys with
                AES-256-GCM, and lets each connection restrict AI and MCP tools to schema only, sample rows, or query
                results.
              </p>
              <Link href="/docs/security/">Read the security model</Link>
            </div>
          </div>
        </section>
      </div>

      <footer className="site-footer">
        <div className="landing-wrap">
          <span>DBVision</span>
          <nav aria-label="Project resources">
            <Link href="/docs/">Documentation</Link>
            <a href={releases}>Releases</a>
            <a href={repository}>GitHub</a>
            <a href={`${repository}/blob/main/LICENSE`}>Apache-2.0 license</a>
          </nav>
        </div>
      </footer>
    </HomeLayout>
  );
}
