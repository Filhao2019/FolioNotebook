// Safe DOM element builder (never uses innerHTML) and Markdown renderer.
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null) continue;
    if (key.startsWith("on"))
      node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "class") node.className = value;
    else if (key === "checked" || key === "disabled" || key === "selected")
      node[key] = value;
    else if (key === "value") node.value = value;
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child !== null && child !== undefined && child !== false)
      node.append(
        child instanceof Node ? child : document.createTextNode(String(child)),
      );
  }
  return node;
}

export function inline(text, citations = [], onCitation = null) {
  const nodes = [];
  // ==text== is a key-point highlight the tutor marks for the learner.
  const pattern =
    /(\[\d+\]|==[^=\n]+==|\*\*[^*]+\*\*|`[^`]+`|(?<![\w*])\*[^*\s][^*]*\*(?![\w*])|(?<!\w)_[^_\s][^_]*_(?!\w))/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    nodes.push(text.slice(last, match.index));
    const value = match[0];
    if (value.startsWith("[")) {
      const id = Number(value.slice(1, -1)),
        cite = citations.find((c) => c.id === id);
      nodes.push(
        cite && onCitation
          ? el(
              "button",
              {
                class: "citation",
                type: "button",
                title: cite.title,
                onClick: () => onCitation(cite),
              },
              id,
            )
          : value,
      );
    } else if (value.startsWith("`"))
      nodes.push(el("code", {}, value.slice(1, -1)));
    else if (value.startsWith("=="))
      nodes.push(
        el(
          "mark",
          { class: "key-point" },
          ...inline(value.slice(2, -2), citations, onCitation),
        ),
      );
    else if (value.startsWith("**"))
      nodes.push(
        el("strong", {}, ...inline(value.slice(2, -2), citations, onCitation)),
      );
    else
      nodes.push(
        el("em", {}, ...inline(value.slice(1, -1), citations, onCitation)),
      );
    last = match.index + value.length;
  }
  nodes.push(text.slice(last));
  return nodes;
}

export function renderMarkdown(text, citations = [], onCitation = null) {
  const out = el("div", { class: "prose" });
  let code = null,
    list = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) {
      if (code) {
        out.append(el("pre", {}, el("code", {}, code.join("\n"))));
        code = null;
      } else code = [];
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    if (!line.trim()) {
      list = null;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)/);
    const item = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)/);
    const quote = line.match(/^>\s?(.*)/);
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      list = null;
      out.append(el("hr"));
    } else if (item) {
      const tag = /\d/.test(item[1]) ? "ol" : "ul";
      if (!list || list.tagName.toLowerCase() !== tag) {
        list = el(tag);
        out.append(list);
      }
      list.append(el("li", {}, ...inline(item[2], citations, onCitation)));
    } else if (quote) {
      list = null;
      out.append(
        el(
          "blockquote",
          { class: "callout" },
          ...inline(quote[1], citations, onCitation),
        ),
      );
    } else {
      list = null;
      out.append(
        el(
          heading ? (heading[1].length <= 2 ? "h2" : "h3") : "p",
          {},
          ...inline(heading ? heading[2] : line, citations, onCitation),
        ),
      );
    }
  }
  if (code) out.append(el("pre", {}, code.join("\n")));
  return out;
}
