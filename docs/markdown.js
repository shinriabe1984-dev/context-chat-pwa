/* 安全な軽量 Markdown レンダラー（先に HTML エスケープを徹底し XSS を防止） */
(function () {
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHref(url) {
    const trimmed = String(url || '').trim();
    if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
    return '#';
  }

  function renderInline(rawEscaped) {
    const codeTokens = [];
    let s = rawEscaped.replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = codeTokens.length;
      codeTokens.push('<code class="inline-code">' + code + '</code>');
      return '\u0000CODE' + idx + '\u0000';
    });

    // リンク [label](url)
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
      const decoded = url.replace(/&amp;/g, '&');
      const href = escapeHtml(safeHref(decoded));
      return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    });

    // 太字・斜体・取り消し線
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');

    // インラインコードを戻す
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)] || '');
    return s;
  }

  function isTableRow(line) {
    return /^\|.*\|$/.test(line.trim());
  }

  function isTableSep(line) {
    return /^\|[\s:|-]+\|$/.test(line.trim());
  }

  function splitTableRow(line) {
    return line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
  }

  function renderMarkdown(input) {
    const normalized = String(input || '').replace(/\r\n/g, '\n');
    // フェンスコードブロックを先に退避（中身はエスケープ＋コピー用データ保持）
    const blocks = [];
    const withPlaceholders = normalized.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = blocks.length;
      const safeLang = escapeHtml(lang || 'text');
      const safeCode = escapeHtml(code.replace(/\n$/, ''));
      const html =
        '<div class="code-block">' +
        '<div class="code-header">' +
        '<span class="code-lang">' + safeLang + '</span>' +
        '<button type="button" class="copy-code-btn" data-action="copy-code">コピー</button>' +
        '</div>' +
        '<pre><code>' + safeCode + '</code></pre>' +
        '</div>';
      blocks.push(html);
      return '\n\u0000BLOCK' + idx + '\u0000\n';
    });

    const lines = escapeHtml(withPlaceholders).split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      const bMatch = /^\u0000BLOCK(\d+)\u0000$/.exec(trimmed);
      if (bMatch) {
        out.push(blocks[Number(bMatch[1])] || '');
        i++;
        continue;
      }

      // 水平線
      if (/^([-*_])\1{2,}$/.test(trimmed)) {
        out.push('<hr>');
        i++;
        continue;
      }

      // 見出し
      const hMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
      if (hMatch) {
        const level = hMatch[1].length;
        out.push('<h' + level + '>' + renderInline(hMatch[2]) + '</h' + level + '>');
        i++;
        continue;
      }

      // テーブル
      if (isTableRow(trimmed) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const headers = splitTableRow(trimmed);
        let tbl = '<div class="table-wrap"><table><thead><tr>';
        for (const h of headers) tbl += '<th>' + renderInline(h) + '</th>';
        tbl += '</tr></thead><tbody>';
        i += 2;
        while (i < lines.length && isTableRow(lines[i])) {
          const cols = splitTableRow(lines[i]);
          tbl += '<tr>';
          for (let c = 0; c < headers.length; c++) {
            tbl += '<td>' + renderInline(cols[c] || '') + '</td>';
          }
          tbl += '</tr>';
          i++;
        }
        tbl += '</tbody></table></div>';
        out.push(tbl);
        continue;
      }

      // 引用
      if (/^&gt;\s?/.test(trimmed)) {
        const qLines = [];
        while (i < lines.length && /^&gt;\s?/.test(lines[i].trim())) {
          qLines.push(renderInline(lines[i].trim().replace(/^&gt;\s?/, '')));
          i++;
        }
        out.push('<blockquote>' + qLines.join('<br>') + '</blockquote>');
        continue;
      }

      // 箇条書き（ul）
      if (/^[-*]\s+/.test(trimmed)) {
        let ul = '<ul>';
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          ul += '<li>' + renderInline(lines[i].trim().replace(/^[-*]\s+/, '')) + '</li>';
          i++;
        }
        ul += '</ul>';
        out.push(ul);
        continue;
      }

      // 番号付きリスト（ol）
      if (/^\d+\.\s+/.test(trimmed)) {
        let ol = '<ol>';
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          ol += '<li>' + renderInline(lines[i].trim().replace(/^\d+\.\s+/, '')) + '</li>';
          i++;
        }
        ol += '</ol>';
        out.push(ol);
        continue;
      }

      // 通常段落（空行・ブロック開始までまとめる）
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\u0000BLOCK\d+\u0000$/.test(lines[i].trim()) &&
        !/^(#{1,4})\s+/.test(lines[i].trim()) &&
        !/^[-*]\s+/.test(lines[i].trim()) &&
        !/^\d+\.\s+/.test(lines[i].trim()) &&
        !/^&gt;\s?/.test(lines[i].trim()) &&
        !/^([-*_])\1{2,}$/.test(lines[i].trim()) &&
        !isTableRow(lines[i].trim())
      ) {
        pLines.push(renderInline(lines[i]));
        i++;
      }
      if (pLines.length > 0) {
        out.push('<p>' + pLines.join('<br>') + '</p>');
      } else {
        // 念のための前進（無限ループ防止）
        out.push('<p>' + renderInline(lines[i]) + '</p>');
        i++;
      }
    }

    return out.join('\n');
  }

  window.renderMarkdown = renderMarkdown;
})();
