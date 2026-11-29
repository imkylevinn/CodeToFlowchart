const $ = (selector) => document.querySelector(selector);

const templates = {
  branch: `#include <stdio.h>

int main() {
    int nilai;

    printf("Masukkan nilai: ");
    scanf("%d", &nilai);

    if (nilai >= 75) {
        printf("Lulus\\n");
    } else {
        printf("Tidak Lulus\\n");
    }

    return 0;
}`,
  loop: `#include <stdio.h>

int main() {
    int i;
    int total = 0;

    for (i = 1; i <= 5; i++) {
        total += i;
    }

    printf("Total = %d", total);
    return 0;
}`,
  function: `#include <stdio.h>

int kuadrat(int n) {
    int hasil;
    hasil = n * n;
    return hasil;
}

int main() {
    int angka;
    int output;

    printf("Masukkan angka: ");
    scanf("%d", &angka);
    output = kuadrat(angka);
    printf("Hasil = %d", output);

    return 0;
}`,
  nested: `#include <stdio.h>

int main() {
    int i, j;

    for (i = 1; i <= 3; i++) {
        for (j = 1; j <= 3; j++) {
            printf("%d%d", i, j);
        }
    }

    printf("done");
    return 0;
}`,
  switch: `#include <stdio.h>

int main() {
    int nilai;

    scanf("%d", &nilai);
    switch (nilai) {
        case 1:
            printf("Satu");
            break;
        case 2:
            printf("Dua");
            break;
        default:
            printf("Lainnya");
            break;
    }

    return 0;
}`,
  empty: ""
};

const editor = $("#codeEditor");
const lineNumbers = $("#lineNumbers");
const svg = $("#flowSvg");
const grid = $("#canvasGrid");
const stage = $("#canvasStage");
let zoom = 1;
let pan = { x: 0, y: 0 };
let draggingCanvas = false;
let dragStart = { x: 0, y: 0 };
let panStart = { x: 0, y: 0 };
let flowData = {};
let activeFunction = "main";

function updateEditorMetrics() {
  const lines = editor.value.split("\n").length;
  lineNumbers.innerHTML = Array.from({ length: lines }, (_, i) => i + 1).join("<br>");
  $("#lineCount").textContent = `${lines} baris`;
}

function cleanC(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, "");
}

function stripPreprocessorAndIncludes(code) {
  return cleanC(code).split("\n").filter(line => !line.trim().startsWith("#")).join("\n");
}

function validateCode(code) {
  let depth = 0;
  let lineError = null;
  let inString = false;
  code.split("\n").forEach((line, i) => {
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === '"' && line[j - 1] !== "\\") inString = !inString;
      if (!inString && ch === "{") depth++;
      if (!inString && ch === "}") depth--;
      if (depth < 0 && lineError === null) lineError = i + 1;
    }
  });
  if (lineError) return { ok: false, title: `Kurung tutup berlebih`, detail: `Periksa baris ${lineError}` };
  if (depth !== 0) return { ok: false, title: "Kurung kurawal tidak seimbang", detail: "Pastikan setiap { memiliki pasangan }" };
  if (!/\bmain\s*\([^)]*\)/.test(code)) return { ok: false, title: "Fungsi main() tidak ditemukan", detail: "Tambahkan fungsi int main() pada kode" };
  return { ok: true, title: "Tidak ada error sintaks", detail: "Kode siap dikonversi" };
}

function setValidation(result) {
  const el = $("#validation");
  el.classList.toggle("error", !result.ok);
  $("#validationTitle").textContent = result.title;
  $("#validationDetail").textContent = result.detail;
  $("#statusText").textContent = result.ok ? "Kode siap" : "Perlu diperiksa";
}

function extractFunctions(code) {
  const functions = [];
  const re = /\b(?:int|void|float|double|char|long)\s+([A-Za-z_]\w*)\s*\([^;{}]*\)\s*\{/g;
  let match;
  while ((match = re.exec(code))) {
    const name = match[1];
    const open = code.indexOf("{", match.index);
    let depth = 0, close = -1;
    for (let i = open; i < code.length; i++) {
      if (code[i] === "{") depth++;
      if (code[i] === "}") {
        depth--;
        if (depth === 0) { close = i; break; }
      }
    }
    if (close >= 0) functions.push({ name, body: code.slice(open + 1, close) });
  }
  return functions;
}

function parseStatements(body) {
  return parseSequence(body);
}

function findMatchingBrace(text, openIndex) {
  let depth = 0;
  let inString = false;
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && text[i - 1] !== "\\") inString = !inString;
    if (inString) continue;
    if (text[i] === "{") depth++;
    if (text[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseHeader(text, keywordIndex) {
  const open = text.indexOf("(", keywordIndex);
  if (open < 0) return { condition: "", close: keywordIndex };
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    if (text[i] === ")") {
      depth--;
      if (depth === 0) return { condition: text.slice(open + 1, i).trim(), close: i };
    }
  }
  return { condition: "", close: open };
}

function parseSwitchCases(body) {
  const cases = [];
  const matches = [...body.matchAll(/(?:^|[;}\n])\s*(case\s+[^:]+|default)\s*:/g)];
  if (!matches.length) return cases;

  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const label = match[1].trim();
    const contentStart = match.index + match[0].length;
    const contentEnd = i + 1 < matches.length ? matches[i + 1].index : body.length;
    let content = body.slice(contentStart, contentEnd);
    content = content
      .replace(/^\s*break\s*;\s*/gm, "")
      .replace(/\bbreak\s*;\s*/g, "")
      .replace(/^\s*\n/gm, "")
      .trim();
    const parsed = content ? parseSequence(content) : [];
    const bodyNodes = parsed.filter(node => !(node.type === "process" && node.text === "break"));
    cases.push({ label, body: bodyNodes.length ? bodyNodes : [{ type: "process", text: "Tidak ada pernyataan" }] });
  }
  return cases;
}

function parseSequence(text) {
  const nodes = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i])) i++;
    if (i >= text.length) break;

    const rest = text.slice(i);
    const control = rest.match(/^(if|for|while|do|switch)\b/);
    if (control) {
      const keyword = control[1];
      const header = keyword === "do" ? { condition: "", close: i } : parseHeader(text, i);
      let brace = text.indexOf("{", header.close + 1);
      if (brace >= 0) {
        const close = findMatchingBrace(text, brace);
        if (close >= 0) {
          const body = text.slice(brace + 1, close);
          if (keyword === "switch") {
            const cases = parseSwitchCases(body);
            i = close + 1;
            nodes.push({ type: "switch", text: header.condition, cases });
            continue;
          }
          if (keyword === "if") {
            const tail = text.slice(close + 1).match(/^\s*else\b/);
            let no = null;
            if (tail) {
              let elseIndex = close + 1 + tail.index + tail[0].length;
              while (/\s/.test(text[elseIndex] || "")) elseIndex++;
              if (text.startsWith("if", elseIndex)) {
                const elseHeader = parseHeader(text, elseIndex);
                const elseBrace = text.indexOf("{", elseHeader.close + 1);
                if (elseBrace >= 0) {
                  const elseClose = findMatchingBrace(text, elseBrace);
                  no = parseSequence(text.slice(elseBrace + 1, elseClose));
                  i = elseClose + 1;
                }
              } else if (text[elseIndex] === "{") {
                const elseClose = findMatchingBrace(text, elseIndex);
                no = parseSequence(text.slice(elseIndex + 1, elseClose));
                i = elseClose + 1;
              }
            } else {
              i = close + 1;
            }
            nodes.push({ type: "if", text: header.condition, yes: parseSequence(body), no, kind: "if" });
            continue;
          }
          if (keyword === "do" || /^do\s*while/.test(keyword)) {
            const tail = text.slice(close + 1).match(/^\s*while\s*\(([^)]*)\)\s*;?/);
            const condition = tail ? tail[1].trim() : "";
            i = tail ? close + 1 + tail[0].length : close + 1;
            nodes.push({ type: "loop", loopKind: "do", text: condition, body: parseSequence(body) });
            continue;
          }
          i = close + 1;
          if (keyword === "for") {
            const parts = header.condition.split(";").map(part => part.trim());
            const init = parts[0] || "";
            const condition = parts[1] || "";
            const increment = parts[2] || "";
            if (init) {
              const initNode = classifyStatement(init);
              if (initNode.type === "process") initNode.type = "preparation";
              nodes.push(initNode);
            }
            nodes.push({
              type: "loop",
              loopKind: "for",
              text: condition,
              increment,
              body: parseSequence(body)
            });
          } else {
            nodes.push({ type: "loop", loopKind: keyword, text: header.condition, body: parseSequence(body) });
          }
          continue;
        }
      }
    }

    let end = i;
    while (end < text.length && text[end] !== ";") end++;
    let line = text.slice(i, end < text.length ? end : text.length).replace(/[{}]/g, "").trim();
    if (line) nodes.push(classifyStatement(line));
    i = end < text.length ? end + 1 : text.length;
  }
  return nodes;
}

function classifyStatement(line) {
  if (/^(printf|puts|putchar)\s*\(/.test(line)) return { type: "io", text: formatOutputCall(line) };
  if (/^(scanf|gets|fgets|getchar)\s*\(/.test(line)) return { type: "io", text: formatInputCall(line) };
  if (/^(int|float|double|char|bool|long|short)\s+/.test(line)) return { type: "preparation", text: line };
  if (/^\w+\s*\([^;]*\)\s*$/.test(line) && !/^(printf|scanf|puts|gets)/.test(line)) return { type: "predefined", text: line };
  if (/^return\b/.test(line)) return { type: "terminator", text: line === "return 0" ? "End" : line };
  if (/^\b(break|continue|goto)\b/.test(line)) return { type: "process", text: line };
  return { type: "process", text: line };
}

function getCallArguments(line) {
  const open = line.indexOf("(");
  if (open < 0) return [];
  let depth = 0;
  let inString = false;
  let inChar = false;
  let start = open + 1;
  const args = [];

  for (let i = open + 1; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && line[i - 1] !== "\\" && !inChar) inString = !inString;
    if (ch === "'" && line[i - 1] !== "\\" && !inString) inChar = !inChar;
    if (inString || inChar) continue;
    if (ch === "(") depth++;
    if (ch === ")") {
      if (depth === 0) {
        const last = line.slice(start, i).trim();
        if (last) args.push(last);
        return args;
      }
      depth--;
    }
    if (ch === "," && depth === 0) {
      args.push(line.slice(start, i).trim());
      start = i + 1;
    }
  }
  return args;
}

function printableArgument(argument) {
  const match = argument.match(/^"(.*)"$/s);
  if (!match) return argument;
  return match[1]
    .replace(/\\n/g, "\\n")
    .replace(/\\t/g, "\\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

function formatOutputCall(line) {
  const fn = line.match(/^(\w+)/)?.[1] || "output";
  const args = getCallArguments(line);
  const printed = args.length ? printableArgument(args[0]) : "";
  const values = args.slice(1);
  const content = printed || (args[0] || `${fn}()`);
  return `Output: ${content}${values.length ? ` | values: ${values.join(", ")}` : ""}`;
}

function formatInputCall(line) {
  const fn = line.match(/^(\w+)/)?.[1] || "input";
  const args = getCallArguments(line);
  const destinations = args.slice(1).length ? args.slice(1).join(", ") : args[0] || "";
  return `Input: ${fn}()${destinations ? ` | ${destinations}` : ""}`;
}

function buildFlow(code, name) {
  const fn = extractFunctions(code).find(f => f.name === name);
  let nodes = fn ? parseStatements(fn.body) : [];
  if (!nodes.length) nodes = [{ type: "process", text: "Tidak ada pernyataan terdeteksi" }];
  if (nodes[0]?.type !== "terminator") nodes.unshift({ type: "terminator", text: name === "main" ? "Start" : `Start ${name}` });
  if (nodes[nodes.length - 1]?.type !== "terminator") nodes.push({ type: "terminator", text: name === "main" ? "End" : `End ${name}` });
  return nodes;
}

function shapeMarkup(node, x, y, width, height, index) {
  const cx = x + width / 2;
  const cy = y + height / 2;
  let shape = "";
  if (node.type === "terminator") {
    shape = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="24" fill="#edf7f4" stroke="#63a98c" stroke-width="1.5"/>`;
  } else if (node.type === "preparation") {
    shape = `<polygon points="${x+18},${y} ${x+width-18},${y} ${x+width},${cy} ${x+width-18},${y+height} ${x+18},${y+height} ${x},${cy}" fill="#edf7f8" stroke="#64a3a8" stroke-width="1.5"/>`;
  } else if (node.type === "io") {
    shape = `<polygon points="${x+18},${y} ${x+width},${y} ${x+width-18},${y+height} ${x},${y+height}" fill="#f4effa" stroke="#8d78aa" stroke-width="1.5"/>`;
  } else if (node.type === "decision" || node.type === "if" || node.type === "loop" || node.type === "switch") {
    shape = `<polygon points="${cx},${y} ${x+width},${cy} ${cx},${y+height} ${x},${cy}" fill="#fff7df" stroke="#c59a45" stroke-width="1.5"/>`;
  } else if (node.type === "predefined") {
    shape = `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#eaf0fb" stroke="#7184bd" stroke-width="1.5"/><rect x="${x+8}" y="${y}" width="${width-16}" height="${height}" fill="none" stroke="#7184bd" stroke-width="1"/>`;
  } else {
    shape = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="3" fill="#edf1fb" stroke="#7184bd" stroke-width="1.5"/>`;
  }
  const rawText = node.text || "";
  const safeText = escapeXml(rawText);
  const fontSize = node.type === "decision" || node.type === "if" || node.type === "loop" || node.type === "switch" ? 10 : 10;
  const maxChars = Math.max(12, Math.floor((width - 22) / (fontSize * .58)));
  const lines = wrapFlowText(rawText, maxChars);
  const lineHeight = 12;
  const firstLineY = cy - ((lines.length - 1) * lineHeight) / 2 + 3;
  const textLines = lines.map((line, index) =>
    `<tspan x="${cx}" y="${firstLineY + index * lineHeight}">${escapeXml(line)}</tspan>`
  ).join("");
  const text = `<text text-anchor="middle" font-size="${fontSize}" font-family="Segoe UI,Arial" fill="#39465e" data-node-text="${safeText}">${textLines}</text>`;
  return `<g class="node" data-index="${index}" aria-label="${safeText}" style="cursor:move"><title>${safeText}</title>${shape}${text}</g>`;
}

function wrapFlowText(text, maxChars) {
  const words = String(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines = [];
  let line = "";
  for (const word of words) {
    if (word.length > maxChars) {
      if (line) {
        lines.push(line);
        line = "";
      }
      for (let offset = 0; offset < word.length; offset += maxChars) {
        lines.push(word.slice(offset, offset + maxChars));
      }
      continue;
    }
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function parseEdgePoints(path) {
  const points = [];
  const pattern = /[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
  let match;
  while ((match = pattern.exec(path))) {
    points.push({ x: Number(match[1]), y: Number(match[2]) });
  }
  return points;
}

function serializeEdgePoints(points) {
  return points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
}

function getNodeTranslation(node) {
  const matrix = node.transform.baseVal.numberOfItems
    ? node.transform.baseVal.getItem(0).matrix
    : null;
  return matrix ? { x: matrix.e, y: matrix.f } : { x: 0, y: 0 };
}

function getNodeCenter(node) {
  const shape = node.querySelector("rect,polygon,circle");
  const box = shape.getBBox();
  const translation = getNodeTranslation(node);
  return {
    x: box.x + box.width / 2 + translation.x,
    y: box.y + box.height / 2 + translation.y
  };
}

function getNodePort(node, toward) {
  const shape = node.querySelector("rect,polygon,circle");
  const box = shape.getBBox();
  const translation = getNodeTranslation(node);
  const center = {
    x: box.x + box.width / 2 + translation.x,
    y: box.y + box.height / 2 + translation.y
  };
  let direction = { x: toward.x - center.x, y: toward.y - center.y };
  if (Math.abs(direction.x) < 0.001 && Math.abs(direction.y) < 0.001) direction = { x: 0, y: 1 };

  let vertices;
  if (shape.tagName.toLowerCase() === "polygon") {
    const coordinates = shape.getAttribute("points").trim().split(/[\s,]+/).map(Number);
    vertices = [];
    for (let i = 0; i < coordinates.length; i += 2) {
      vertices.push({ x: coordinates[i] + translation.x, y: coordinates[i + 1] + translation.y });
    }
  } else {
    vertices = [
      { x: box.x + translation.x, y: box.y + translation.y },
      { x: box.x + box.width + translation.x, y: box.y + translation.y },
      { x: box.x + box.width + translation.x, y: box.y + box.height + translation.y },
      { x: box.x + translation.x, y: box.y + box.height + translation.y }
    ];
  }

  let nearest = null;
  for (let i = 0; i < vertices.length; i++) {
    const start = vertices[i];
    const end = vertices[(i + 1) % vertices.length];
    const edge = { x: end.x - start.x, y: end.y - start.y };
    const relative = { x: start.x - center.x, y: start.y - center.y };
    const denominator = direction.x * edge.y - direction.y * edge.x;
    if (Math.abs(denominator) < 0.001) continue;

    const distance = (relative.x * edge.y - relative.y * edge.x) / denominator;
    const edgePosition = (relative.x * direction.y - relative.y * direction.x) / denominator;
    if (distance < 0 || edgePosition < 0 || edgePosition > 1 || (nearest && distance >= nearest.distance)) continue;
    nearest = {
      distance,
      x: center.x + direction.x * distance,
      y: center.y + direction.y * distance
    };
  }
  return nearest || center;
}

function getPortAxis(center, port) {
  return Math.abs(port.x - center.x) > Math.abs(port.y - center.y) ? "horizontal" : "vertical";
}

function appendEdgePoint(points, point) {
  const previous = points[points.length - 1];
  if (!previous || Math.abs(previous.x - point.x) > 0.001 || Math.abs(previous.y - point.y) > 0.001) {
    points.push(point);
  }
}

function simplifyEdgePoints(points) {
  const simplified = [];
  points.forEach(point => appendEdgePoint(simplified, point));
  for (let i = 1; i < simplified.length - 1;) {
    const previous = simplified[i - 1];
    const current = simplified[i];
    const next = simplified[i + 1];
    if (
      (Math.abs(previous.x - current.x) < 0.001 && Math.abs(current.x - next.x) < 0.001) ||
      (Math.abs(previous.y - current.y) < 0.001 && Math.abs(current.y - next.y) < 0.001)
    ) {
      simplified.splice(i, 1);
    } else {
      i++;
    }
  }
  return simplified;
}

function routeEdge(edge, sourceNode, targetNode) {
  const sourceCenter = getNodeCenter(sourceNode);
  const targetCenter = getNodeCenter(targetNode);
  const innerPoints = edge.points.slice(1, -1);
  if (!innerPoints.length) {
    const start = getNodePort(sourceNode, targetCenter);
    const end = getNodePort(targetNode, sourceCenter);
    const startAxis = getPortAxis(sourceCenter, start);
    const endAxis = getPortAxis(targetCenter, end);
    const points = [start];

    if (startAxis === "horizontal" && endAxis === "horizontal") {
      const middleX = (start.x + end.x) / 2;
      appendEdgePoint(points, { x: middleX, y: start.y });
      appendEdgePoint(points, { x: middleX, y: end.y });
    } else if (startAxis === "vertical" && endAxis === "vertical") {
      const middleY = (start.y + end.y) / 2;
      appendEdgePoint(points, { x: start.x, y: middleY });
      appendEdgePoint(points, { x: end.x, y: middleY });
    } else if (startAxis === "horizontal") {
      appendEdgePoint(points, { x: end.x, y: start.y });
    } else {
      appendEdgePoint(points, { x: start.x, y: end.y });
    }
    appendEdgePoint(points, end);
    return simplifyEdgePoints(points);
  }

  const firstAnchor = innerPoints[0];
  const lastAnchor = innerPoints[innerPoints.length - 1];
  const start = getNodePort(sourceNode, firstAnchor);
  const end = getNodePort(targetNode, lastAnchor);
  const points = [];
  appendEdgePoint(points, start);

  if (getPortAxis(sourceCenter, start) === "horizontal") {
    appendEdgePoint(points, { x: firstAnchor.x, y: start.y });
  } else {
    appendEdgePoint(points, { x: start.x, y: firstAnchor.y });
  }
  innerPoints.forEach(point => appendEdgePoint(points, point));

  if (getPortAxis(targetCenter, end) === "horizontal") {
    appendEdgePoint(points, { x: end.x, y: lastAnchor.y });
  } else {
    appendEdgePoint(points, { x: lastAnchor.x, y: end.y });
  }
  appendEdgePoint(points, end);
  return simplifyEdgePoints(points);
}

function renderFlow(name) {
  activeFunction = name;
  const sequence = buildFlow(editor.value, name);
  const centerX = 450;
  const nodeLeft = centerX - 85;
  const startY = 70;
  const nodeGapY = 45;
  const positions = new Map();
  const flatNodes = [];
  const controls = [];
  let maxDepth = 0;

  function appendNode(node) {
    const index = flatNodes.length;
    flatNodes.push(node);
    return index;
  }

  function flatten(nodes, depth = 0) {
    let first = -1;
    let last = -1;
    for (const node of nodes) {
      if (node.type === "loop") {
        maxDepth = Math.max(maxDepth, depth);
        const record = { type: "loop", node, depth, decisionIndex: -1, bodyStart: -1, bodyEnd: -1, afterIndex: -1 };
        const body = node.body && node.body.length ? node.body : [{ type: "process", text: "Loop body" }];
        record.decisionIndex = appendNode(node);
        record.bodyStart = flatNodes.length;
        const bodyRange = flatten(body, depth + 1);
        record.bodyEnd = bodyRange.last;
        if (node.loopKind === "for" && node.increment) {
          record.incrementIndex = appendNode({ type: "process", text: node.increment });
          record.bodyEnd = record.incrementIndex;
        }
        record.afterIndex = flatNodes.length;
        controls.push(record);
        if (first < 0) first = record.decisionIndex;
        last = record.afterIndex > record.decisionIndex + 1 ? record.afterIndex - 1 : record.decisionIndex;
        continue;
      }

      if (node.type === "if") {
        maxDepth = Math.max(maxDepth, depth);
        const record = { type: "if", node, depth, decisionIndex: appendNode(node), yesStart: -1, yesEnd: -1, noStart: -1, noEnd: -1, afterIndex: -1 };
        const yes = node.yes && node.yes.length ? node.yes : [{ type: "process", text: "Tidak ada pernyataan" }];
        record.yesStart = flatNodes.length;
        const yesRange = flatten(yes, depth + 1);
        record.yesEnd = yesRange.last;
        if (node.no && node.no.length) {
          record.noStart = flatNodes.length;
          const noRange = flatten(node.no, depth + 1);
          record.noEnd = noRange.last;
        }
        record.afterIndex = flatNodes.length;
        controls.push(record);
        if (first < 0) first = record.decisionIndex;
        last = record.noEnd >= 0 ? record.noEnd : record.yesEnd;
        continue;
      }

      if (node.type === "switch") {
        maxDepth = Math.max(maxDepth, depth);
        const record = { type: "switch", node, depth, decisionIndex: appendNode(node), branchRanges: [], afterIndex: -1 };
        const cases = node.cases && node.cases.length ? node.cases : [{ label: "default", body: [{ type: "process", text: "Tidak ada case" }] }];
        for (const item of cases) {
          const branchStart = flatNodes.length;
          const range = flatten(item.body, depth + 1);
          record.branchRanges.push({ label: item.label, start: branchStart, end: range.last });
        }
        record.afterIndex = flatNodes.length;
        controls.push(record);
        if (first < 0) first = record.decisionIndex;
        last = record.branchRanges.length ? record.branchRanges[record.branchRanges.length - 1].end : record.decisionIndex;
        continue;
      }

      const index = appendNode(node);
      if (first < 0) first = index;
      last = index;
    }
    return { first, last };
  }

  flatten(sequence);
  if (!flatNodes.length) flatNodes.push({ type: "process", text: "Tidak ada pernyataan terdeteksi" });

  let y = startY;
  for (const node of flatNodes) {
    const isDecision = node.type === "decision" || node.type === "if" || node.type === "loop" || node.type === "switch";
    const w = isDecision ? 128 : 170;
    const fontSize = 10;
    const maxChars = Math.max(12, Math.floor((w - 22) / (fontSize * .58)));
    const lineCount = wrapFlowText(node.text || "", maxChars).length;
    const h = Math.max(isDecision ? 58 : 48, lineCount * 12 + (isDecision ? 20 : 18));
    const x = centerX - w / 2;
    positions.set(node, { x, left: x, right: x + w, y, centerX, centerY: y + h / 2, top: y, bottom: y + h, w, h });
    y += h + nodeGapY;
  }

  const edges = [];
  const customSources = new Set();
  const customTargets = new Set();
  const labelEdges = [];
  const depthSlots = new Map();
  for (const control of controls) {
    control.routeSlot = depthSlots.get(control.depth) || 0;
    depthSlots.set(control.depth, control.routeSlot + 1);
  }
  const gutterX = (depth, routeSlot = 0) => {
    const depthFromOutside = Math.max(0, maxDepth - depth);
    return {
      left: nodeLeft - (40 + depthFromOutside * 35 + routeSlot * 18),
      right: nodeLeft + 170 + (60 + depthFromOutside * 45 + routeSlot * 24)
    };
  };
  const addEdge = (d, sourceIndex, targetIndex, label, labelX, labelY, anchor = "start") => {
    edges.push({ d, sourceIndex, targetIndex, points: parseEdgePoints(d) });
    if (label) labelEdges.push({ label, x: labelX, y: labelY, anchor });
  };

  for (const control of controls) {
    const decisionNode = flatNodes[control.decisionIndex];
    const decision = positions.get(decisionNode);
    const gutters = gutterX(control.depth, control.routeSlot);
    const nextNode = control.afterIndex < flatNodes.length ? flatNodes[control.afterIndex] : null;

    if (control.type === "loop") {
      const firstBody = flatNodes[control.bodyStart];
      const lastBody = flatNodes[control.bodyEnd];
      const firstPos = positions.get(firstBody);
      const lastPos = positions.get(lastBody);
      if (firstBody) {
        customSources.add(control.decisionIndex);
        customTargets.add(control.bodyStart);
        addEdge(
          `M ${decision.centerX} ${decision.bottom} L ${firstPos.centerX} ${firstPos.top}`,
          control.decisionIndex,
          control.bodyStart,
          "Yes",
          decision.centerX + 8,
          (decision.bottom + firstPos.top) / 2
        );
      }
      if (lastBody) {
        customSources.add(control.bodyEnd);
        addEdge(
          `M ${lastPos.left} ${lastPos.centerY} L ${gutters.left} ${lastPos.centerY} L ${gutters.left} ${decision.centerY} L ${decision.left} ${decision.centerY}`,
          control.bodyEnd,
          control.decisionIndex
        );
      }
      if (nextNode) {
        const nextPos = positions.get(nextNode);
        customSources.add(control.decisionIndex);
        customTargets.add(control.afterIndex);
        addEdge(
          `M ${decision.right} ${decision.centerY} L ${gutters.right} ${decision.centerY} L ${gutters.right} ${nextPos.centerY} L ${nextPos.right} ${nextPos.centerY}`,
          control.decisionIndex,
          control.afterIndex,
          "No",
          (decision.right + gutters.right) / 2,
          decision.centerY - 7,
          "middle"
        );
      }
      continue;
    }

    if (control.type === "if") {
      const yesNode = flatNodes[control.yesStart];
      const yesPos = positions.get(yesNode);
      const noIndex = control.noStart >= 0 ? control.noStart : control.afterIndex;
      const noNode = flatNodes[noIndex];
      const noPos = noNode ? positions.get(noNode) : null;
      const nextNode = flatNodes[control.afterIndex];
      const nextPos = nextNode ? positions.get(nextNode) : null;
      customSources.add(control.decisionIndex);
      customTargets.add(control.yesStart);
      addEdge(
        `M ${decision.centerX} ${decision.bottom} L ${yesPos.centerX} ${yesPos.top}`,
        control.decisionIndex,
        control.yesStart,
        "Yes",
        decision.centerX + 8,
        (decision.bottom + yesPos.top) / 2
      );
      if (noNode) {
        customTargets.add(noIndex);
        addEdge(
          `M ${decision.right} ${decision.centerY} L ${gutters.right} ${decision.centerY} L ${gutters.right} ${noPos.centerY} L ${noPos.right} ${noPos.centerY}`,
          control.decisionIndex,
          noIndex,
          "No",
          (decision.right + gutters.right) / 2,
          decision.centerY - 7,
          "middle"
        );
      }
      if (control.yesEnd >= 0) {
        const yesEnd = positions.get(flatNodes[control.yesEnd]);
        if (control.noStart >= 0) {
          if (nextPos) {
            const mergeGutter = gutters.right + 24;
            addEdge(`M ${yesEnd.right} ${yesEnd.centerY} L ${mergeGutter} ${yesEnd.centerY} L ${mergeGutter} ${nextPos.centerY} L ${nextPos.right} ${nextPos.centerY}`, control.yesEnd, control.afterIndex);
            customTargets.add(control.afterIndex);
          }
        }
        customSources.add(control.yesEnd);
        if (control.noStart < 0 && nextPos) {
          addEdge(`M ${yesEnd.centerX} ${yesEnd.bottom} L ${nextPos.centerX} ${nextPos.top}`, control.yesEnd, control.afterIndex);
          customTargets.add(control.afterIndex);
        }
      }
      if (control.noStart >= 0 && control.noEnd >= 0 && nextPos) {
        const noEnd = positions.get(flatNodes[control.noEnd]);
        const mergeGutter = gutters.right + 24;
        addEdge(`M ${noEnd.right} ${noEnd.centerY} L ${mergeGutter} ${noEnd.centerY} L ${mergeGutter} ${nextPos.centerY} L ${nextPos.right} ${nextPos.centerY}`, control.noEnd, control.afterIndex);
        customSources.add(control.noEnd);
        customTargets.add(control.afterIndex);
      }
      continue;
    }

    if (control.type === "switch") {
      const ranges = control.branchRanges;
      for (let i = 0; i < ranges.length; i++) {
        const range = ranges[i];
        const targetNode = flatNodes[range.start];
        const targetPos = positions.get(targetNode);
        customTargets.add(range.start);
        if (i === 0) {
          customSources.add(control.decisionIndex);
          addEdge(
            `M ${decision.centerX} ${decision.bottom} L ${targetPos.centerX} ${targetPos.top}`,
            control.decisionIndex,
            range.start,
            "Yes",
            decision.centerX + 8,
            (decision.bottom + targetPos.top) / 2
          );
        } else {
          const branchGutter = gutters.right + (i - 1) * 28;
          customSources.add(control.decisionIndex);
          addEdge(
            `M ${decision.right} ${decision.centerY} L ${branchGutter} ${decision.centerY} L ${branchGutter} ${targetPos.centerY} L ${targetPos.right} ${targetPos.centerY}`,
            control.decisionIndex,
            range.start,
            "No",
            (decision.right + branchGutter) / 2,
            decision.centerY - 7,
            "middle"
          );
        }
        if (range.end >= range.start && nextNode) {
          customSources.add(range.end);
          customTargets.add(control.afterIndex);
          const branchEnd = positions.get(flatNodes[range.end]);
          const nextPos = positions.get(nextNode);
          const branchGutter = gutters.right + 24 + i * 18;
          addEdge(`M ${branchEnd.right} ${branchEnd.centerY} L ${branchGutter} ${branchEnd.centerY} L ${branchGutter} ${nextPos.centerY} L ${nextPos.right} ${nextPos.centerY}`, range.end, control.afterIndex);
        }
      }
      continue;
    }
  }

  for (let i = 0; i < flatNodes.length - 1; i++) {
    if (customSources.has(i) || customTargets.has(i + 1)) continue;
    const from = positions.get(flatNodes[i]);
    const to = positions.get(flatNodes[i + 1]);
    addEdge(`M ${from.centerX} ${from.bottom} L ${to.centerX} ${to.top}`, i, i + 1);
  }

  const contentWidth = Math.max(900, centerX + 255 + maxDepth * 45);
  const contentHeight = Math.max(760, y + 40);
  svg.setAttribute("viewBox", `0 0 ${contentWidth} ${contentHeight}`);
  grid.style.width = `${contentWidth}px`;
  grid.style.height = `${contentHeight}px`;
  let html = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#9ba7ba"/></marker></defs>`;
  for (const edge of edges) {
    html += `<path class="flow-edge" d="${edge.d}" fill="none" stroke="#9ba7ba" stroke-width="1.5" marker-end="url(#arrow)"/>`;
  }
  for (const label of labelEdges) {
    html += `<text x="${label.x}" y="${label.y}" text-anchor="${label.anchor}" font-size="9" font-weight="700" fill="#65738a">${label.label}</text>`;
  }
  for (let index = 0; index < flatNodes.length; index++) {
    const node = flatNodes[index];
    const pos = positions.get(node);
    html += shapeMarkup(node, pos.x, pos.y, pos.w, pos.h, index);
  }

  svg.innerHTML = html;
  bindNodeDrag(edges);
}

function bindNodeDrag(edges) {
  const nodes = Array.from(svg.querySelectorAll(".node"));
  const nodesByIndex = new Map(nodes.map(node => [Number(node.dataset.index), node]));
  const edgeElements = svg.querySelectorAll(".flow-edge");

  svg.querySelectorAll(".node").forEach(nodeEl => {
    let offset = null;
    nodeEl.addEventListener("pointerdown", e => {
      e.stopPropagation();
      const pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const cursor = pt.matrixTransform(svg.getScreenCTM().inverse());
      const shape = nodeEl.querySelector("rect,polygon,circle");
      const box = shape.getBBox();
      const translation = getNodeTranslation(nodeEl);
      offset = {
        x: cursor.x - box.x - translation.x,
        y: cursor.y - box.y - translation.y
      };
      nodeEl.setPointerCapture(e.pointerId);
    });
    nodeEl.addEventListener("pointermove", e => {
      if (!offset) return;
      const pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const cursor = pt.matrixTransform(svg.getScreenCTM().inverse());
      nodeEl.query = null;
      const dx = cursor.x - offset.x;
      const dy = cursor.y - offset.y;
      const firstBox = nodeEl.querySelector("rect,polygon,circle").getBBox();
      nodeEl.setAttribute("transform", `translate(${dx - firstBox.x}, ${dy - firstBox.y})`);

      const nodeIndex = Number(nodeEl.dataset.index);
      edges.forEach((edge, edgeIndex) => {
        if (edge.sourceIndex !== nodeIndex && edge.targetIndex !== nodeIndex) return;

        const sourceNode = nodesByIndex.get(edge.sourceIndex);
        const targetNode = nodesByIndex.get(edge.targetIndex);
        edgeElements[edgeIndex].setAttribute("d", serializeEdgePoints(routeEdge(edge, sourceNode, targetNode)));
      });
    });
    nodeEl.addEventListener("pointerup", () => { offset = null; });
    nodeEl.addEventListener("dblclick", () => {
      const textEl = nodeEl.querySelector("text");
      const old = textEl.dataset.nodeText || textEl.textContent;
      const value = prompt("Sunting label simbol:", old);
      if (value !== null && value.trim()) textEl.textContent = value.trim();
    });
  });
}

function renderTabs() {
  const functions = extractFunctions(editor.value);
  const names = functions.map(f => f.name);
  if (!names.includes("main") && /\bmain\s*\(/.test(editor.value)) names.unshift("main");
  const tabs = names.length ? names : ["main"];
  $("#functionTabs").innerHTML = tabs.map(name =>
    `<button class="tab ${name === activeFunction ? "active" : ""}" data-function="${name}">${name === "main" ? "main()" : `${name}()`}</button>`
  ).join("");
  $("#functionTabs").querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", () => {
      activeFunction = tab.dataset.function;
      renderTabs();
      renderFlow(activeFunction);
    });
  });
}

function convert() {
  const result = validateCode(editor.value);
  setValidation(result);
  if (!result.ok) return;
  renderTabs();
  const current = activeFunction;
  renderFlow(extractFunctions(editor.value).some(f => f.name === current) || current === "main" ? current : "main");
}

function setZoom(value) {
  zoom = Math.max(.01, Math.min(5, value));
  applyCanvasTransform();
  $("#zoomLabel").textContent = `${Math.round(zoom * 100)}%`;
}

function applyCanvasTransform() {
  grid.style.transform = `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoom})`;
}

stage.addEventListener("pointerdown", e => {
  if (e.target.closest(".node")) return;
  draggingCanvas = true;
  dragStart = { x: e.clientX, y: e.clientY };
  panStart = { ...pan };
  stage.classList.add("dragging");
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener("pointermove", e => {
  if (!draggingCanvas) return;
  pan.x = panStart.x + e.clientX - dragStart.x;
  pan.y = panStart.y + e.clientY - dragStart.y;
  applyCanvasTransform();
});
stage.addEventListener("pointerup", () => {
  draggingCanvas = false;
  stage.classList.remove("dragging");
});
stage.addEventListener("wheel", e => {
  e.preventDefault();
  setZoom(zoom + (e.deltaY < 0 ? .08 : -.08));
}, { passive: false });

$("#zoomIn").addEventListener("click", () => setZoom(zoom + .1));
$("#zoomOut").addEventListener("click", () => setZoom(zoom - .1));
$("#zoomReset").addEventListener("click", () => { pan = {x: 0, y: 0}; setZoom(1); });
$("#fitBtn").addEventListener("click", () => {
  pan = {x: 0, y: 0};
  const { width, height } = svg.viewBox.baseVal;
  const fitZoom = Math.min(1, stage.clientWidth / width, stage.clientHeight / height) * .9;
  setZoom(fitZoom);
});

editor.addEventListener("input", () => {
  updateEditorMetrics();
  setValidation(validateCode(editor.value));
});
editor.addEventListener("scroll", () => {
  lineNumbers.scrollTop = editor.scrollTop;
});
editor.addEventListener("keydown", e => {
  if (e.key === "Tab") {
    e.preventDefault();
    const start = editor.selectionStart, end = editor.selectionEnd;
    editor.value = editor.value.slice(0, start) + "    " + editor.value.slice(end);
    editor.selectionStart = editor.selectionEnd = start + 4;
    updateEditorMetrics();
  }
});

$("#templateSelect").addEventListener("change", e => {
  editor.value = templates[e.target.value];
  updateEditorMetrics();
  convert();
});
$("#convertBtn").addEventListener("click", convert);
$("#uploadBtn").addEventListener("click", () => $("#fileInput").click());
$("#fileInput").addEventListener("change", e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    editor.value = reader.result;
    updateEditorMetrics();
    convert();
  };
  reader.readAsText(file);
});
$("#themeBtn").addEventListener("click", () => document.body.classList.toggle("dark"));

$("#exportBtn").addEventListener("click", e => {
  e.stopPropagation();
  $("#exportMenu").classList.toggle("open");
});
document.addEventListener("click", () => $("#exportMenu").classList.remove("open"));

function serializeSvg() {
  const clone = svg.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = "text{font-family:Segoe UI,Arial,sans-serif}";
  clone.insertBefore(style, clone.firstChild);
  return new XMLSerializer().serializeToString(clone);
}

$("#exportMenu").addEventListener("click", e => {
  const type = e.target.dataset.export;
  if (!type) return;
  $("#exportMenu").classList.remove("open");
  if (type === "svg") {
    downloadBlob(new Blob([serializeSvg()], { type: "image/svg+xml" }), `flowchart-${activeFunction}.svg`);
  } else if (type === "png") {
    const svgBlob = new Blob([serializeSvg()], { type: "image/svg+xml" });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 1800; canvas.height = 1520;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#f7f9fc";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => downloadBlob(blob, `flowchart-${activeFunction}.png`), "image/png");
    };
    img.src = url;
  } else if (type === "pdf") {
    window.print();
  }
});

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

editor.value = templates.branch;
updateEditorMetrics();
convert();
