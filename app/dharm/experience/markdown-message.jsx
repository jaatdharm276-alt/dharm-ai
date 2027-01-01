"use client";

import React from "react";

function renderInline(source, keyPrefix) {
  const pattern = /(<br\s*\/?>|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/gi;
  const parts = String(source).split(pattern);
  return parts.map((part, index) => {
    const key = keyPrefix + "-" + index;
    if (/^<br\s*\/?>$/i.test(part)) return <br key={key}/>;
    if (/^\*\*[^*]+\*\*$/.test(part) || /^__[^_]+__$/.test(part)) return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (/^\*[^*\n]+\*$/.test(part) || /^_[^_\n]+_$/.test(part)) return <em key={key}>{part.slice(1, -1)}</em>;
    if (/^`[^`]+`$/.test(part)) return <code className="dx-inline-code" key={key}>{part.slice(1, -1)}</code>;
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (link) return <a key={key} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>;
    return part;
  });
}

function isTableDivider(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function cells(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
}

export default function MarkdownMessage({ content }) {
  const lines = String(content || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    if (/^\s*```/.test(line)) {
      const language = line.trim().slice(3).trim();
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      if (i < lines.length) i++;
      blocks.push(<pre className="dx-code-block" key={"code-" + i} tabIndex={0} aria-label={language ? language + " code block" : "Code block"}><code data-language={language || undefined}>{code.join("\n")}</code></pre>);
      continue;
    }

    if (i + 1 < lines.length && line.includes("|") && isTableDivider(lines[i + 1])) {
      const headers = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      blocks.push(<div className="dx-table-wrap" key={"table-" + i}><table className={"dx-markdown-table dx-markdown-table-cols-" + headers.length}><thead><tr>{headers.map((cell, n) => <th key={n}>{renderInline(cell, "th-" + n)}</th>)}</tr></thead><tbody>{rows.map((row, r) => <tr key={r}>{headers.map((_, n) => <td key={n} data-label={headers[n]}>{renderInline(row[n] || "", "td-" + r + "-" + n)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }

    const heading = line.match(/^\s*(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const children = renderInline(heading[2], "h-" + i);
      blocks.push(level === 1 ? <h3 key={"h-" + i}>{children}</h3> : level === 2 ? <h4 key={"h-" + i}>{children}</h4> : <h5 key={"h-" + i}>{children}</h5>);
      i++;
      continue;
    }

    if (/^\s*([-*_])\1\1+\s*$/.test(line)) { blocks.push(<hr key={"hr-" + i}/>); i++; continue; }

    if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push(<blockquote key={"quote-" + i}>{renderInline(quote.join(" "), "q-" + i)}</blockquote>);
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*+]\s+/, ""));
      blocks.push(<ul key={"ul-" + i}>{items.map((item, n) => <li key={n}>{renderInline(item, "ul-" + i + "-" + n)}</li>)}</ul>);
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ""));
      blocks.push(<ol key={"ol-" + i}>{items.map((item, n) => <li key={n}>{renderInline(item, "ol-" + i + "-" + n)}</li>)}</ol>);
      continue;
    }

    const paragraph = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !/^\s*(#{1,4}\s|> ?|[-*+]\s+|\d+[.)]\s+|```)/.test(lines[i]) && !(lines[i].includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1]))) paragraph.push(lines[i++].trim());
    blocks.push(<p key={"p-" + i}>{renderInline(paragraph.join("\n"), "p-" + i)}</p>);
  }
  return <div className="dx-markdown">{blocks}</div>;
}
