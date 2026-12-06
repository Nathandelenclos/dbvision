import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { Markdown } from "./Markdown.tsx";

afterEach(cleanup);

function html(text: string) {
	return render(<Markdown text={text} />).container;
}

it("renders paragraphs, line breaks, emphasis and inline code", () => {
	const root = html(
		"First line\nsecond line\n\nA **bold**, *italic* and `code`.",
	);
	const paragraphs = root.querySelectorAll("p");
	expect(paragraphs).toHaveLength(2);
	expect(paragraphs[0]?.querySelectorAll("br")).toHaveLength(1);
	expect(paragraphs[0]?.textContent).toBe("First linesecond line");
	expect(paragraphs[1]?.querySelector("strong")?.textContent).toBe("bold");
	expect(paragraphs[1]?.querySelector("em")?.textContent).toBe("italic");
	expect(paragraphs[1]?.querySelector("code")?.textContent).toBe("code");
});

it("renders nested emphasis inside bold text and keeps code literal", () => {
	const root = html("**a *b* c** and `**not bold**`");
	expect(root.querySelector("strong em")?.textContent).toBe("b");
	expect(root.querySelector("code")?.textContent).toBe("**not bold**");
	expect(root.querySelectorAll("strong")).toHaveLength(1);
});

it("renders bullet and numbered lists, and starts a new list when the kind changes", () => {
	const root = html("- one\n- two **x**\n\n1. first\n2. second\n- back");
	const lists = root.querySelectorAll("ul, ol");
	expect([...lists].map((list) => list.tagName)).toEqual(["UL", "OL", "UL"]);
	expect(lists[0]?.querySelectorAll("li")).toHaveLength(2);
	expect(lists[0]?.querySelector("strong")?.textContent).toBe("x");
	expect(lists[1]?.querySelectorAll("li")).toHaveLength(2);
});

it("renders fenced code verbatim, including an unclosed fence while streaming", () => {
	const closed = html("Before\n```sql\nselect *\n  from orders\n```\nAfter");
	expect(closed.querySelector("pre code")?.textContent).toBe(
		"select *\n  from orders",
	);
	expect(closed.querySelectorAll("p")).toHaveLength(2);
	cleanup();
	const open = html("```\nselect 1");
	expect(open.querySelector("pre code")?.textContent).toBe("select 1");
});

it("renders headings as strong text without adding heading levels", () => {
	const root = html("## Result\nDone");
	expect(root.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
	expect(root.querySelector("p.font-semibold")?.textContent).toBe("Result");
});

it("renders http and https links with a safe rel and nothing else as a link", () => {
	const root = html(
		"[docs](https://example.com/a?b=1) [plain](http://example.com)",
	);
	const links = root.querySelectorAll("a");
	expect(links).toHaveLength(2);
	for (const link of links) {
		expect(link.rel).toBe("noreferrer noopener");
		expect(link.target).toBe("_blank");
	}
	expect(links[0]?.getAttribute("href")).toBe("https://example.com/a?b=1");
});

it.each([
	"[x](javascript:alert(1))",
	"[x](JaVaScRiPt:alert(1))",
	"[x](  javascript:alert(1))",
	"[x](data:text/html;base64,PHNjcmlwdD4=)",
	"[x](vbscript:msgbox(1))",
	"[x](//evil.example/path)",
	"[x](/relative)",
	"[x](file:///etc/passwd)",
	"[x](javascript&#58;example)",
	"[x](javascript%3Aexample)",
	"[x](java\tscript:example)",
	"[x](https:example.com)",
	"[x](https:\\example.com)",
	"[x](https://example.com\\path)",
])("never turns %s into a link", (text) => {
	const root = html(text);
	expect(root.querySelector("a")).toBeNull();
	expect(root.querySelector("[href]")).toBeNull();
	expect(root.textContent).toContain("x");
});

it("shows HTML as text and never creates elements from it", () => {
	const root = html(
		'<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n**<b>x</b>**\n\n[<i>y</i>](https://example.com)',
	);
	expect(root.querySelector("script, img, i")).toBeNull();
	expect(root.querySelector("b")).toBeNull();
	expect(root.textContent).toContain("<script>alert(1)</script>");
	expect(root.textContent).toContain('<img src=x onerror="alert(1)">');
	expect(root.querySelector("strong")?.textContent).toBe("<b>x</b>");
	expect(root.querySelector("a")?.textContent).toBe("<i>y</i>");
});

it("does not decode HTML entities", () => {
	const root = html("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &#60;b&#62;");
	expect(root.querySelector("script, b")).toBeNull();
	expect(root.textContent).toBe(
		"&lt;script&gt;alert(1)&lt;/script&gt; &amp; &#60;b&#62;",
	);
});

it("keeps quotes in link text and targets from breaking out of attributes", () => {
	const root = html('[a"onmouseover="x](https://example.com/"onmouseover="x)');
	const link = root.querySelector("a");
	expect(link?.getAttributeNames().sort()).toEqual([
		"class",
		"href",
		"rel",
		"target",
	]);
});

it("leaves unmatched markers as text", () => {
	const root = html("2 * 3 * 4, **open, `tick, [no](link and a_b_c");
	expect(root.querySelector("strong, em, code, a")).toBeNull();
	expect(root.textContent).toBe(
		"2 * 3 * 4, **open, `tick, [no](link and a_b_c",
	);
});

it("keeps a safe link after an unfinished link on the same line", () => {
	const root = html(
		"[unfinished](https://example.com/[docs](https://docs.example.com)",
	);
	expect(root.querySelector("a")?.textContent).toBe("docs");
	expect(root.querySelector("a")?.getAttribute("href")).toBe(
		"https://docs.example.com",
	);
});

it("renders line breaks in a long paragraph without a variadic call", () => {
	const text = `${"word\n".repeat(75_000)}**end**`;
	const markup = renderToStaticMarkup(<Markdown text={text} />);
	expect(markup).toContain("word<br/>");
	expect(markup).toContain(">end</strong>");
});

it("handles long hostile input in linear time", () => {
	const started = performance.now();
	html(`${"[".repeat(20_000)}${"*".repeat(20_000)}${"`".repeat(20_000)}`);
	html(`${"**a ".repeat(5_000)}${"[x](y ".repeat(5_000)}`);
	expect(performance.now() - started).toBeLessThan(2_000);
});
