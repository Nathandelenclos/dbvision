export const repository = "https://github.com/Nathandelenclos/dbvision";
export const releases = `${repository}/releases`;
export const siteUrl = "https://dbvision.delenclosnathan.fr";
export const docsPath = "/docs/";
export const installCommand = `docker run -d --name dbvision -p 127.0.0.1:3000:3000 -v dbvision-data:/data \\
  --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m \\
  --cap-drop ALL --security-opt no-new-privileges --env DBVISION_MASTER_KEY \\
  ghcr.io/nathandelenclos/dbvision:1.0.0`;

// Fumadocs strips the trailing slash from its internal paths.
export function publishedPath(path: string) {
  return path.endsWith("/") ? path : `${path}/`;
}
