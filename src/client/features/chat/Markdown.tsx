import type { ReactNode } from "react";
import { CodeBlock } from "./CodeBlock.tsx";

/**
 * A small Markdown renderer for assistant answers. It builds React elements
 * from text only: no HTML is parsed or injected, links are limited to http(s),
 * and anything it does not know stays plain text.
 */

type Block =
	| { kind: "paragraph"; line: number; text: string }
	| { kind: "heading"; line: number; text: string }
	| { kind: "code"; line: number; text: string }
	| { kind: "list"; line: number; ordered: boolean; items: string[] };

const fence = /^\s{0,3}```/;
const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*$/;
const bullet = /^\s{0,3}[-*+]\s+(.*)$/;
const numbered = /^\s{0,3}\d{1,9}[.)]\s+(.*)$/;

function parseBlocks(source: string): Block[] {
	const lines = source.replace(/\r\n?/g, "\n").split("\n");
	const blocks: Block[] = [];
	let paragraph: { line: number; lines: string[] } | undefined;
	const endParagraph = () => {
		if (paragraph)
			blocks.push({
				kind: "paragraph",
				line: paragraph.line,
				text: paragraph.lines.join("\n"),
			});
		paragraph = undefined;
	};

	for (let index = 0; index < lines.length; index++) {
		const line = lines[index] ?? "";
		if (fence.test(line)) {
			endParagraph();
			const code: string[] = [];
			const start = index;
			index++;
			while (index < lines.length && !fence.test(lines[index] ?? ""))
				code.push(lines[index++] ?? "");
			blocks.push({ kind: "code", line: start, text: code.join("\n") });
			continue;
		}
		const title = heading.exec(line)?.[1];
		if (title !== undefined) {
			endParagraph();
			blocks.push({ kind: "heading", line: index, text: title });
			continue;
		}
		const item = bullet.exec(line) ?? numbered.exec(line);
		if (item) {
			endParagraph();
			const ordered = !bullet.test(line);
			const previous = blocks.at(-1);
			if (previous?.kind === "list" && previous.ordered === ordered)
				previous.items.push(item[1] ?? "");
			else
				blocks.push({
					kind: "list",
					line: index,
					ordered,
					items: [item[1] ?? ""],
				});
			continue;
		}
		if (!line.trim()) {
			endParagraph();
			continue;
		}
		if (paragraph) paragraph.lines.push(line);
		else paragraph = { line: index, lines: [line] };
	}
	endParagraph();
	return blocks;
}

// Each alternative stops at the next delimiter or line end, so scanning stays
// near-linear on hostile input.
const inlinePattern =
	/`([^`]+)`|\*\*(.+?)\*\*|\*([^*\s][^*]*)\*|\[([^[\]]+)\]\(([^)\s]+)\)/;

function safeHref(value: string) {
	try {
		const url = new URL(value);
		return url.protocol === "https:" || url.protocol === "http:"
			? value
			: undefined;
	} catch {
		return undefined;
	}
}

function lineBreaks(text: string, offset: number): ReactNode[] {
	const nodes: ReactNode[] = [];
	let position = offset;
	text.split("\n").forEach((part, index) => {
		if (index > 0) nodes.push(<br key={`br-${position - 1}`} />);
		if (part) nodes.push(part);
		position += part.length + 1;
	});
	return nodes;
}

function renderInline(text: string, offset = 0): ReactNode[] {
	const nodes: ReactNode[] = [];
	let rest = text;
	let position = offset;
	while (rest) {
		const match = inlinePattern.exec(rest);
		if (!match) break;
		const [, code, bold, italic, label, target] = match;
		if (match.index > 0)
			nodes.push(...lineBreaks(rest.slice(0, match.index), position));
		const key = position + match.index;
		const inner = position + match.index;
		if (code !== undefined) {
			nodes.push(
				<code
					key={key}
					className="rounded-xs bg-muted px-1 font-mono text-ui-sm wrap-anywhere"
				>
					{code}
				</code>,
			);
		} else if (bold !== undefined) {
			nodes.push(
				<strong key={key} className="font-semibold">
					{renderInline(bold, inner + 2)}
				</strong>,
			);
		} else if (italic !== undefined) {
			nodes.push(<em key={key}>{renderInline(italic, inner + 1)}</em>);
		} else if (label !== undefined && target !== undefined) {
			const href = safeHref(target);
			nodes.push(
				href ? (
					<a
						key={key}
						href={href}
						target="_blank"
						rel="noreferrer noopener"
						className="text-link underline underline-offset-2 wrap-anywhere"
					>
						{renderInline(label, inner + 1)}
					</a>
				) : (
					label
				),
			);
		}
		const length = match.index + match[0].length;
		rest = rest.slice(length);
		position += length;
	}
	if (rest) nodes.push(...lineBreaks(rest, position));
	return nodes;
}

export function Markdown({ text }: { text: string }) {
	return (
		<div className="min-w-0 max-w-[74ch] space-y-2 text-reading leading-relaxed break-words">
			{parseBlocks(text).map((block) => {
				switch (block.kind) {
					case "code":
						return <CodeBlock key={block.line}>{block.text}</CodeBlock>;
					case "heading":
						return (
							<p key={block.line} className="font-semibold">
								{renderInline(block.text)}
							</p>
						);
					case "list": {
						const List = block.ordered ? "ol" : "ul";
						return (
							<List
								key={block.line}
								className={
									block.ordered
										? "list-decimal space-y-1 pl-6"
										: "list-disc space-y-1 pl-6"
								}
							>
								{block.items.map((item, index) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: List items have no identity and the list is rebuilt from the text.
									<li key={index}>{renderInline(item)}</li>
								))}
							</List>
						);
					}
					default:
						return <p key={block.line}>{renderInline(block.text)}</p>;
				}
			})}
		</div>
	);
}
