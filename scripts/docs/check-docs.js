#!/usr/bin/env node
'use strict';
/**
 * CredX documentation checker (CX-A.01).
 * Node.js built-ins only (fs, path). CommonJS. No package.json needed.
 *
 * Usage: node scripts/docs/check-docs.js [rootDir=docs]
 * Output: one line per problem as `file:line: LEVEL message`, then
 *         `files=N errors=N warnings=N notices=N`. Exit 1 if errors > 0.
 * See scripts/docs/README.md for what each check means.
 */
const fs = require('fs');
const path = require('path');

const MERMAID_TYPES = ['flowchart', 'graph', 'sequenceDiagram', 'stateDiagram-v2', 'erDiagram', 'classDiagram', 'gantt'];
const ADR_HEADINGS = ['Status', 'Date', 'Context', 'Decision', 'Alternatives considered', 'Advantages',
  'Disadvantages', 'Risks', 'Consequences', 'Related requirements', 'Related open decisions'];
const FORBIDDEN = [
  ['TypeScript', /\bTypeScript\b/i],
  ['.ts/.tsx file extension', /\.tsx?\b/],
  ['Next.js', /\bNext\.js\b/i],
  ['NestJS', /\bNestJS\b/i],
  ['Redux', /\bRedux\b/i],
  ['LangChain', /\bLangChain\b/i],
  ['OpenAI', /\bOpenAI\b/i],
  ['RAG', /\bRAG\b/],
  ['OpenCV', /\bOpenCV\b/i],
  ['LLM', /\bLLMs?\b/],
  ['GPT', /\bGPT\b/],
];
const NEGATION = /\b(no|not|never|exclude|excluded|forbidden|restrictions?)\b|\bout of scope\b/i;
const REQ_ID = /\b(N?FR-[A-Z]+-\d{2})\b/g;
const REQ_DEF = /^\s*\|\s*(N?FR-[A-Z]+-\d{2})\s*\|/;

const counts = { errors: 0, warnings: 0, notices: 0 };

function display(p) {
  return (path.relative(process.cwd(), p) || p).split(path.sep).join('/');
}

function report(level, file, line, message) {
  if (level === 'ERROR') counts.errors++;
  else if (level === 'WARNING') counts.warnings++;
  else counts.notices++;
  console.log(`${display(file)}:${line}: ${level} ${message}`);
}

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    report('ERROR', dir, 0, `cannot read directory (${e.code || e.message})`);
    return out;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(full);
  }
  return out;
}

function loadDoc(file, root) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
    const lines = text.split(/\r?\n/);
    return { file, rel, lines, fences: parseFences(lines) };
  } catch (e) {
    report('ERROR', file, 0, `cannot read file (${e.code || e.message})`);
    return null;
  }
}

// Finds fenced code blocks (``` or ~~~, up to 3 spaces of indent) and marks lines inside them.
function parseFences(lines) {
  const blocks = [];
  const inside = new Array(lines.length).fill(false);
  let open = null;
  lines.forEach((line, i) => {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open) {
      inside[i] = true;
      if (m && m[1][0] === open.ch && m[1].length >= open.len && m[2].trim() === '') {
        open.end = i;
        blocks.push(open);
        open = null;
      }
      return;
    }
    if (!m || (m[1][0] === '`' && m[2].includes('`'))) return;
    open = { start: i, end: null, ch: m[1][0], len: m[1].length, info: (m[2].trim().split(/\s+/)[0] || '').toLowerCase() };
    inside[i] = true;
  });
  return { blocks, unclosed: open, inside };
}

// (a) Relative Markdown links must resolve to an existing file.
function checkLinks(doc) {
  const linkRe = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  doc.lines.forEach((raw, i) => {
    if (doc.fences.inside[i]) return;
    const line = raw.replace(/(`+)[^`]*?\1/g, '');
    let m;
    while ((m = linkRe.exec(line)) !== null) {
      let target = m[1];
      if (/^(https?:|mailto:)/i.test(target) || target.startsWith('#')) continue;
      target = target.split('#')[0].split('?')[0];
      try { target = decodeURIComponent(target); } catch (e) { /* keep raw target */ }
      const resolved = target.startsWith('/')
        ? path.join(process.cwd(), target)
        : path.resolve(path.dirname(doc.file), target);
      if (!fs.existsSync(resolved)) report('ERROR', doc.file, i + 1, `broken link: ${m[1]} (resolved to ${display(resolved)})`);
    }
  });
}

// (b) Code fences must be balanced.
function checkFenceBalance(doc) {
  const open = doc.fences.unclosed;
  if (open) report('ERROR', doc.file, open.start + 1, `unclosed code fence (${open.ch.repeat(open.len)}${open.info}) opened here`);
}

// (c) Mermaid blocks must be non-empty and start with a known diagram type.
function checkMermaid(doc) {
  for (const block of doc.fences.blocks) {
    if (block.info !== 'mermaid') continue;
    const body = doc.lines.slice(block.start + 1, block.end);
    const idx = body.findIndex((l) => l.trim() !== '');
    if (idx === -1) {
      report('ERROR', doc.file, block.start + 1, 'empty mermaid block');
      continue;
    }
    const first = body[idx].trim();
    const ok = MERMAID_TYPES.some((t) => first === t || (first.startsWith(t) && /\s/.test(first[t.length])));
    if (!ok) report('ERROR', doc.file, block.start + idx + 2, `mermaid block starts with "${first.split(/\s+/)[0]}"; expected one of ${MERMAID_TYPES.join(', ')}`);
  }
}

// (d) Every ADR (docs/adr/NNNN-*.md, not the template) has an H1 title and all template headings.
function checkAdr(doc) {
  if (!/^adr\/\d{4}-.+\.md$/i.test(doc.rel) || /^adr\/0000-template\.md$/i.test(doc.rel)) return;
  const headings = [];
  doc.lines.forEach((line, i) => {
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m && !doc.fences.inside[i]) headings.push({ level: m[1].length, text: m[2].trim().toLowerCase() });
  });
  if (!headings.some((h) => h.level === 1)) report('ERROR', doc.file, 1, 'ADR is missing its title (H1) heading');
  for (const name of ADR_HEADINGS) {
    if (!headings.some((h) => h.text === name.toLowerCase())) report('ERROR', doc.file, 1, `ADR is missing heading "${name}"`);
  }
}

// (e) Every FR/NFR ID referenced in docs/ (outside the blueprint) is defined in product/04-requirements.md.
function checkRequirementIds(docs, root) {
  const reqFile = path.join(root, 'product', '04-requirements.md');
  if (!fs.existsSync(reqFile)) {
    report('NOTICE', reqFile, 0, 'not found; requirement ID check skipped');
    return;
  }
  const reqDoc = docs.find((d) => d.file === reqFile) || loadDoc(reqFile, root);
  if (!reqDoc) return;
  const defined = new Set();
  reqDoc.lines.forEach((line) => {
    const m = REQ_DEF.exec(line);
    if (m) defined.add(m[1]);
  });
  for (const doc of docs) {
    if (doc.file === reqFile || doc.rel.startsWith('blueprint/')) continue;
    doc.lines.forEach((line, i) => {
      for (const m of line.matchAll(REQ_ID)) {
        if (!defined.has(m[1])) report('ERROR', doc.file, i + 1, `requirement ID ${m[1]} is not defined in ${display(reqFile)}`);
      }
    });
  }
}

// (f) Forbidden technology mentions, unless the same line marks them as excluded.
function checkForbidden(doc) {
  if (doc.rel.startsWith('blueprint/')) return;
  doc.lines.forEach((line, i) => {
    if (NEGATION.test(line)) return;
    for (const [name, re] of FORBIDDEN) {
      if (re.test(line)) report('WARNING', doc.file, i + 1, `forbidden technology mention: ${name}`);
    }
  });
}

function main() {
  const root = path.resolve(process.argv[2] || 'docs');
  let isDir = false;
  try { isDir = fs.statSync(root).isDirectory(); } catch (e) { isDir = false; }
  if (!isDir) {
    report('ERROR', root, 0, 'docs root not found or not a directory');
    console.log(`files=0 errors=${counts.errors} warnings=${counts.warnings} notices=${counts.notices}`);
    process.exitCode = 1;
    return;
  }
  const files = walk(root, []).sort();
  const docs = files.map((f) => loadDoc(f, root)).filter(Boolean);
  for (const doc of docs) {
    checkLinks(doc);
    checkFenceBalance(doc);
    checkMermaid(doc);
    checkAdr(doc);
    checkForbidden(doc);
  }
  checkRequirementIds(docs, root);
  console.log(`files=${files.length} errors=${counts.errors} warnings=${counts.warnings} notices=${counts.notices}`);
  process.exitCode = counts.errors > 0 ? 1 : 0;
}

main();
