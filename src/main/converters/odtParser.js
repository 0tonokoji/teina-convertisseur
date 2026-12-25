const JSZip = require('jszip');
const { XMLParser } = require('fast-xml-parser');

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp'
};

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Parse ODT automatic styles & named styles into CSS property maps.
 */
function parseStyleMap(xmlObj) {
  const styles = new Map();
  if (!xmlObj) return styles;

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }

    for (const [key, val] of Object.entries(node)) {
      if (key === 'style:style') {
        const list = Array.isArray(val) ? val : [val];
        for (const st of list) {
          const attrs = st[':@'] || {};
          const name = attrs['@_style:name'];
          if (!name) continue;
          const css = {};
          const children = Array.isArray(st[key]) ? st[key] : [];
          for (const child of children) {
            if (child['style:text-properties']) {
              const tp = child[':@'] || {};
              if (tp['@_fo:font-weight'] === 'bold') css['font-weight'] = '700';
              if (tp['@_fo:font-style'] === 'italic') css['font-style'] = 'italic';
              if (tp['@_style:text-underline-style'] && tp['@_style:text-underline-style'] !== 'none') {
                css['text-decoration'] = 'underline';
              }
              if (tp['@_style:text-line-through-style'] && tp['@_style:text-line-through-style'] !== 'none') {
                css['text-decoration'] = css['text-decoration']
                  ? `${css['text-decoration']} line-through`
                  : 'line-through';
              }
              if (tp['@_fo:color']) css.color = tp['@_fo:color'];
              if (tp['@_fo:background-color'] && tp['@_fo:background-color'] !== 'transparent') {
                css['background-color'] = tp['@_fo:background-color'];
              }
              if (tp['@_fo:font-size']) css['font-size'] = tp['@_fo:font-size'];
              if (tp['@_style:font-name']) css['font-family'] = `'${tp['@_style:font-name']}', sans-serif`;
            }
            if (child['style:paragraph-properties']) {
              const pp = child[':@'] || {};
              if (pp['@_fo:text-align']) {
                const alignMap = { start: 'left', end: 'right', center: 'center', justify: 'justify', left: 'left', right: 'right' };
                if (alignMap[pp['@_fo:text-align']]) css['text-align'] = alignMap[pp['@_fo:text-align']];
              }
              if (pp['@_fo:margin-top']) css['margin-top'] = pp['@_fo:margin-top'];
              if (pp['@_fo:margin-bottom']) css['margin-bottom'] = pp['@_fo:margin-bottom'];
              if (pp['@_fo:margin-left']) css['margin-left'] = pp['@_fo:margin-left'];
              if (pp['@_fo:background-color'] && pp['@_fo:background-color'] !== 'transparent') {
                css['background-color'] = pp['@_fo:background-color'];
              }
              if (pp['@_fo:break-before'] === 'page') css['page-break-before'] = 'always';
            }
            if (child['style:table-cell-properties']) {
              const cp = child[':@'] || {};
              if (cp['@_fo:background-color'] && cp['@_fo:background-color'] !== 'transparent') {
                css['background-color'] = cp['@_fo:background-color'];
              }
              if (cp['@_fo:padding']) css.padding = cp['@_fo:padding'];
            }
          }
          styles.set(name, { css, parent: attrs['@_style:parent-style-name'] || null });
        }
      } else if (key !== ':@') {
        visit(val);
      }
    }
  };

  visit(xmlObj);
  return styles;
}

function resolveInlineStyle(styleName, styleMap) {
  if (!styleName || !styleMap.has(styleName)) return '';
  const merged = {};
  const chain = [];
  let cur = styleName;
  const seen = new Set();
  while (cur && styleMap.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    chain.unshift(styleMap.get(cur));
    cur = styleMap.get(cur).parent;
  }
  for (const item of chain) {
    Object.assign(merged, item.css);
  }
  return Object.entries(merged)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
}

function getTagName(node) {
  return Object.keys(node).find((k) => k !== ':@');
}

function renderNodes(nodes, ctx) {
  if (!Array.isArray(nodes)) return '';
  let out = '';

  for (const node of nodes) {
    if (typeof node !== 'object' || node === null) continue;
    const tag = getTagName(node);
    if (!tag) continue;

    if (tag === '#text') {
      out += escapeHtml(node['#text']);
      continue;
    }

    const attrs = node[':@'] || {};
    const children = node[tag];

    switch (tag) {
      case 'text:h': {
        const level = Math.min(6, Math.max(1, parseInt(attrs['@_text:outline-level'] || '1', 10)));
        const style = resolveInlineStyle(attrs['@_text:style-name'], ctx.styles);
        const styleAttr = style ? ` style="${escapeHtml(style)}"` : '';
        out += `<h${level}${styleAttr}>${renderNodes(children, ctx)}</h${level}>\n`;
        break;
      }
      case 'text:p': {
        const style = resolveInlineStyle(attrs['@_text:style-name'], ctx.styles);
        const styleAttr = style ? ` style="${escapeHtml(style)}"` : '';
        const inner = renderNodes(children, ctx);
        out += `<p${styleAttr}>${inner || '&nbsp;'}</p>\n`;
        break;
      }
      case 'text:span': {
        const style = resolveInlineStyle(attrs['@_text:style-name'], ctx.styles);
        const inner = renderNodes(children, ctx);
        if (style) {
          out += `<span style="${escapeHtml(style)}">${inner}</span>`;
        } else {
          out += inner;
        }
        break;
      }
      case 'text:a': {
        const href = attrs['@_xlink:href'] || '#';
        out += `<a href="${escapeHtml(href)}">${renderNodes(children, ctx)}</a>`;
        break;
      }
      case 'text:s': {
        const count = parseInt(attrs['@_text:c'] || '1', 10);
        out += '&nbsp;'.repeat(Math.max(1, Math.min(count, 40)));
        break;
      }
      case 'text:tab': {
        out += '&nbsp;&nbsp;&nbsp;&nbsp;';
        break;
      }
      case 'text:line-break': {
        out += '<br />';
        break;
      }
      case 'text:list': {
        out += `<ul>\n${renderNodes(children, ctx)}</ul>\n`;
        break;
      }
      case 'text:list-item': {
        out += `<li>${renderNodes(children, ctx)}</li>\n`;
        break;
      }
      case 'table:table': {
        out += `<table>\n${renderNodes(children, ctx)}</table>\n`;
        break;
      }
      case 'table:table-header-rows': {
        out += `<thead>\n${renderNodes(children, ctx)}</thead>\n`;
        break;
      }
      case 'table:table-row': {
        out += `<tr>${renderNodes(children, ctx)}</tr>\n`;
        break;
      }
      case 'table:table-cell': {
        const colspan = attrs['@_table:number-columns-spanned'];
        const rowspan = attrs['@_table:number-rows-spanned'];
        const style = resolveInlineStyle(attrs['@_table:style-name'], ctx.styles);
        let tdAttrs = '';
        if (colspan && Number(colspan) > 1) tdAttrs += ` colspan="${Number(colspan)}"`;
        if (rowspan && Number(rowspan) > 1) tdAttrs += ` rowspan="${Number(rowspan)}"`;
        if (style) tdAttrs += ` style="${escapeHtml(style)}"`;
        out += `<td${tdAttrs}>${renderNodes(children, ctx)}</td>`;
        break;
      }
      case 'draw:frame': {
        const width = attrs['@_svg:width'] ? `max-width:100%;width:${attrs['@_svg:width']};` : 'max-width:100%;';
        out += `<span class="odt-frame" style="display:inline-block;${escapeHtml(width)}">${renderNodes(children, ctx)}</span>`;
        break;
      }
      case 'draw:image': {
        const href = attrs['@_xlink:href'] || '';
        const dataUri = ctx.images.get(href);
        if (dataUri) {
          out += `<img src="${dataUri}" alt="" style="max-width:100%;height:auto;" />`;
        }
        break;
      }
      case 'office:body':
      case 'office:text':
      case 'text:section':
      case 'draw:text-box': {
        out += renderNodes(children, ctx);
        break;
      }
      default: {
        if (Array.isArray(children)) {
          out += renderNodes(children, ctx);
        }
        break;
      }
    }
  }

  return out;
}

function findOfficeText(parsed) {
  if (!Array.isArray(parsed)) return null;
  for (const node of parsed) {
    if (node['office:document-content']) {
      for (const child of node['office:document-content']) {
        if (child['office:body']) {
          for (const bodyChild of child['office:body']) {
            if (bodyChild['office:text']) {
              return bodyChild['office:text'];
            }
          }
        }
      }
    }
  }
  return null;
}

/**
 * Converts an ODT buffer into clean HTML body content and plain text.
 */
async function parseOdtBuffer(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const contentFile = zip.file('content.xml');
  if (!contentFile) {
    throw new Error('Fichier ODT invalide : content.xml introuvable.');
  }

  const contentXml = await contentFile.async('string');
  const stylesFile = zip.file('styles.xml');
  const stylesXml = stylesFile ? await stylesFile.async('string') : null;

  // Load embedded images as base64 data URIs
  const images = new Map();
  const entries = Object.keys(zip.files);
  for (const entryName of entries) {
    if (entryName.startsWith('Pictures/') && !zip.files[entryName].dir) {
      const ext = entryName.split('.').pop().toLowerCase();
      const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
      const b64 = await zip.files[entryName].async('base64');
      images.set(entryName, `data:${mime};base64,${b64}`);
    }
  }

  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: false,
    parseTagValue: false
  });

  const parsedContent = parser.parse(contentXml);
  const styles = new Map();

  if (stylesXml) {
    const parsedStyles = parser.parse(stylesXml);
    for (const [k, v] of parseStyleMap(parsedStyles)) {
      styles.set(k, v);
    }
  }
  for (const [k, v] of parseStyleMap(parsedContent)) {
    styles.set(k, v);
  }

  const officeText = findOfficeText(parsedContent);
  if (!officeText) {
    throw new Error('Impossible de lire le contenu texte du document ODT.');
  }

  const bodyHtml = renderNodes(officeText, { styles, images });
  const plainText = bodyHtml
    .replace(/<\/(p|h[1-6]|li|tr|div)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { bodyHtml, plainText };
}

module.exports = {
  parseOdtBuffer
};
