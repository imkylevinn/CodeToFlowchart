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
let selectedEdgeIndex = null;
let edgeInteraction = null;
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

function getNodeVertices(node) {
  const shape = node.querySelector("rect,polygon,circle");
  const box = shape.getBBox();
  const translation = getNodeTranslation(node);
  if (shape.tagName.toLowerCase() === "polygon") {
    const coordinates = shape.getAttribute("points").trim().split(/[\s,]+/).map(Number);
    const vertices = [];
    for (let i = 0; i < coordinates.length; i += 2) {
      vertices.push({ x: coordinates[i] + translation.x, y: coordinates[i + 1] + translation.y });
    }
    return vertices;
  }
  return [
    { x: box.x + translation.x, y: box.y + translation.y },
    { x: box.x + box.width + translation.x, y: box.y + translation.y },
    { x: box.x + box.width + translation.x, y: box.y + box.height + translation.y },
    { x: box.x + translation.x, y: box.y + box.height + translation.y }
  ];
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

  const vertices = getNodeVertices(node);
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

function getNodeBoundaryPoint(node, point) {
  const translation = getNodeTranslation(node);
  const vertices = getNodeVertices(node);
  let nearest = null;
  for (let i = 0; i < vertices.length; i++) {
    const start = vertices[i];
    const end = vertices[(i + 1) % vertices.length];
    const segment = { x: end.x - start.x, y: end.y - start.y };
    const lengthSquared = segment.x * segment.x + segment.y * segment.y;
    const projection = lengthSquared
      ? Math.max(0, Math.min(1, ((point.x - start.x) * segment.x + (point.y - start.y) * segment.y) / lengthSquared))
      : 0;
    const candidate = {
      x: start.x + segment.x * projection,
      y: start.y + segment.y * projection
    };
    const distanceSquared = (point.x - candidate.x) ** 2 + (point.y - candidate.y) ** 2;
    if (!nearest || distanceSquared < nearest.distanceSquared) {
      nearest = { ...candidate, distanceSquared };
    }
  }
  return { x: nearest.x - translation.x, y: nearest.y - translation.y };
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
  const routeTemplate = edge.editedPoints || edge.points;
  const innerPoints = routeTemplate.slice(1, -1);
  const sourceTranslation = getNodeTranslation(sourceNode);
  const targetTranslation = getNodeTranslation(targetNode);
  const start = edge.sourcePort
    ? { x: edge.sourcePort.x + sourceTranslation.x, y: edge.sourcePort.y + sourceTranslation.y }
    : null;
  const end = edge.targetPort
    ? { x: edge.targetPort.x + targetTranslation.x, y: edge.targetPort.y + targetTranslation.y }
    : null;
  if (!innerPoints.length) {
    const startPoint = start || getNodePort(sourceNode, targetCenter);
    const endPoint = end || getNodePort(targetNode, sourceCenter);
    const startAxis = getPortAxis(sourceCenter, startPoint);
    const endAxis = getPortAxis(targetCenter, endPoint);
    const points = [startPoint];

    if (startAxis === "horizontal" && endAxis === "horizontal") {
      const middleX = (startPoint.x + endPoint.x) / 2;
      appendEdgePoint(points, { x: middleX, y: startPoint.y });
      appendEdgePoint(points, { x: middleX, y: endPoint.y });
    } else if (startAxis === "vertical" && endAxis === "vertical") {
      const middleY = (startPoint.y + endPoint.y) / 2;
      appendEdgePoint(points, { x: startPoint.x, y: middleY });
      appendEdgePoint(points, { x: endPoint.x, y: middleY });
    } else if (startAxis === "horizontal") {
      appendEdgePoint(points, { x: endPoint.x, y: startPoint.y });
    } else {
      appendEdgePoint(points, { x: startPoint.x, y: endPoint.y });
    }
    appendEdgePoint(points, endPoint);
    return simplifyEdgePoints(points);
  }

  const firstAnchor = innerPoints[0];
  const lastAnchor = innerPoints[innerPoints.length - 1];
  const startPoint = start || getNodePort(sourceNode, firstAnchor);
  const endPoint = end || getNodePort(targetNode, lastAnchor);
  const points = [];
  appendEdgePoint(points, startPoint);

  if (getPortAxis(sourceCenter, startPoint) === "horizontal") {
    appendEdgePoint(points, { x: firstAnchor.x, y: startPoint.y });
  } else {
    appendEdgePoint(points, { x: startPoint.x, y: firstAnchor.y });
  }
  innerPoints.forEach(point => appendEdgePoint(points, point));

  if (getPortAxis(targetCenter, endPoint) === "horizontal") {
    appendEdgePoint(points, { x: endPoint.x, y: lastAnchor.y });
  } else {
    appendEdgePoint(points, { x: lastAnchor.x, y: endPoint.y });
  }
  appendEdgePoint(points, endPoint);
  return simplifyEdgePoints(points);
}

function getEdgeLabelAnchor(points, position) {
  const totalLength = points.slice(1).reduce((length, point, index) =>
    length + Math.hypot(point.x - points[index].x, point.y - points[index].y), 0);
  let distanceBeforeSegment = 0;
  let nearest = null;

  for (let index = 0; index < points.length - 1; index++) {
    const start = points[index];
    const end = points[index + 1];
    const segmentX = end.x - start.x;
    const segmentY = end.y - start.y;
    const segmentLength = Math.hypot(segmentX, segmentY);
    const projection = segmentLength
      ? Math.max(0, Math.min(1, ((position.x - start.x) * segmentX + (position.y - start.y) * segmentY) / (segmentLength * segmentLength)))
      : 0;
    const projected = { x: start.x + segmentX * projection, y: start.y + segmentY * projection };
    const distanceSquared = (position.x - projected.x) ** 2 + (position.y - projected.y) ** 2;

    if (!nearest || distanceSquared < nearest.distanceSquared) {
      nearest = {
        distanceSquared,
        distance: distanceBeforeSegment + segmentLength * projection,
        x: projected.x,
        y: projected.y
      };
    }
    distanceBeforeSegment += segmentLength;
  }

  return {
    ratio: totalLength ? nearest.distance / totalLength : 0.5,
    offsetX: position.x - nearest.x,
    offsetY: position.y - nearest.y
  };
}

function getEdgeLabelPosition(points, anchor) {
  const totalLength = points.slice(1).reduce((length, point, index) =>
    length + Math.hypot(point.x - points[index].x, point.y - points[index].y), 0);
  let distance = totalLength * anchor.ratio;

  for (let index = 0; index < points.length - 1; index++) {
    const start = points[index];
    const end = points[index + 1];
    const segmentLength = Math.hypot(end.x - start.x, end.y - start.y);
    if (distance <= segmentLength || index === points.length - 2) {
      const ratio = segmentLength ? Math.min(1, distance / segmentLength) : 0;
      return {
        x: start.x + (end.x - start.x) * ratio + anchor.offsetX,
        y: start.y + (end.y - start.y) * ratio + anchor.offsetY
      };
    }
    distance -= segmentLength;
  }

  return { x: points[0].x + anchor.offsetX, y: points[0].y + anchor.offsetY };
}

function moveEdgeSegment(points, segmentIndex, deltaX, deltaY) {
  const moved = points.map(point => ({ ...point }));
  const lastSegment = moved.length - 2;
  const start = moved[segmentIndex];
  const end = moved[segmentIndex + 1];
  const isVertical = Math.abs(start.x - end.x) < 0.001;

  if (segmentIndex === 0 && segmentIndex === lastSegment) {
    if (isVertical) {
      const x = start.x + deltaX;
      return simplifyEdgePoints([
        start,
        { x, y: start.y },
        { x, y: end.y },
        end
      ]);
    }
    const y = start.y + deltaY;
    return simplifyEdgePoints([
      start,
      { x: start.x, y },
      { x: end.x, y },
      end
    ]);
  }

  if (isVertical) {
    if (segmentIndex === 0) {
      moved[1].x += deltaX;
      moved.splice(1, 0, { x: moved[1].x, y: moved[0].y });
    } else if (segmentIndex === lastSegment) {
      moved[segmentIndex].x += deltaX;
      moved.splice(segmentIndex + 1, 0, { x: moved[segmentIndex + 1].x, y: moved[segmentIndex].y });
    } else {
      moved[segmentIndex].x += deltaX;
      moved[segmentIndex + 1].x += deltaX;
    }
  } else if (segmentIndex === 0) {
    moved[1].y += deltaY;
    moved.splice(1, 0, { x: moved[0].x, y: moved[1].y });
  } else if (segmentIndex === lastSegment) {
    moved[segmentIndex].y += deltaY;
    moved.splice(segmentIndex + 1, 0, { x: moved[segmentIndex + 1].x, y: moved[segmentIndex].y });
  } else {
    moved[segmentIndex].y += deltaY;
    moved[segmentIndex + 1].y += deltaY;
  }
  return simplifyEdgePoints(moved);
}

function moveEdgeWaypoint(points, pointIndex, deltaX, deltaY) {
  const moved = points.map(point => ({ ...point }));
  const previousIndex = pointIndex - 1;
  const nextIndex = pointIndex + 1;
  const previousVertical = Math.abs(moved[previousIndex].x - moved[pointIndex].x) < 0.001;
  const nextVertical = Math.abs(moved[pointIndex].x - moved[nextIndex].x) < 0.001;
  let x = moved[pointIndex].x + deltaX;
  let y = moved[pointIndex].y + deltaY;

  if (previousIndex === 0) {
    if (previousVertical) x = moved[previousIndex].x;
    else y = moved[previousIndex].y;
  }
  if (nextIndex === moved.length - 1) {
    if (nextVertical) x = moved[nextIndex].x;
    else y = moved[nextIndex].y;
  }
  moved[pointIndex] = { x, y };

  if (previousIndex > 0) {
    if (previousVertical) moved[previousIndex].x = x;
    else moved[previousIndex].y = y;
  }
  if (nextIndex < moved.length - 1) {
    if (nextVertical) moved[nextIndex].x = x;
    else moved[nextIndex].y = y;
  }
  return simplifyEdgePoints(moved);
}

function findNearestEdgeSegment(points, point) {
  let nearestIndex = 0;
  let nearestDistance = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    const horizontal = Math.abs(start.y - end.y) < 0.001;
    const nearestPoint = horizontal
      ? { x: Math.max(Math.min(point.x, Math.max(start.x, end.x)), Math.min(start.x, end.x)), y: start.y }
      : { x: start.x, y: Math.max(Math.min(point.y, Math.max(start.y, end.y)), Math.min(start.y, end.y)) };
    const distance = Math.hypot(point.x - nearestPoint.x, point.y - nearestPoint.y);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = i;
    }
  }
  return nearestIndex;
}

function renderFlow(name) {
  activeFunction = name;
  selectedEdgeIndex = null;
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
    const points = parseEdgePoints(d);
    const edge = { d, sourceIndex, targetIndex, points, currentPoints: points, sourcePort: null, targetPort: null };
    if (label) {
      edge.label = {
        text: label,
        anchor,
        position: getEdgeLabelAnchor(points, { x: labelX, y: labelY })
      };
    }
    edges.push(edge);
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
  for (let index = 0; index < edges.length; index++) {
    const edge = edges[index];
    html += `<path class="flow-edge-hit" data-edge-index="${index}" d="${edge.d}" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke"><title>Klik panah, lalu seret segmen atau titik belok untuk mengubah jalurnya</title></path>`;
    html += `<path class="flow-edge" data-edge-index="${index}" d="${edge.d}" fill="none" stroke="#9ba7ba" stroke-width="1.5" marker-end="url(#arrow)" pointer-events="none"/>`;
  }
  for (let index = 0; index < edges.length; index++) {
    const edge = edges[index];
    if (!edge.label) continue;
    const position = getEdgeLabelPosition(edge.currentPoints, edge.label.position);
    html += `<text class="flow-edge-label" data-edge-index="${index}" x="${position.x}" y="${position.y}" text-anchor="${edge.label.anchor}" font-size="9" font-weight="700" fill="#65738a">${edge.label.text}</text>`;
  }
  for (let index = 0; index < flatNodes.length; index++) {
    const node = flatNodes[index];
    const pos = positions.get(node);
    html += shapeMarkup(node, pos.x, pos.y, pos.w, pos.h, index);
  }
  html += `<g id="edgeEditorOverlay"></g>`;

  svg.innerHTML = html;
  bindNodeDrag(edges);
}

function bindNodeDrag(edges) {
  const nodes = Array.from(svg.querySelectorAll(".node"));
  const nodesByIndex = new Map(nodes.map(node => [Number(node.dataset.index), node]));
  const edgeElements = svg.querySelectorAll(".flow-edge");
  const edgeHitElements = svg.querySelectorAll(".flow-edge-hit");
  const edgeLabelElements = new Map(Array.from(svg.querySelectorAll(".flow-edge-label"))
    .map(label => [Number(label.dataset.edgeIndex), label]));
  const edgeEditorOverlay = svg.querySelector("#edgeEditorOverlay");
  const interaction = {
    arrowDrag: null,
    onPointerMove: null,
    onPointerUp: null
  };
  edgeInteraction = interaction;

  const eventToSvgPoint = e => {
    const point = svg.createSVGPoint();
    point.x = e.clientX;
    point.y = e.clientY;
    return point.matrixTransform(svg.getScreenCTM().inverse());
  };

  const updateEdgeDisplay = (edgeIndex, points, manualEdit = false) => {
    const edge = edges[edgeIndex];
    edge.currentPoints = simplifyEdgePoints(points);
    if (manualEdit) edge.editedPoints = edge.currentPoints.map(point => ({ ...point }));
    const d = serializeEdgePoints(edge.currentPoints);
    edgeElements[edgeIndex].setAttribute("d", d);
    edgeHitElements[edgeIndex].setAttribute("d", d);
    if (edge.label) {
      const position = getEdgeLabelPosition(edge.currentPoints, edge.label.position);
      const label = edgeLabelElements.get(edgeIndex);
      label.setAttribute("x", position.x);
      label.setAttribute("y", position.y);
    }
  };

  const renderEdgeEditor = () => {
    edgeElements.forEach((path, index) => {
      path.classList.toggle("selected", index === selectedEdgeIndex);
    });
    edgeEditorOverlay.innerHTML = "";
    if (selectedEdgeIndex === null) return;

    const edge = edges[selectedEdgeIndex];
    const points = edge.currentPoints;
    const source = points[0];
    const target = points[points.length - 1];
    const endpointHandles = `
      <g class="edge-endpoint" data-endpoint="source"><circle class="edge-endpoint-hit" cx="${source.x}" cy="${source.y}" r="12"/><circle class="edge-endpoint-dot" cx="${source.x}" cy="${source.y}" r="4"/><title>Seret pangkal panah di sepanjang tepi node</title></g>
      <g class="edge-endpoint" data-endpoint="target"><circle class="edge-endpoint-hit" cx="${target.x}" cy="${target.y}" r="12"/><circle class="edge-endpoint-dot" cx="${target.x}" cy="${target.y}" r="4"/><title>Seret ujung panah di sepanjang tepi node</title></g>`;
    const waypointHandles = points.map((point, index) => {
      if (index === 0 || index === points.length - 1) return "";
      const previousVertical = Math.abs(points[index - 1].x - point.x) < 0.001;
      const nextVertical = Math.abs(point.x - points[index + 1].x) < 0.001;
      const locksX = (index === 1 && previousVertical) || (index === points.length - 2 && nextVertical);
      const locksY = (index === 1 && !previousVertical) || (index === points.length - 2 && !nextVertical);
      if (locksX && locksY) return "";
      return `<g class="edge-waypoint" data-point-index="${index}"><circle class="edge-waypoint-hit" cx="${point.x}" cy="${point.y}" r="12"/><circle class="edge-waypoint-dot" cx="${point.x}" cy="${point.y}" r="4"/><title>Seret titik belok</title></g>`;
    }).join("");
    edgeEditorOverlay.innerHTML = endpointHandles + waypointHandles;

    edgeEditorOverlay.querySelectorAll(".edge-endpoint").forEach(handle => {
      handle.addEventListener("pointerdown", e => {
        e.preventDefault();
        e.stopPropagation();
        const edgeIndex = selectedEdgeIndex;
        interaction.arrowDrag = {
          type: "endpoint",
          edgeIndex,
          endpoint: handle.dataset.endpoint,
          startPoint: eventToSvgPoint(e),
          startPoints: edges[edgeIndex].currentPoints.map(point => ({ ...point }))
        };
        svg.setPointerCapture(e.pointerId);
      });
    });

    edgeEditorOverlay.querySelectorAll(".edge-waypoint").forEach(handle => {
      handle.addEventListener("pointerdown", e => {
        e.preventDefault();
        e.stopPropagation();
        const edgeIndex = selectedEdgeIndex;
        interaction.arrowDrag = {
          type: "waypoint",
          edgeIndex,
          pointIndex: Number(handle.dataset.pointIndex),
          startPoint: eventToSvgPoint(e),
          startPoints: edges[edgeIndex].currentPoints.map(point => ({ ...point }))
        };
        svg.setPointerCapture(e.pointerId);
      });
    });
  };

  edgeHitElements.forEach((path, edgeIndex) => {
    path.addEventListener("pointerdown", e => {
      e.preventDefault();
      e.stopPropagation();
      selectedEdgeIndex = edgeIndex;
      renderEdgeEditor();
      interaction.arrowDrag = {
        type: "segment",
        edgeIndex,
        segmentIndex: findNearestEdgeSegment(edges[edgeIndex].currentPoints, eventToSvgPoint(e)),
        startPoint: eventToSvgPoint(e),
        startPoints: edges[edgeIndex].currentPoints.map(point => ({ ...point }))
      };
      svg.setPointerCapture(e.pointerId);
    });
  });

  interaction.onPointerMove = e => {
    if (!interaction.arrowDrag) return;
    const arrowDrag = interaction.arrowDrag;
    const point = eventToSvgPoint(e);
    const deltaX = point.x - arrowDrag.startPoint.x;
    const deltaY = point.y - arrowDrag.startPoint.y;
    if (Math.abs(deltaX) < 0.25 && Math.abs(deltaY) < 0.25) return;

    if (arrowDrag.type === "endpoint") {
      const edge = edges[arrowDrag.edgeIndex];
      const nodeIndex = arrowDrag.endpoint === "source" ? edge.sourceIndex : edge.targetIndex;
      const node = nodesByIndex.get(nodeIndex);
      const port = getNodeBoundaryPoint(node, point);
      if (arrowDrag.endpoint === "source") edge.sourcePort = port;
      else edge.targetPort = port;
      updateEdgeDisplay(arrowDrag.edgeIndex, routeEdge(
        edge,
        nodesByIndex.get(edge.sourceIndex),
        nodesByIndex.get(edge.targetIndex)
      ));
    } else {
      const points = arrowDrag.type === "waypoint"
        ? moveEdgeWaypoint(arrowDrag.startPoints, arrowDrag.pointIndex, deltaX, deltaY)
        : moveEdgeSegment(arrowDrag.startPoints, arrowDrag.segmentIndex, deltaX, deltaY);
      updateEdgeDisplay(arrowDrag.edgeIndex, points, true);
    }
    renderEdgeEditor();
  };

  interaction.onPointerUp = e => {
    if (!interaction.arrowDrag) return;
    interaction.arrowDrag = null;
    if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
  };

  svg.querySelectorAll(".node").forEach(nodeEl => {
    let offset = null;
    nodeEl.addEventListener("pointerdown", e => {
      e.stopPropagation();
      if (selectedEdgeIndex !== null) {
        selectedEdgeIndex = null;
        renderEdgeEditor();
      }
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
      let selectedEdgeUpdated = false;
      edges.forEach((edge, edgeIndex) => {
        if (edge.sourceIndex !== nodeIndex && edge.targetIndex !== nodeIndex) return;

        const sourceNode = nodesByIndex.get(edge.sourceIndex);
        const targetNode = nodesByIndex.get(edge.targetIndex);
        updateEdgeDisplay(edgeIndex, routeEdge(edge, sourceNode, targetNode));
        if (edgeIndex === selectedEdgeIndex) selectedEdgeUpdated = true;
      });
      if (selectedEdgeUpdated) renderEdgeEditor();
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
  if (!result.ok) {
    setWorkspaceView("editor");
    return;
  }
  renderTabs();
  const current = activeFunction;
  renderFlow(extractFunctions(editor.value).some(f => f.name === current) || current === "main" ? current : "main");
  setWorkspaceView("canvas");
}

function setWorkspaceView(view) {
  const workspace = $(".workspace");
  workspace.classList.toggle("mobile-view-editor", view === "editor");
  workspace.classList.toggle("mobile-view-canvas", view === "canvas");
  document.querySelectorAll(".view-switch").forEach(button => {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

document.querySelectorAll(".view-switch").forEach(button => {
  button.addEventListener("click", () => setWorkspaceView(button.dataset.view));
});

function setZoom(value) {
  zoom = Math.max(.01, Math.min(5, value));
  applyCanvasTransform();
  $("#zoomLabel").textContent = `${Math.round(zoom * 100)}%`;
}

function applyCanvasTransform() {
  grid.style.transform = `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoom})`;
}

svg.addEventListener("pointermove", e => {
  if (edgeInteraction) edgeInteraction.onPointerMove(e);
});
svg.addEventListener("pointerup", e => {
  if (edgeInteraction) edgeInteraction.onPointerUp(e);
});

stage.addEventListener("pointerdown", e => {
  if (e.target.closest(".node, .flow-edge-hit, .edge-waypoint-hit, .edge-endpoint-hit")) return;
  if (selectedEdgeIndex !== null) {
    selectedEdgeIndex = null;
    const overlay = svg.querySelector("#edgeEditorOverlay");
    overlay.innerHTML = "";
    svg.querySelectorAll(".flow-edge").forEach(path => path.classList.remove("selected"));
  }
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
  clone.querySelector("#edgeEditorOverlay").remove();
  clone.querySelectorAll(".flow-edge-hit").forEach(path => path.remove());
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
