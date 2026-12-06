import { ImageIcon } from "lucide-react";

export function UiPreview() {
  return (
    <figure className="preview-frame" aria-label="DBVision interface preview placeholder">
      <figcaption>
        <span>
          <ImageIcon size={15} aria-hidden="true" />
          <span>dbvision — localhost:3000</span>
        </span>
        <span>Screenshot placeholder</span>
      </figcaption>
      <div className="preview-placeholder">
        <span className="preview-badge">Placeholder · Pending UI rework</span>
        <h2>Interface screenshots coming soon</h2>
        <p>
          Light and dark theme captures of the workspace, SQL editor, ER diagram, and AI chat will replace this
          placeholder once the console UI rework is complete.
        </p>
        <div className="preview-skeleton" aria-hidden="true">
          <div>Schema Explorer &amp; Data Grid</div>
          <div>SQL Editor &amp; History</div>
          <div>ER Diagram &amp; AI Chat</div>
        </div>
      </div>
    </figure>
  );
}
