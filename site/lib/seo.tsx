import type { Metadata } from "next";

const shareImage = {
  url: "/social-preview.png",
  width: 1200,
  height: 630,
  alt: "DBVision. Self-hosted database explorer with MCP and built-in AI.",
};

export function pageMetadata(path: string, title: string, description?: string): Metadata {
  const brandedTitle = `${title} | DBVision`;
  return {
    title: brandedTitle,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: "DBVision",
      url: path,
      title: brandedTitle,
      description,
      images: [shareImage],
    },
    twitter: { card: "summary_large_image", title: brandedTitle, description, images: [shareImage] },
  };
}

export function JsonLd({ data }: { data: Record<string, unknown> }) {
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
