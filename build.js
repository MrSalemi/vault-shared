// Guide generator V07.
// Inline markup in any text: `code`, $math$, **bold**, *italic*, and links,
// which print as their label only.
const d = require('docx');
const fs = require('fs');
const path = require('path');
const {mathRun} = require('./math');
const {Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow,
       TableCell, WidthType, ShadingType, LevelFormat, AlignmentType,
       Footer, PageNumber, BorderStyle, PageBreak, ImageRun, VerticalAlign,
       LineRuleType} = d;

const CODE_BORDER = "9A9A9A";
// One step of ">>" indentation, in twips (0.5 in). 15 twips is one pixel at
// 96 dpi, which is how a picture's width is counted.
const INDENT_STEP = 720;
// ">> ![[thing.png]]" or ">> ![alt](images/thing.png)" on a line of its own.
const INDENTED_PICTURE = /^!\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]$|^!\[([^\]]*)\]\(([^)]+)\)$/;
const PAGE_W = 9360;

// The monospace face used for code blocks and inline backticks. Guides are read
// and printed through Google Drive, so this must be a font Drive's viewer has.
//
// Courier New, and not Roboto Mono, which this used to be. Roboto Mono installs
// as a VARIABLE font (RobotoMono[wght].ttf), and LibreOffice's handling of those
// is not dependable: on 2026-08-29 two Macs with byte-identical font files and
// the same LibreOffice build disagreed -- one embedded RobotoMono-Regular, the
// other silently fell back to Linux Libertine G, which is a SERIF PROPORTIONAL
// face. Code set in a proportional font is a broken handout, and the failure is
// invisible until you look at the PDF, because the build reports success either
// way. Courier New ships with macOS and Windows, Drive's viewer has it, and
// where it is missing LibreOffice substitutes Liberation Mono -- its exact
// metric clone -- so every machine paginates the same.
//
// Override for a one-off test with CODE_FONT="Roboto Mono" ./build-all.sh ...
const CODE_FONT = process.env.CODE_FONT || "Courier New";

// Readability settings, in Word's units: run sizes are half-points, so 24 is
// 12pt; `line` is twentieths of a point, so 360 against 12pt text is 1.5-line
// spacing.
//
// These are not arbitrary. Guides are printed and read on paper by students,
// some of whom are dyslexic, and the standard accessibility guidance for print
// (British Dyslexia Association, and WCAG 1.4.8 for the same reasons) asks for
// three things: 12pt or larger, line spacing of about 1.5, and text aligned
// left rather than justified.
//
// Justified text is the one that surprises people. Straightening the right edge
// means stretching the spaces between words, so the gaps differ on every line.
// The uneven gaps form white channels down the page that pull the eye off the
// line, and every line ending in the same place removes the cue a reader uses
// to find their place again. Ragged-right costs nothing and keeps both.
//
// Word's default alignment is already left, so the explicit LEFT below changes
// nothing today. It is there so that a style added later cannot quietly
// justify a guide, and so this decision is visible in the code rather than
// resting on a default.
// LINE is twentieths of a point, so against 12pt body text:
//   240 = single   276 = 1.15   288 = 1.2   312 = 1.3   360 = 1.5
// Try one without editing:  LINE=312 ./build-all.sh -f p00.md
//
// 1.2 and not the 1.5 this started at. Ray compared rendered pages at 1.2, 1.3
// and 1.5 on 2026-08-29 and 1.5 read as airy rather than open -- the paragraphs
// stopped holding together as blocks. 1.2 keeps the lines clearly separated,
// which is what the guidance is protecting, without the page turning into a
// ladder. The other two accessibility settings, 12pt and ragged-right, are
// untouched and are doing most of the work.
const BODY_SIZE = 24;
const CODE_SIZE = 19;
const LINE = Number(process.env.LINE) || 288;
const ALIGN_BODY = AlignmentType.LEFT;

// A rebuild of unchanged markdown produces an identical document, but not an
// identical FILE: Word's docProps carries a creation time, and the zip stamps
// each entry with the clock. So `git status` shows a rebuilt guide as modified
// even when not a word moved. That is why build-all.sh skips guides that are
// already current -- it is cheaper and it keeps the diff honest. Rewriting the
// package to strip the clock was considered and rejected: the .docx is what a
// student is handed, and it is not worth reaching into for a tidier diff.

// Inline markup, matched in one pass so order is preserved:
//   `code` -> monospace   **bold** -> bold   *italic* -> italic
//   [label](target) and [[target|label]] -> the label, as ordinary text
// "Use `x` **now**" -> [normal "Use ", mono "x", normal " ", bold "now"]
// Code spans are matched first, so asterisks and brackets inside backticks stay
// literal.
//
// A link prints as its label and nothing else. Guides are read on paper, where
// a clickable target is worthless and a filename is noise. So the vault can be
// fully linked and the handout still reads as plain English.
//
// A bare [[target]] prints the target, which is right whenever the name is the
// thing the student needs: "you will find it in [[robot_setup]]". The one case
// it is wrong is a link to another guide, [[p07]], because "p07" is a name no
// student has ever seen -- and that is the one Obsidian's autocomplete offers.
// make.js refuses that link, and only that link.
//
// `base` supplies the paragraph's own styling (a lead line is bold, a note is
// grey italic); the inline flag is applied after it so it always wins.
//
// $math$ is matched after code spans, so `$5` inside backticks stays literal.
// Both delimiters must sit against non-space -- $x$ and $a = \frac{b}{c}$ are
// math, "a $20 and $30 item" is not. Without that rule a pair of prices in one
// sentence would be read as an equation, which is the one way this feature
// could quietly damage a guide that never asked for it. A single lone $ cannot
// match at all, having nothing to pair with. A literal dollar next to another
// one is written \$.
// The closing $ must not be followed by a digit either. Without that,
// "costs $20-$30" reads as math: the opening $ has a non-space after it and
// the closing one a non-space before it, so the price range parses happily
// as the expression "20-" and prints in italics. Two prices separated by a
// hyphen is ordinary prose in an Engineering parts list.
const INLINE = /`([^`]+)`|\$(\S|\S(?:[^$\\]|\\.)*?\S)\$(?![0-9])|(?<!!)\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;

function runs(text, base = {}) {
  const out = [];
  const plain = (s) => {
    if (!s) return;
    s = s.replace(/\\\$/g, "$");
    // On macOS, LibreOffice falls back to Apple Color Emoji for ☕ (\u2615),
    // which makes ☐ (\u2610) on the same line render invisible. Pin both
    // symbols to DejaVu Sans (bundled with LibreOffice on every platform).
    for (const part of s.split(/([\u2610\u2615]+)/)) {
      if (!part) continue;
      const sym = /^[\u2610\u2615]+$/.test(part);
      out.push(new TextRun({text: part, size: BODY_SIZE, ...base,
                            ...(sym ? {font: "DejaVu Sans"} : {})}));
    }
  };

  INLINE.lastIndex = 0;
  let last = 0;
  let m;
  while ((m = INLINE.exec(text)) !== null) {
    plain(text.slice(last, m.index));
    if (m[1] !== undefined) {
      out.push(new TextRun({text: m[1], size: CODE_SIZE, ...base, font: CODE_FONT}));
    } else if (m[2] !== undefined) {
      out.push(mathRun(m[2]));            // $ ... $ -> a real Word equation
    } else if (m[3] !== undefined) {
      plain(m[4] ?? m[3]);                // [[target|label]] -> label, [[target]] -> target
    } else if (m[5] !== undefined) {
      plain(m[5]);                        // [label](target)  -> label
    } else if (m[7] !== undefined) {
      out.push(new TextRun({text: m[7], size: BODY_SIZE, ...base, bold: true}));
    } else {
      out.push(new TextRun({text: m[8], size: BODY_SIZE, ...base, italics: true}));
    }
    last = INLINE.lastIndex;
  }
  plain(text.slice(last));
  return out;
}

function para(text, o = {}) {
  return new Paragraph({children: runs(text, o.base || {}),
                        alignment: ALIGN_BODY,
                        spacing: {after: o.after ?? 120, line: LINE},
                        ...(o.keepNext ? {keepNext: true} : {}),
                        ...(o.brk || {})});
}
function bulletP(text) {
  return new Paragraph({children: runs(text),
                        numbering: {reference: "gb", level: 0},
                        alignment: ALIGN_BODY,
                        spacing: {after: 80, line: LINE}});
}
// Every numbered list counts from 1. Each list gets its own numbering instance;
// with one shared instance, a second list in a guide carried on from the first
// and printed 7, 8, 9 where the student should read 1, 2, 3.
let numberedLists = 0;
function numP(text, instance) {
  return new Paragraph({children: runs(text),
                        numbering: {reference: "gn", level: 0, instance},
                        alignment: ALIGN_BODY,
                        spacing: {after: 80, line: LINE}});
}
function codeBlock(src) {
  const lines = src.split("\n").map(l => new Paragraph({
    children: [new TextRun({text: l === "" ? " " : l, font: CODE_FONT, size: CODE_SIZE})],
    spacing: {after: 0, line: 240},
  }));
  return new Table({
    columnWidths: [PAGE_W],
    width: {size: PAGE_W, type: WidthType.DXA},
    rows: [new TableRow({
      cantSplit: true,
      children: [new TableCell({
        width: {size: PAGE_W, type: WidthType.DXA},
        borders: {
          top:    {style: BorderStyle.SINGLE, size: 4, color: CODE_BORDER},
          bottom: {style: BorderStyle.SINGLE, size: 4, color: CODE_BORDER},
          left:   {style: BorderStyle.SINGLE, size: 4, color: CODE_BORDER},
          right:  {style: BorderStyle.SINGLE, size: 4, color: CODE_BORDER},
        },
        margins: {top: 120, bottom: 120, left: 180, right: 180},
        children: lines,
      })],
    })],
  });
}

// Pictures are placed by markdown: ![alt](images/thing.png), on its own line.
// The file is read relative to this folder. Width and height are both capped
// and the picture keeps its proportions, so nothing is ever squashed.
const TEXT_COLUMN_PX = 624;          // 6.5in of usable width at 96 dpi
// A picture is also capped in height. Without this a tall screenshot renders
// several inches high, and one of them owns a whole sheet. 4.5in leaves room for
// the text that explains it, and lets two pictures share a page.
const TEXT_ROW_PX = 432;             // 4.5in at 96 dpi

function pngSize(buf) {
  // PNG: 8-byte signature, then the IHDR chunk with width and height.
  if (buf.length > 24 && buf.readUInt32BE(12) === 0x49484452) {
    return {width: buf.readUInt32BE(16), height: buf.readUInt32BE(20)};
  }
  return null;
}

function imageBlock(spec, contentDir, o = {}) {
  const capW = o.maxWidth || TEXT_COLUMN_PX;
  const capH = o.maxHeight || TEXT_ROW_PX;
  // Obsidian's ![[thing.png]] carries a bare filename, because the vault finds
  // pictures by name. The builder needs a path, so a bare name falls back to
  // images/ -- which is where every guide picture lives anyway.
  //
  // Resolved against the guide's own folder, NEVER against __dirname. The
  // builder is on its way to being a submodule shared with nhsrobotics, and a
  // shared builder does not have anybody's pictures inside it.
  const tried = [spec.src, path.join("images", path.basename(spec.src))];
  const file = tried.map(p => path.resolve(contentDir, p)).find(fs.existsSync);
  if (!file) {
    throw new Error("image not found: " + spec.src + "\n  looked in " +
                    tried.map(p => path.resolve(contentDir, p)).join("\n  and   "));
  }
  const data = fs.readFileSync(file);
  const size = pngSize(data);
  if (!size) {
    throw new Error("not a readable PNG: " + spec.src);
  }
  const scale = Math.min(1, capW / size.width, capH / size.height);
  return new Paragraph({
    alignment: o.align || AlignmentType.CENTER,
    ...(o.indent ? {indent: {left: o.indent}} : {}),
    ...(o.keepNext === false ? {} : {keepNext: true}),
    ...(o.brk || {}),
    spacing: {before: 80, after: 160},
    children: [new ImageRun({
      data: data,
      type: "png",
      altText: spec.alt ? {name: spec.alt, description: spec.alt, title: spec.alt}
                        : undefined,
      transformation: {
        width: Math.round(size.width * scale),
        height: Math.round(size.height * scale),
      },
    })],
  });
}

// A table. Columns share the text width evenly, because most tables in these
// guides are parts lists -- a name and a picture. A <widths 5 1 1 1> line
// directly above a table sets proportions instead; parse.js hangs them on the
// table as spec.widths. Added for physics lesson plans, where a column of steps
// sits beside three narrow boxes to tick.
//
// A cell holding nothing but a picture becomes that picture, scaled to fit its
// column. A cell may also be empty: the resistor row in a parts table has no
// picture on purpose, and an empty cell has to stay empty rather than collapse.
const TABLE_BORDER = "808080";

// A note that opens with the teacher mark, coffee and laptop, is a grading
// line: one checkbox per point, for the teacher to tick (physics DECISIONS
// #80). At a note's usual dark grey, students ticked the boxes themselves, so
// a teacher line prints light grey. Physics is the only course with the mark.
const TEACHER_MARK = "\u2615";
const TEACHER_GREY = "A6A6A6";

// A mistake in the markdown rather than a crash in the builder. make.js prints
// these as the file and the problem, with no stack trace.
const guideError = msg => Object.assign(new Error(msg), {guideError: true});

function tableBlock(spec, contentDir) {
  const cols = Math.max(spec.head.length, ...spec.body.map(r => r.length));
  let widths;
  if (spec.widths) {
    if (spec.widths.length !== cols || spec.widths.some(w => !(w > 0))) {
      throw guideError(
        `<widths> gives ${spec.widths.length} width(s) and the table under it ` +
        `has ${cols} column(s)\n  every column needs a width above zero`);
    }
    const total = spec.widths.reduce((a, w) => a + w, 0);
    widths = spec.widths.map(w => Math.floor(PAGE_W * w / total));
    widths[cols - 1] += PAGE_W - widths.reduce((a, w) => a + w, 0);
  } else {
    const width = Math.floor(PAGE_W / cols);
    widths = Array(cols).fill(width);
    widths[cols - 1] += PAGE_W - width * cols;      // absorb the rounding
  }

  const line = {style: BorderStyle.SINGLE, size: 4, color: TABLE_BORDER};
  const ALIGN = {left: AlignmentType.LEFT, right: AlignmentType.RIGHT,
                 center: AlignmentType.CENTER};

  const cellOf = (text, at, o = {}) => {
    const align = ALIGN[spec.align[at] || "left"] || AlignmentType.LEFT;
    // The picture gets the column minus the cell's own margins. 15 dxa to the
    // pixel at 96 dpi, which is the unit ImageRun wants. Height is capped much
    // harder than width: a parts list wants a thumbnail you can match against
    // a bin, and letting a portrait photo run the full column width makes a
    // three-inch-tall row that pushes the table onto another sheet.
    const room = Math.floor((widths[at] - 220) / 15);
    const tall = 150;                                 // 1.56in
    const embed = text.match(/^!\[\[([^\]|]+?)(?:\|[^\]]*)?\]\]$/) ||
                  text.match(/^!\[[^\]]*\]\(([^)]+)\)$/);
    let children;
    if (embed) {
      children = [imageBlock({alt: "", src: embed[1]}, contentDir,
                             {keepNext: false, maxWidth: room, maxHeight: tall,
                              align})];
    } else if (!text) {
      children = [new Paragraph({children: [], spacing: {before: 20, after: 20}})];
    } else {
      children = [new Paragraph({
        alignment: align,
        spacing: {before: 20, after: 20},
        children: runs(text, o.bold ? {bold: true} : {}),
      })];
    }
    return new TableCell({
      width: {size: widths[at], type: WidthType.DXA},
      verticalAlign: VerticalAlign.CENTER,
      margins: {top: 60, bottom: 60, left: 110, right: 110},
      borders: {top: line, bottom: line, left: line, right: line},
      ...(o.bold ? {shading: {type: ShadingType.CLEAR, fill: "EFEFEF"}} : {}),
      children,
    });
  };

  const pad = row => row.concat(Array(cols - row.length).fill(""));
  const rows = [new TableRow({
    tableHeader: true,
    children: pad(spec.head).map((c, at) => cellOf(c, at, {bold: true})),
  })];
  for (const row of spec.body) {
    rows.push(new TableRow({children: pad(row).map((c, at) => cellOf(c, at))}));
  }

  return new Table({
    columnWidths: widths,
    width: {size: PAGE_W, type: WidthType.DXA},
    borders: {top: line, bottom: line, left: line, right: line,
              insideHorizontal: line, insideVertical: line},
    rows,
  });
}

// keepNext glues a paragraph to the one after it. A picture carries it so it is
// not stranded at the bottom of a page away from the text that explains it --
// EXCEPT when the next block is another picture, or a heading.
//
// Another picture: chaining a run of pictures makes one unbreakable block, and a
// block taller than a page shunts the whole run to the next sheet and leaves the
// current one empty.
//
// A heading: same failure, reached the long way round. A heading always keeps
// with what follows it, so picture -> heading -> picture -> heading -> picture
// is one unbreakable chain however many steps long, and a guide written as
// "## Step n" with a screenshot under each -- which is every guide here -- is
// exactly that shape. A heading opens a new section anyway, so the picture above
// it belongs to the text it illustrates, not to the heading underneath.
const LEADS_INTO = new Set(["code", "b", "n", "table"]);
function render(blocks, contentDir) {
  const out = [];
  for (let at = 0; at < blocks.length; at++) {
    const [kind, payload, start] = blocks[at];
    const next = at + 1 < blocks.length ? blocks[at + 1][0] : null;
    const nextIsImage = next === "image";
    const nextStartsSection = next === "h1" || next === "h2" || next === "title";
    // Did a <newpage> come immediately before this block? If so this block
    // starts a page, and it says so itself with Word's pageBreakBefore rather
    // than a break parked on the page above. Blocks that are not a single
    // paragraph -- a table, a picture, a code box -- get a zero-height
    // carrier paragraph instead, which is safe because it lands at the TOP of
    // the new page where there is always room for it.
    const breaking = at > 0 && blocks[at - 1][0] === "newpage";
    const brk = breaking ? {pageBreakBefore: true} : {};
    if (breaking && (kind === "table" || kind === "image" || kind === "code" ||
                     kind === "b" || kind === "n")) {
      out.push(new Paragraph({
        pageBreakBefore: true,
        children: [new TextRun({text: "", size: 2})],
        spacing: {before: 0, after: 0, line: 1, lineRule: LineRuleType.EXACTLY},
      }));
    }
    // A heading is set by Word's own style and takes plain text, not runs, so
    // an equation in one would print as its own source. Refused rather than
    // shipped: silently printing "$\frac{a}{b}$" on a handout is the failure
    // this whole feature exists to prevent.
    if ((kind === "title" || kind === "h1" || kind === "h2") &&
        /\$(\S|\S(?:[^$\\]|\\.)*?\S)\$/.test(payload)) {
      const e = new Error(
        `math is not supported in a heading\n  in: ${payload}\n` +
        `  move the equation into the text under it`);
      e.mathError = true;
      throw e;
    }
    if (kind === "title") {
      out.push(new Paragraph({text: payload, heading: HeadingLevel.TITLE,
                              keepNext: true, spacing: {after: 120}, ...brk}));
    } else if (kind === "h1") {
      out.push(new Paragraph({text: payload, heading: HeadingLevel.HEADING_1,
                              keepNext: true, spacing: {before: 340, after: 160}, ...brk}));
    } else if (kind === "h2") {
      out.push(new Paragraph({text: payload, heading: HeadingLevel.HEADING_2,
                              keepNext: true, spacing: {before: 260, after: 120}, ...brk}));
    } else if (kind === "lead") {
      out.push(new Paragraph({children: runs(payload, {bold: true}),
                              alignment: ALIGN_BODY,
                              spacing: {after: 180, line: LINE}, ...brk}));
    } else if (kind === "note") {
      const grey = payload.startsWith(TEACHER_MARK) ? TEACHER_GREY : "595959";
      out.push(new Paragraph({children: runs(payload, {italics: true, color: grey}),
                              alignment: ALIGN_BODY,
                              spacing: {after: 180, line: LINE}, ...brk}));
    } else if (kind === "space") {
      // Writing room on a worksheet. An empty run rather than a blank line,
      // because Word collapses a paragraph with nothing in it at all.
      out.push(new Paragraph({children: [new TextRun({text: "", size: BODY_SIZE})],
                              spacing: {after: 120, line: LINE}}));
    } else if (kind === "newpage") {
      // Nothing is emitted here. The break is carried by the block that
      // FOLLOWS, as Word's own pageBreakBefore on that paragraph -- see the
      // `breaking` flag above. A paragraph holding a PageBreak run was tried
      // first and is wrong: it needs a line on the page it sits on, so a
      // break asked for at the foot of a nearly full page does not fit
      // there, moves to the next page, and breaks from THERE -- leaving a
      // blank page behind. Zeroing its height did not help. The 1.8 lab did
      // exactly this: its front matter ended 20 pt short of the margin and
      // page 2 came out empty.
      //
      // A <newpage> with nothing after it therefore breaks nothing, which is
      // what we want: PAD_EVEN adds its own trailing break to pad an odd
      // guide to even, and a second one would print a stray blank sheet.
    } else if (kind === "badwidths") {
      throw guideError(
        "<widths> has no table under it\n" +
        "  put it on the line directly above the table it sizes");
    } else if (kind === "p") {
      // A sentence ending in a colon introduces what comes next -- "This is
      // how P08 wrote its patrol:" -- and is meaningless at the foot of a
      // page with its code on the next. Keep it with the block it leads into.
      // Only the lead-in carries keepNext, so nothing chains.
      const leadsIn = LEADS_INTO.has(next) && /:[*_]*\s*$/.test(payload);
      // A paragraph keeps with an indented run under it, so a question is
      // never left at the foot of a page with its choices on the next.
      out.push(para(payload, {brk, keepNext: leadsIn || next === "indent"}));
    } else if (kind === "indent" && INDENTED_PICTURE.test(payload.text)) {
      // ">> ![[thing.png]]": a picture that is itself an indented line, such
      // as a multiple-choice question whose options are drawn in one picture.
      // It starts at the indent, left-aligned, and shrinks to fit the column
      // that is left. Same keep-together rule as an indented line of text.
      const m = payload.text.match(INDENTED_PICTURE);
      const src = m[1] || m[4], alt = m[2] || m[3] || "";
      out.push(imageBlock({alt, src}, contentDir, {
        align: AlignmentType.LEFT,
        indent: INDENT_STEP * payload.level,
        maxWidth: TEXT_COLUMN_PX - Math.round(INDENT_STEP * payload.level / 15),
        keepNext: next === "indent", brk}));
    } else if (kind === "indent") {
      // An indented line, 0.5 in per level. A run of indented lines keeps
      // together, and the paragraph above it keeps with the first one, so a
      // question's multiple-choice options never split across a page. The
      // last line of a run gets extra room below it, so the next question
      // reads as a new item. Ray, 2026-11-09: "Multiple choice options must
      // be indented"; a general command rather than a special case for tests.
      out.push(new Paragraph({
        children: runs(payload.text),
        alignment: ALIGN_BODY,
        indent: {left: INDENT_STEP * payload.level},
        spacing: {after: next === "indent" ? 80 : 240, line: LINE},
        ...(next === "indent" ? {keepNext: true} : {}),
        ...brk}));
    } else if (kind === "b") {
      payload.forEach(t => out.push(bulletP(t)));
      out.push(new Paragraph({children: [], spacing: {after: 60}}));
    } else if (kind === "n") {
      // A list written starting at 1 is a new list. One that starts higher
      // carries on the list before it, across a code block or a note.
      const list = start > 1 && numberedLists > 0 ? numberedLists : ++numberedLists;
      payload.forEach(t => out.push(numP(t, list)));
      out.push(new Paragraph({children: [], spacing: {after: 60}}));
    } else if (kind === "image") {
      out.push(imageBlock(payload, contentDir,
                          {keepNext: !(nextIsImage || nextStartsSection)}));
    } else if (kind === "table") {
      out.push(tableBlock(payload, contentDir));
      // Same reason as the code block below: Word butts the next text straight
      // against a table.
      out.push(new Paragraph({children: [new TextRun({text: "", size: 8})],
                              spacing: {after: 60, line: 120}}));
    } else if (kind === "code") {
      out.push(codeBlock(payload));
      // Word butts text straight against a table, so a spacer is needed. Keep
      // it short: a full-height empty paragraph reads as two blank lines and
      // costs real pages across fourteen printed guides.
      out.push(new Paragraph({children: [new TextRun({text: "", size: 8})],
                              spacing: {after: 60, line: 120}}));
    }
  }
  return out;
}

// The version is not printed in the body. It rides in the footer of every page,
// so a trailing stamp is a duplicate -- and a lone paragraph at the end of a
// full page pushes the guide onto a whole extra sheet.

// The page number is printed large, bold and black. At the label's 8.5 pt grey
// it vanished on a scan, and a scanned key or a stack of loose pages has to be
// put back in order by it (2026-10-19). The label stays small: it is read once.
const PAGE_TEXT = {size: 22, color: "000000"};
const PAGE_NUM = {size: 22, color: "000000", bold: true};

function makeFooter(label) {
  const half = PAGE_W / 2;
  const none = {style: BorderStyle.NONE, size: 0, color: "FFFFFF"};
  const cellOf = (kids, align) => new TableCell({
    width: {size: half, type: WidthType.DXA},
    borders: {top: none, bottom: none, left: none, right: none},
    margins: {top: 0, bottom: 0, left: 0, right: 0},
    children: [new Paragraph({children: kids, alignment: align,
                              spacing: {after: 0}})],
  });
  return new Footer({children: [new Table({
    columnWidths: [half, half],
    width: {size: PAGE_W, type: WidthType.DXA},
    borders: {top: none, bottom: none, left: none, right: none,
              insideHorizontal: none, insideVertical: none},
    rows: [new TableRow({children: [
      cellOf([new TextRun({text: label, size: 17, color: "595959"})],
             AlignmentType.LEFT),
      cellOf([new TextRun({text: "Page ", ...PAGE_TEXT}),
              new TextRun({children: [PageNumber.CURRENT], ...PAGE_NUM}),
              new TextRun({text: " of ", ...PAGE_TEXT}),
              new TextRun({children: [PageNumber.TOTAL_PAGES], ...PAGE_NUM})],
             AlignmentType.RIGHT),
    ]})],
  })]});
}

// LibreOffice ignores the formatting of a page-number field that has no result
// inside it, which is how docx writes one: begin, PAGE, separate, end, all in a
// single run. It then prints the digits in whatever the document's last run
// looks like -- 4 pt after a writing box, 9 pt pale grey italic after "This
// page left blank." That is why the page numbers vanished on scans. Each field
// is split into its five runs, every one carrying the run's own formatting,
// with a "1" as the result. LibreOffice and Word replace the 1 with the real
// number; the formatting is what they keep (2026-10-19).
const FIELD_RUN = new RegExp(
  '<w:r><w:rPr>((?:(?!</w:rPr>).)*)</w:rPr>' +
  '<w:fldChar w:fldCharType="begin"/>' +
  '<w:instrText xml:space="preserve">(PAGE|NUMPAGES)</w:instrText>' +
  '<w:fldChar w:fldCharType="separate"/><w:fldChar w:fldCharType="end"/></w:r>', 'g');

async function fixPageFields(buf) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(buf);
  for (const name of Object.keys(zip.files)) {
    if (!/^word\/footer\d*\.xml$/.test(name)) continue;
    const xml = await zip.file(name).async('string');
    zip.file(name, xml.replace(FIELD_RUN, (_, rPr, ins) => {
      const run = body => `<w:r><w:rPr>${rPr}</w:rPr>${body}</w:r>`;
      return run('<w:fldChar w:fldCharType="begin"/>') +
             run(`<w:instrText xml:space="preserve"> ${ins} </w:instrText>`) +
             run('<w:fldChar w:fldCharType="separate"/>') +
             run('<w:t>1</w:t>') +
             run('<w:fldChar w:fldCharType="end"/>');
    }));
  }
  return zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
}

// contentDir is the folder the guide's markdown lives in, and it is where its
// pictures are looked up. It is passed in rather than inferred, because the
// builder must not assume it sits beside the guides -- see imageBlock.
async function build(outPath, ver, blocks, contentDir) {
  if (!contentDir) {
    throw new Error("build() needs the guide's folder to find its pictures");
  }
  const titleBlock = blocks.find(b => b[0] === "title");
  const label = titleBlock ? titleBlock[1] : "";
  // Duplex printing: pad to an even page count so the next guide starts clean.
  const pad = process.env.PAD_EVEN === "1"
    ? [new Paragraph({children: [new PageBreak()]}),
       new Paragraph({children: [new TextRun({
         text: "This page left blank.", size: 18, italics: true, color: "A6A6A6"})]})]
    : [];
  // Carlito, not Calibri. Calibri ships with Microsoft Office, so whether a
  // machine has it -- and how many of its four faces -- is an accident of what
  // else is installed. A Mac with only Regular and Bold synthesises a slanted
  // Regular for italic text, and a synthesised slant is not the width of a real
  // italic, so the same guide paginates differently on two machines. Carlito is
  // the free metric-compatible clone, it installs as a complete family
  // (brew install --cask font-carlito), and every machine then lays out from
  // the same file rather than from something merely compatible.
  // Override for a one-off test with BODY_FONT="Calibri" ./build-all.sh ...
  const BODY_FONT = process.env.BODY_FONT || "Carlito";
  const doc = new Document({
    styles: {default: {
      document: {run: {font: BODY_FONT, size: BODY_SIZE}},
      title: {run: {font: BODY_FONT, size: 36, bold: true, color: "000000"}},
      heading1: {run: {font: BODY_FONT, size: 30, bold: true, color: "000000"}},
      heading2: {run: {font: BODY_FONT, size: 25, bold: true, color: "000000"}},
    }},
    numbering: {config: [
      {reference: "gb", levels: [{level: 0, format: LevelFormat.BULLET, text: "•",
        alignment: AlignmentType.LEFT,
        style: {paragraph: {indent: {left: 460, hanging: 260}}}}]},
      {reference: "gn", levels: [{level: 0, format: LevelFormat.DECIMAL, text: "%1.",
        alignment: AlignmentType.LEFT,
        style: {paragraph: {indent: {left: 460, hanging: 260}}}}]},
    ]},
    sections: [{
      properties: {page: {size: {width: 12240, height: 15840},
                          margin: {top: 1440, bottom: 1440, left: 1440, right: 1440}}},
      footers: {default: makeFooter(label + "  ·  " + ver)},
      children: [...render(blocks, contentDir), ...pad],
    }],
  });
  fs.writeFileSync(outPath, await fixPageFields(await Packer.toBuffer(doc)));
  console.log("wrote", outPath, ver);
}

// No course text lives here. The words a guide prints for {{GRADING}} or
// {{SAVE}} belong to the course, and they are the one thing that genuinely
// differs between Engineering and Robotics -- one grades a circuit that works,
// the other grades a robot and a worksheet. Each guides folder has a course.js
// that supplies them; see make.js.

module.exports = {build};
