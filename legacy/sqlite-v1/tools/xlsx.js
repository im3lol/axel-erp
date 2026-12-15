// Minimal reader for an unzipped .xlsx folder (used only for the one-time migration from the Google Sheets export).
const fs = require('fs');
const path = require('path');

const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');

function openBook(root) {
  const wb = fs.readFileSync(path.join(root, 'xl/workbook.xml'), 'utf8');
  const rels = fs.readFileSync(path.join(root, 'xl/_rels/workbook.xml.rels'), 'utf8');
  const relMap = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0]), t = /Target="([^"]+)"/.exec(m[0]);
    if (id && t) relMap[id[1]] = t[1];
  }
  const sheets = {};
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    sheets[un(/name="([^"]+)"/.exec(m[0])[1])] = path.join(root, 'xl', relMap[/r:id="([^"]+)"/.exec(m[0])[1]].replace(/^\/xl\//, ''));
  }
  const strings = [];
  const ssPath = path.join(root, 'xl/sharedStrings.xml');
  if (fs.existsSync(ssPath)) {
    const ss = fs.readFileSync(ssPath, 'utf8');
    for (const si of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      let s = '';
      for (const t of si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) s += un(t[1]);
      strings.push(s);
    }
  }
  return { sheets, strings };
}

const colIndex = letters => { let n = 0; for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

// Returns rows as sparse arrays of cached values (strings, numbers, or undefined for empty/error cells).
function readSheet(book, name) {
  const file = book.sheets[name];
  if (!file) throw new Error('Sheet not found: ' + name);
  const xml = fs.readFileSync(file, 'utf8');
  const rows = [];
  for (const c of xml.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const body = c[4];
    if (!body) continue;
    const type = (/\bt="([^"]+)"/.exec(c[3]) || [])[1] || 'n';
    let val;
    if (type === 'inlineStr') {
      const t = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body);
      val = t ? un(t[1]) : undefined;
    } else {
      const v = /<v>([\s\S]*?)<\/v>/.exec(body);
      if (!v) continue;
      if (type === 's') val = book.strings[+v[1]];
      else if (type === 'str') val = un(v[1]);
      else if (type === 'e') continue;
      else if (type === 'b') val = v[1] === '1';
      else val = +v[1];
    }
    if (val === undefined || val === '') continue;
    const r = +c[2] - 1;
    (rows[r] = rows[r] || [])[colIndex(c[1])] = val;
  }
  for (let i = 0; i < rows.length; i++) rows[i] = rows[i] || [];
  return rows;
}

module.exports = { openBook, readSheet, colIndex };
