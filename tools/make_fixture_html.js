'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { buildMuseDom } = require('../test/fixtures/muse-dom');

const VOID = new Set(['meta', 'link', 'input', 'br', 'img', 'hr']);

function escapeText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(value) {
  return escapeText(value).replace(/"/g, '&quot;');
}

function serialize(node) {
  if (!node) return '';
  if (node.nodeType === 3) return escapeText(node.textContent);
  if (node.tagName === '#DOCUMENT') return node.children.map(serialize).join('');
  const tag = String(node.tagName).toLowerCase();
  const attrs = [];
  for (const [name, value] of node.attributes) {
    attrs.push(value === '' ? name : name + '="' + escapeAttr(value) + '"');
  }
  const open = '<' + tag + (attrs.length ? ' ' + attrs.join(' ') : '') + '>';
  if (VOID.has(tag)) return open;
  return open + node.children.map(serialize).join('') + '</' + tag + '>';
}

const doc = buildMuseDom({ pathname: '/c/conv-alpha-123' });
const html = '<!DOCTYPE html>\n' + serialize(doc.documentElement) + '\n';
const out = path.join(__dirname, '..', 'test', 'fixtures', 'muse-page.html');
fs.writeFileSync(out, html);
console.log('wrote', out, html.length, 'bytes');
