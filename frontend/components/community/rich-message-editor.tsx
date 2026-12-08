"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Code, ListBullets, TextB, TextItalic, TextUnderline } from "@phosphor-icons/react";
import { markdownToSafeEditorHtml } from "../../../shared/community";

interface RichMessageEditorProps {
  value: string;
  onChange: (markdown: string) => void;
  onSubmitShortcut: () => void;
  placeholder: string;
  ariaLabel: string;
  maxLength: number;
  resetSignal?: number;
  initialMarkdown?: string;
  extraToolbarActions?: React.ReactNode;
}

function serializeInline(
  node: Node,
  bold: boolean,
  italic: boolean,
  underline: boolean,
): string {
  if (node.nodeType === Node.TEXT_NODE) {
    let text = node.textContent ?? "";
    if (!text) return "";
    if (underline) text = `__${text}__`;
    if (bold && italic) return `***${text}***`;
    if (bold) return `**${text}**`;
    if (italic) return `*${text}*`;
    return text;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === "br") return "\n";
  if (tag === "code") {
    const inner = el.textContent ?? "";
    return inner ? `\`${inner}\`` : "";
  }

  const nextBold =
    bold ||
    tag === "strong" ||
    tag === "b" ||
    el.style.fontWeight === "bold" ||
    Number(el.style.fontWeight) >= 600;
  const nextItalic = italic || tag === "em" || tag === "i" || el.style.fontStyle === "italic";
  const nextUnderline =
    underline ||
    tag === "u" ||
    el.style.textDecorationLine?.includes("underline") ||
    el.style.textDecoration?.includes("underline");

  let out = "";
  for (const child of el.childNodes) {
    out += serializeInline(child, nextBold, nextItalic, nextUnderline);
  }
  return out;
}

/** Converts contentEditable DOM back into clean Community markdown. */
export function editorElementToMarkdown(root: HTMLElement): string {
  const lines: string[] = [];

  for (const child of root.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent ?? "";
      if (text) lines.push(text);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === "ul" || tag === "ol") {
      for (const li of el.querySelectorAll(":scope > li")) {
        const text = serializeInline(li, false, false, false).replace(/\n+$/, "");
        lines.push(`- ${text}`);
      }
    } else if (tag === "div" || tag === "p") {
      const text = serializeInline(el, false, false, false).replace(/\n+$/, "");
      lines.push(text);
    } else if (tag === "br") {
      lines.push("");
    } else {
      const text = serializeInline(el, false, false, false);
      if (text) lines.push(text);
    }
  }

  return lines.join("\n").replace(/\u00A0/g, " ").trimEnd();
}

export function RichMessageEditor({
  value,
  onChange,
  onSubmitShortcut,
  placeholder,
  ariaLabel,
  maxLength,
  resetSignal = 0,
  initialMarkdown,
  extraToolbarActions,
}: RichMessageEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [formats, setFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    code: false,
    list: false,
  });

  // Load initial markdown once (for Edit mode) or clear on resetSignal
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (initialMarkdown !== undefined) {
      el.innerHTML = markdownToSafeEditorHtml(initialMarkdown);
    } else {
      el.innerHTML = "";
    }
    setFormats({ bold: false, italic: false, underline: false, code: false, list: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  function refreshActiveFormats() {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    const anchor = sel?.anchorNode;
    const insideCode = Boolean(
      anchor &&
        (anchor.nodeType === Node.ELEMENT_NODE
          ? (anchor as HTMLElement).closest("code")
          : anchor.parentElement?.closest("code")),
    );
    try {
      setFormats({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        code: insideCode,
        list: document.queryCommandState("insertUnorderedList"),
      });
    } catch {
      /* ignore in jsdom */
    }
  }

  function syncToParent() {
    const el = editorRef.current;
    if (!el) return;
    const md = editorElementToMarkdown(el);
    onChange(md.slice(0, maxLength));
    refreshActiveFormats();
  }

  function execRichCommand(command: "bold" | "italic" | "underline" | "insertUnorderedList") {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand(command, false);
    } catch {
      /* ignore if unsupported */
    }
    syncToParent();
  }

  function toggleInlineCode() {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return;

    const existingCode =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as HTMLElement).closest("code")
        : range.commonAncestorContainer.parentElement?.closest("code");

    if (existingCode && el.contains(existingCode)) {
      const textNode = document.createTextNode(existingCode.textContent ?? "");
      existingCode.replaceWith(textNode);
      const nextRange = document.createRange();
      nextRange.selectNodeContents(textNode);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    } else {
      const selectedText = range.toString() || "code";
      const codeEl = document.createElement("code");
      codeEl.textContent = selectedText;
      range.deleteContents();
      range.insertNode(codeEl);
      const nextRange = document.createRange();
      nextRange.setStartAfter(codeEl);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    }
    syncToParent();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      onSubmitShortcut();
    }
  }

  const isEmpty = !value.trim();

  return (
    <div className="community-wysiwyg-wrap">
      <div className="community-format-bar" aria-label="Message formatting">
        <button
          type="button"
          className={`community-format-btn${formats.bold ? " is-active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execRichCommand("bold")}
          title="Bold (Ctrl+B)"
          aria-label="Bold"
          aria-pressed={formats.bold}
        >
          <TextB size={15} weight="bold" />
        </button>
        <button
          type="button"
          className={`community-format-btn${formats.italic ? " is-active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execRichCommand("italic")}
          title="Italic (Ctrl+I)"
          aria-label="Italic"
          aria-pressed={formats.italic}
        >
          <TextItalic size={15} />
        </button>
        <button
          type="button"
          className={`community-format-btn${formats.underline ? " is-active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execRichCommand("underline")}
          title="Underline (Ctrl+U)"
          aria-label="Underline"
          aria-pressed={formats.underline}
        >
          <TextUnderline size={15} />
        </button>
        <button
          type="button"
          className={`community-format-btn${formats.code ? " is-active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleInlineCode}
          title="Inline code"
          aria-label="Inline code"
          aria-pressed={formats.code}
        >
          <Code size={15} />
        </button>
        <button
          type="button"
          className={`community-format-btn${formats.list ? " is-active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execRichCommand("insertUnorderedList")}
          title="Bullet list"
          aria-label="Bullet list"
          aria-pressed={formats.list}
        >
          <ListBullets size={15} />
        </button>
        {extraToolbarActions}
      </div>

      <div className="community-editor-box">
        {isEmpty && (
          <span className="community-editor-placeholder" aria-hidden="true">
            {placeholder}
          </span>
        )}
        <div
          ref={editorRef}
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          contentEditable
          suppressContentEditableWarning
          className="community-wysiwyg-input"
          onInput={syncToParent}
          onKeyUp={refreshActiveFormats}
          onMouseUp={refreshActiveFormats}
          onKeyDown={handleKeyDown}
          onPaste={(e) => {
            e.preventDefault();
            const plain = e.clipboardData.getData("text/plain");
            try {
              document.execCommand("insertText", false, plain);
            } catch {
              /* ignore */
            }
            syncToParent();
          }}
        />
      </div>
    </div>
  );
}
