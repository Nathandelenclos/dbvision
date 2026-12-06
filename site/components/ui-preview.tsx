import {
  Bot,
  ChevronDown,
  ChevronRight,
  Code2,
  Database,
  GitBranch,
  Play,
  Table2,
} from "lucide-react";

export function UiPreview() {
  return (
    <figure className="preview-frame" aria-label="DBVision Console workbench preview placeholder">
      <figcaption>
        <span className="preview-title">
          <Database size={14} aria-hidden="true" />
          <span>dbvision — localhost:3000</span>
        </span>
        <span className="preview-badge">Screenshot placeholder</span>
      </figcaption>

      <div className="console-mock" aria-hidden="true">
        <div className="mock-rail">
          <span className="mock-rail-item is-active"><Table2 size={14} /></span>
          <span className="mock-rail-item"><Code2 size={14} /></span>
          <span className="mock-rail-item"><GitBranch size={14} /></span>
          <span className="mock-rail-item"><Bot size={14} /></span>
        </div>

        <div className="mock-explorer">
          <div className="mock-pane-header">
            <span>EXPLORER</span>
            <span className="mock-conn-pill">
              <span className="mock-dot" />
              prod_pg
            </span>
          </div>
          <ul className="mock-tree">
            <li className="mock-tree-schema">
              <ChevronDown size={12} />
              <span>public</span>
              <small>12</small>
            </li>
            <li className="mock-tree-table is-selected">
              <Table2 size={12} />
              <span>orders</span>
              <small>48k</small>
            </li>
            <li className="mock-tree-col">
              <span>id</span>
              <span className="mock-pk">PK</span>
              <small>uuid</small>
            </li>
            <li className="mock-tree-col">
              <span>status</span>
              <small>text</small>
            </li>
            <li className="mock-tree-table">
              <ChevronRight size={12} />
              <span>customers</span>
              <small>14k</small>
            </li>
            <li className="mock-tree-table">
              <ChevronRight size={12} />
              <span>invoices</span>
              <small>47k</small>
            </li>
          </ul>
        </div>

        <div className="mock-work">
          <div className="mock-tabs">
            <span className="mock-tab is-active">
              <Table2 size={12} />
              orders · data
            </span>
            <span className="mock-tab">
              <Code2 size={12} />
              query.sql
            </span>
          </div>
          <div className="mock-toolbar">
            <span className="mock-where">
              <span className="mock-kw">SELECT</span> * <span className="mock-kw">FROM</span> orders <span className="mock-kw">LIMIT</span> 50
            </span>
            <span className="mock-run">
              <Play size={11} />
              Run
            </span>
          </div>
          <table className="mock-grid">
            <thead>
              <tr>
                <th className="mock-gut">#</th>
                <th>id <small>uuid</small></th>
                <th>customer <small>text</small></th>
                <th>status <small>text</small></th>
                <th className="mock-num">total <small>numeric</small></th>
              </tr>
            </thead>
            <tbody>
              <tr className="is-selected">
                <td className="mock-gut">1</td>
                <td>0195c8a2</td>
                <td>acme_corp</td>
                <td><span className="mock-status is-ok">paid</span></td>
                <td className="mock-num">1,240.00</td>
              </tr>
              <tr>
                <td className="mock-gut">2</td>
                <td>0195c8a3</td>
                <td>northwind</td>
                <td><span className="mock-status is-info">shipped</span></td>
                <td className="mock-num">890.50</td>
              </tr>
              <tr>
                <td className="mock-gut">3</td>
                <td>0195c8a4</td>
                <td>contoso_eu</td>
                <td><span className="mock-status is-warn">pending</span></td>
                <td className="mock-num">315.00</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mock-statusbar">
          <span><span className="mock-dot" /> PostgreSQL 17 · Read-only</span>
          <span>AI mode: Schema only</span>
        </div>
      </div>

      <div className="preview-caption-note">
        Framed Console preview. Real light and dark captures of the workspace, SQL editor, ER diagram, and AI chat
        will replace this placeholder.
      </div>
    </figure>
  );
}
