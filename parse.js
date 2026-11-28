// Markdown -> block list for build.js.
// V04
//
// Supported:
//   ---            frontmatter (out, version, title)
//   #  Heading     Part heading      -> h1
//   ## Heading     Section heading   -> h2
//   > text         grey italic note  -> note
//   **text**       (whole paragraph) -> bold lead line
//   - item         bullet list       -> b
//   1. item        numbered list     -> n
//   ```            fenced code block -> code
//   ![alt](file)   image, own line   -> image
//   ![[file]]      image, own line   -> image  (Obsidian's embed)
//   | a | b |      table             -> table
//   <space>        one blank line of writing room -> space
//   <newpage>      start a new page here          -> newpage
//   <widths 5 1 1> column proportions for the next table -> on the table
//   text           paragraph         -> p
//
// Placeholders {{SAVE}}, {{PARTA}}, {{GRADING}} are substituted before parsing.
// Inline `backticks` and links are left alone; build.js turns backticks into
// monospace runs and reduces each link to its label.

function frontmatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return [{}, src];
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  return [meta, src.slice(m[0].length)];
}

function parse(src, vars = {}) {
  for (const [k, v] of Object.entries(vars)) {
    src = src.split("{{" + k + "}}").join(v);
  }
  const [meta, body] = frontmatter(src);
  const lines = body.split(/\r?\n/);
  const blocks = [];
  let i = 0;
  let widths = null;        // from a <widths> line, waiting for its table

  const flushList = (marker, kind) => {
    const items = [];
    // A numbered list keeps the number its first item was written with, so
    // a list that a code block interrupts can carry on: 1, 2, code, 3.
    const start = kind === "n" ? parseInt(lines[i], 10) : undefined;
    while (i < lines.length && marker.test(lines[i])) {
      items.push(lines[i].replace(marker, "").trim());
      i++;
    }
    blocks.push(start === undefined ? [kind, items] : [kind, items, start]);
  };

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { i++; continue; }

    // Column widths for the table that follows, as proportions:
    // <widths 5 1 1 1> makes the first column five times as wide as each of
    // the others. Without it a table shares the width evenly, which suits a
    // parts list and wastes most of the page on a checklist -- a column of
    // steps beside three narrow boxes to tick. Physics lesson plans are that.
    //
    // Opt-in on purpose. Obsidian pads a separator row's dashes to the width
    // of the cell text, so reading widths from the dashes would silently have
    // reshaped every table already written in five vaults.
    //
    // A <widths> with no table under it is a mistake in the guide, and it is
    // reported rather than dropped: build.js refuses a "badwidths" block.
    const wd = line.trim().match(/^<widths((?:\s+\d+(?:\.\d+)?)+)\s*>$/);
    if (wd) {
      if (widths) blocks.push(["badwidths"]);
      widths = wd[1].trim().split(/\s+/).map(Number);
      i++;
      continue;
    }
    if (widths && !line.trim().startsWith("|")) {
      blocks.push(["badwidths"]);
      widths = null;
    }

    if (line.startsWith("```")) {              // fenced code
      i++;
      const buf = [];
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;                                      // skip closing fence
      blocks.push(["code", buf.join("\n")]);
      continue;
    }
    // Room to write. A worksheet needs vertical space under a question, and
    // a blank line cannot supply it -- markdown throws blank lines away, and
    // that is the right thing everywhere else. Ruled underscore lines were
    // tried first and rejected: they paginate badly and clutter the page.
    // Repeat the token for more room.
    if (/^<space>$/.test(line.trim())) { blocks.push(["space"]); i++; continue; }

    // Start a new page here. Some sheets are laid out per page rather than as
    // a run of prose -- the 1.8 motion lab gives each station a table and a
    // graph box that have to be looked at together, and a box is one
    // unbreakable block, so the flow puts every graph on the page after its
    // own table. No amount of resizing fixes that: the space left at the foot
    // of a page is always enough to pull the next station's heading and table
    // up, and then its box does not fit. See physics DECISIONS #32 and #49.
    if (/^<newpage>$/.test(line.trim())) { blocks.push(["newpage"]); i++; continue; }

    if (/^##\s+/.test(line)) { blocks.push(["h2", line.replace(/^##\s+/, "").trim()]); i++; continue; }
    if (/^#\s+/.test(line))  { blocks.push(["h1", line.replace(/^#\s+/, "").trim()]);  i++; continue; }
    // An indented line: ">> text", one step in; ">>> text", two. Multiple-
    // choice options are written this way: ">> **A.** ...". Obsidian shows it
    // as a nested quote. Must come before the note rule, which would
    // otherwise take the first ">".
    const ind = line.match(/^(>{2,})\s?(.*)$/);
    if (ind) { blocks.push(["indent", {level: ind[1].length - 1, text: ind[2].trim()}]); i++; continue; }
    if (/^>\s?/.test(line))  { blocks.push(["note", line.replace(/^>\s?/, "").trim()]); i++; continue; }
    if (/^-\s+/.test(line))  { flushList(/^-\s+/, "b"); continue; }
    if (/^\d+\.\s+/.test(line)) { flushList(/^\d+\.\s+/, "n"); continue; }

    // An image on a line of its own: ![alt text](images/thing.png)
    const img = line.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (img) { blocks.push(["image", {alt: img[1], src: img[2]}]); i++; continue; }

    // The same thing as Obsidian writes it when you drag a picture in:
    // ![[thing.png]], or ![[thing.png|caption]]. build.js resolves the bare
    // name against images/.
    const wimg = line.trim().match(/^!\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]$/);
    if (wimg) { blocks.push(["image", {alt: wimg[2] || "", src: wimg[1]}]); i++; continue; }

    // A table: a row of cells, a separator row, then the body. This is the
    // shape Obsidian writes and the shape the Google Docs importer produces.
    //
    //   | Part                | Picture         |
    //   | ------------------- | --------------- |
    //   | Arduino UNO         | ![[e01_05.png]] |
    //   | 1000Ω (1k) Resistor |                 |
    //
    // A cell may be empty -- the resistor row is deliberately missing its
    // picture -- and a cell holding nothing but an image embed becomes a
    // picture, sized to the column. The separator row sets alignment per
    // column: ---, :---, ---:, or :---:.
    //
    // The row before the separator is the header, as markdown says. A table
    // whose first row is really data needs a header written for it; the
    // importer leaves them without one because markdown has nowhere else to
    // put a first row.
    //
    // A cell's own `|`s -- Obsidian's image-caption separator, `![[thing|155]]`
    // -- must not split the row. Obsidian escapes them as `\|` when it writes
    // a table, so the row is split on unescaped `|` only, and `\|` is turned
    // back into `|` afterward. Splitting on every `|` blindly used to tear
    // `![[thing\|155]]` into two garbage cells.
    if (line.trim().startsWith("|") && i + 1 < lines.length &&
        /^\|?[\s:|-]*-[\s:|-]*\|?$/.test(lines[i + 1].trim()) &&
        lines[i + 1].includes("-")) {
      const cut = s => s.trim().replace(/^\|/, "").replace(/\|$/, "")
        .split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|"));
      const head = cut(line);
      const align = cut(lines[i + 1]).map(spec =>
        /^:-+:$/.test(spec) ? "center" : /-+:$/.test(spec) ? "right" : "left");
      i += 2;
      const body = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) { body.push(cut(lines[i])); i++; }
      const table = {head, align, body};
      if (widths) { table.widths = widths; widths = null; }
      blocks.push(["table", table]);
      continue;
    }

    // A paragraph that is entirely bold is the lead line.
    const bold = line.trim().match(/^\*\*(.+)\*\*$/);
    if (bold) { blocks.push(["lead", bold[1]]); i++; continue; }

    blocks.push(["p", line.trim()]);
    i++;
  }

  if (widths) blocks.push(["badwidths"]);

  if (meta.title) blocks.unshift(["title", meta.title]);
  return [meta, blocks];
}

module.exports = {parse};
