'use strict';
// A small Markdown reader for the models' answers. Everything is escaped first, so the only markup on the page is
// the markup made here: paragraphs, headings, lists, quotes, tables, code (with its language), bold, italics,
// inline code, and links (http and https only, opened in a new tab).

(function () {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    const links = [];
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => { links.push([t, u]); return '\u0001' + (links.length - 1) + '\u0001'; });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => '<a href="' + links[+i][1] + '" target="_blank" rel="noopener noreferrer">' + links[+i][0] + '</a>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + codes[+i] + '</code>');
  }

  function table(rows) {
    const cells = (r) => r.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
    const head = cells(rows[0]);
    const align = cells(rows[1]).map((c) => /^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : '');
    const th = head.map((c, i) => '<th' + (align[i] ? ' class="a-' + align[i] + '"' : '') + '>' + inline(c) + '</th>').join('');
    const body = rows.slice(2).map((r) => '<tr>' + cells(r).map((c, i) => '<td' + (align[i] ? ' class="a-' + align[i] + '"' : '') + '>' + inline(c) + '</td>').join('') + '</tr>').join('');
    return '<div class="md-table"><table><thead><tr>' + th + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  function render(text) {
    const lines = esc(String(text || '').replace(/\r\n?/g, '\n')).split('\n');
    const out = [];
    let para = [];
    const flush = () => { if (para.length) { out.push('<p>' + inline(para.join('\n')).replace(/\n/g, '<br>') + '</p>'); para = []; } };
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const fence = ln.match(/^\s*```\s*([\w+#.-]*)\s*$/);
      if (fence) {
        flush();
        const body = [];
        i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
        out.push('<pre data-lang="' + fence[1] + '"><code>' + body.join('\n') + '</code></pre>');
        continue;
      }
      if (!ln.trim()) { flush(); continue; }
      const hd = ln.match(/^(#{1,4})\s+(.*)$/);
      if (hd) { flush(); out.push('<h' + (hd[1].length + 2) + '>' + inline(hd[2]) + '</h' + (hd[1].length + 2) + '>'); continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(ln)) { flush(); out.push('<hr>'); continue; }
      if (/^\s*\|.*\|\s*$/.test(ln) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        flush();
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
        i--;
        out.push(table(rows));
        continue;
      }
      if (/^\s*&gt;\s?/.test(ln)) {
        flush();
        const q = [];
        while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) q.push(lines[i++].replace(/^\s*&gt;\s?/, ''));
        i--;
        out.push('<blockquote>' + inline(q.join('\n')).replace(/\n/g, '<br>') + '</blockquote>');
        continue;
      }
      const li = ln.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
      if (li) {
        flush();
        const ordered = /\d/.test(li[1]);
        const items = [];
        while (i < lines.length) {
          const m = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
          if (m && /\d/.test(m[1]) === ordered) { items.push(m[2]); i++; continue; }
          if (lines[i].match(/^\s{2,}\S/) && items.length) { items[items.length - 1] += '\n' + lines[i].trim(); i++; continue; }
          break;
        }
        i--;
        const tag = ordered ? 'ol' : 'ul';
        out.push('<' + tag + '>' + items.map((t) => '<li>' + inline(t).replace(/\n/g, '<br>') + '</li>').join('') + '</' + tag + '>');
        continue;
      }
      para.push(ln);
    }
    flush();
    return out.join('');
  }

  window.MD = { render, esc };
})();
