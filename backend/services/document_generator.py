"""
NexusAI Universal Document Generator Service.
Generates downloadable PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx),
CSV, HTML, Markdown, JSON, and Plain Text files from Markdown/AI content.
Uses only libraries already installed in requirements.txt (no paid APIs).
"""
from __future__ import annotations

import csv
import html
import io
import json
import re
from datetime import datetime, timezone
from typing import Any

SUPPORTED_FORMATS: dict[str, dict[str, str]] = {
    'pdf': {
        'ext': 'pdf',
        'label': 'PDF Document',
        'mime': 'application/pdf',
    },
    'docx': {
        'ext': 'docx',
        'label': 'Word Document (.docx)',
        'mime': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
    'xlsx': {
        'ext': 'xlsx',
        'label': 'Excel Workbook (.xlsx)',
        'mime': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
    'pptx': {
        'ext': 'pptx',
        'label': 'PowerPoint Presentation (.pptx)',
        'mime': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    },
    'csv': {
        'ext': 'csv',
        'label': 'CSV Spreadsheet (.csv)',
        'mime': 'text/csv; charset=utf-8',
    },
    'html': {
        'ext': 'html',
        'label': 'Web Page (.html)',
        'mime': 'text/html; charset=utf-8',
    },
    'md': {
        'ext': 'md',
        'label': 'Markdown (.md)',
        'mime': 'text/markdown; charset=utf-8',
    },
    'json': {
        'ext': 'json',
        'label': 'Structured JSON (.json)',
        'mime': 'application/json; charset=utf-8',
    },
    'txt': {
        'ext': 'txt',
        'label': 'Plain Text (.txt)',
        'mime': 'text/plain; charset=utf-8',
    },
}

FORMAT_ALIASES = {
    'doc': 'docx',
    'word': 'docx',
    'xls': 'xlsx',
    'excel': 'xlsx',
    'spreadsheet': 'xlsx',
    'ppt': 'pptx',
    'powerpoint': 'pptx',
    'slides': 'pptx',
    'markdown': 'md',
    'text': 'txt',
    'webpage': 'html',
}


def normalize_format(fmt: str) -> str:
    clean = str(fmt or '').strip().lower().lstrip('.')
    clean = FORMAT_ALIASES.get(clean, clean)
    if clean not in SUPPORTED_FORMATS:
        raise ValueError(f'Unsupported format "{fmt}". Supported: {", ".join(SUPPORTED_FORMATS.keys())}')
    return clean


def safe_filename(title: str, ext: str) -> str:
    base = re.sub(r'[^A-Za-z0-9._ -]+', '', str(title or 'NexusAI_Document')).strip()
    base = re.sub(r'\s+', '_', base).strip('._') or 'NexusAI_Document'
    base = base[:80]
    return f'{base}.{ext}'


def _strip_inline_md(text: str) -> str:
    out = re.sub(r'`([^`]+)`', r'\1', text)
    out = re.sub(r'\*\*(.+?)\*\*', r'\1', out)
    out = re.sub(r'__(.+?)__', r'\1', out)
    out = re.sub(r'(?<!\*)\*([^*]+)\*(?!\*)', r'\1', out)
    out = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', r'\1 (\2)', out)
    return out.strip()


def _inline_md_to_html(text: str) -> str:
    escaped = html.escape(text)
    escaped = re.sub(r'`([^`]+)`', r'<code>\1</code>', escaped)
    escaped = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', escaped)
    escaped = re.sub(r'__(.+?)__', r'<strong>\1</strong>', escaped)
    escaped = re.sub(r'(?<!\*)\*([^*]+)\*(?!\*)', r'<em>\1</em>', escaped)

    def _link_repl(match: re.Match) -> str:
        label = match.group(1)
        url = match.group(2).strip()
        if re.match(r'^https?://', url, flags=re.IGNORECASE):
            return f'<a href="{url}">{label}</a>'
        return label

    escaped = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', _link_repl, escaped)
    return escaped


def _is_table_separator(line: str) -> bool:
    s = line.strip()
    if '|' not in s:
        return False
    cells = [c.strip() for c in s.strip('|').split('|')]
    return bool(cells) and all(re.match(r'^:?-{2,}:?$', c) for c in cells)


def _split_table_row(line: str) -> list[str]:
    return [c.strip() for c in line.strip().strip('|').split('|')]


def parse_markdown_blocks(markdown_text: str) -> list[dict[str, Any]]:
    """Parse Markdown into ordered structured blocks for PDF/DOCX/XLSX/PPTX/JSON export."""
    lines = (markdown_text or '').replace('\r\n', '\n').split('\n')
    blocks: list[dict[str, Any]] = []
    i = 0
    n = len(lines)

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # Fenced code block
        if stripped.startswith('```'):
            lang = stripped[3:].strip()
            code_lines: list[str] = []
            i += 1
            while i < n and not lines[i].strip().startswith('```'):
                code_lines.append(lines[i])
                i += 1
            if i < n:
                i += 1
            blocks.append({'type': 'code', 'lang': lang, 'text': '\n'.join(code_lines)})
            continue

        # Horizontal rule
        if re.match(r'^(?:-{3,}|\*{3,}|_{3,})$', stripped):
            blocks.append({'type': 'hr'})
            i += 1
            continue

        # Headings
        hm = re.match(r'^(#{1,6})\s+(.*)$', stripped)
        if hm:
            blocks.append({'type': 'heading', 'level': len(hm.group(1)), 'text': hm.group(2).strip()})
            i += 1
            continue

        # Markdown table
        if '|' in stripped and i + 1 < n and _is_table_separator(lines[i + 1]):
            headers = _split_table_row(lines[i])
            i += 2
            rows: list[list[str]] = []
            while i < n and '|' in lines[i].strip() and lines[i].strip():
                row = _split_table_row(lines[i])
                if len(row) < len(headers):
                    row += [''] * (len(headers) - len(row))
                elif len(row) > len(headers):
                    row = row[: len(headers)]
                rows.append(row)
                i += 1
            blocks.append({'type': 'table', 'headers': headers, 'rows': rows})
            continue

        # Blockquote
        if stripped.startswith('>'):
            quote_lines: list[str] = []
            while i < n and lines[i].strip().startswith('>'):
                quote_lines.append(re.sub(r'^>\s?', '', lines[i].strip()))
                i += 1
            blocks.append({'type': 'quote', 'text': ' '.join(quote_lines)})
            continue

        # Bullet list
        if re.match(r'^[-*•]\s+', stripped):
            items: list[str] = []
            while i < n and re.match(r'^[-*•]\s+', lines[i].strip()):
                items.append(re.sub(r'^[-*•]\s+', '', lines[i].strip()))
                i += 1
            blocks.append({'type': 'list', 'ordered': False, 'items': items})
            continue

        # Ordered list
        if re.match(r'^\d+[.)]\s+', stripped):
            items = []
            while i < n and re.match(r'^\d+[.)]\s+', lines[i].strip()):
                items.append(re.sub(r'^\d+[.)]\s+', '', lines[i].strip()))
                i += 1
            blocks.append({'type': 'list', 'ordered': True, 'items': items})
            continue

        # Paragraph
        para_lines = [stripped]
        i += 1
        while i < n:
            nxt = lines[i].strip()
            if (
                not nxt
                or nxt.startswith(('```', '#', '>'))
                or re.match(r'^[-*•]\s+', nxt)
                or re.match(r'^\d+[.)]\s+', nxt)
                or re.match(r'^(?:-{3,}|\*{3,}|_{3,})$', nxt)
                or ('|' in nxt and i + 1 < n and _is_table_separator(lines[i + 1]))
            ):
                break
            para_lines.append(nxt)
            i += 1
        blocks.append({'type': 'paragraph', 'text': ' '.join(para_lines)})

    return blocks


def _infer_title(title: str | None, blocks: list[dict[str, Any]]) -> str:
    if title and str(title).strip():
        return str(title).strip()[:120]
    for b in blocks:
        if b['type'] == 'heading' and b.get('text'):
            return _strip_inline_md(b['text'])[:120]
    return 'NexusAI Generated Document'


def _build_html_document(title: str, blocks: list[dict[str, Any]], for_pdf: bool = False) -> str:
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
    parts: list[str] = []
    for b in blocks:
        btype = b['type']
        if btype == 'heading':
            lvl = min(max(int(b['level']), 1), 4)
            parts.append(f'<h{lvl}>{_inline_md_to_html(b["text"])}</h{lvl}>')
        elif btype == 'paragraph':
            parts.append(f'<p>{_inline_md_to_html(b["text"])}</p>')
        elif btype == 'quote':
            parts.append(f'<blockquote>{_inline_md_to_html(b["text"])}</blockquote>')
        elif btype == 'hr':
            parts.append('<hr/>')
        elif btype == 'code':
            parts.append(f'<pre><code>{html.escape(b["text"])}</code></pre>')
        elif btype == 'list':
            tag = 'ol' if b.get('ordered') else 'ul'
            items_html = ''.join(f'<li>{_inline_md_to_html(it)}</li>' for it in b['items'])
            parts.append(f'<{tag}>{items_html}</{tag}>')
        elif btype == 'table':
            ths = ''.join(f'<th>{_inline_md_to_html(h)}</th>' for h in b['headers'])
            trs = []
            for r_idx, row in enumerate(b['rows']):
                bg = ' style="background:#F8F9FC;"' if r_idx % 2 == 1 else ''
                tds = ''.join(f'<td>{_inline_md_to_html(c)}</td>' for c in row)
                trs.append(f'<tr{bg}>{tds}</tr>')
            parts.append(f'<table><thead><tr>{ths}</tr></thead><tbody>{"".join(trs)}</tbody></table>')

    body = '\n'.join(parts) or '<p>No content.</p>'
    max_w = '' if for_pdf else 'max-width:860px;margin:0 auto;padding:32px;'
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>{html.escape(title)}</title>
<style>
  body {{ font-family: Helvetica, Arial, sans-serif; color: #111827; font-size: 10.5pt; line-height: 1.5; {max_w} }}
  .header {{ border-bottom: 2px solid #7C3AED; padding-bottom: 10px; margin-bottom: 18px; }}
  .brand {{ font-size: 8.5pt; color: #7C3AED; font-weight: bold; letter-spacing: 0.08em; text-transform: uppercase; }}
  .title {{ font-size: 20pt; font-weight: bold; color: #111827; margin: 4px 0; }}
  .meta {{ font-size: 8.5pt; color: #6B7280; }}
  h1 {{ font-size: 15pt; color: #111827; border-bottom: 1px solid #E5E7EB; padding-bottom: 4px; margin-top: 18px; }}
  h2 {{ font-size: 13pt; color: #4C1D95; margin-top: 14px; }}
  h3 {{ font-size: 11.5pt; color: #1F2937; margin-top: 12px; }}
  h4 {{ font-size: 10.5pt; color: #374151; margin-top: 10px; }}
  p {{ margin: 6px 0 8px 0; }}
  ul, ol {{ margin: 6px 0 10px 20px; padding: 0; }}
  li {{ margin: 3px 0; }}
  blockquote {{ border-left: 3px solid #7C3AED; background: #F5F3FF; padding: 8px 12px; margin: 10px 0; color: #374151; }}
  pre {{ background: #111827; color: #F4F4F8; padding: 10px 12px; border-radius: 6px; font-family: Courier, monospace; font-size: 8.5pt; white-space: pre-wrap; }}
  code {{ font-family: Courier, monospace; font-size: 9pt; background: #F3F4F6; padding: 1px 3px; border-radius: 3px; }}
  pre code {{ background: transparent; color: #F4F4F8; padding: 0; }}
  table {{ width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 9.2pt; }}
  th {{ background: #7C3AED; color: #FFFFFF; text-align: left; padding: 7px 8px; border: 1px solid #6D28D9; font-weight: bold; }}
  td {{ padding: 6px 8px; border: 1px solid #E5E7EB; vertical-align: top; }}
  hr {{ border: none; border-top: 1px solid #E5E7EB; margin: 14px 0; }}
  .footer {{ margin-top: 24px; padding-top: 8px; border-top: 1px solid #E5E7EB; font-size: 8pt; color: #6B7280; }}
</style>
</head>
<body>
  <div class="header">
    <div class="brand">NexusAI Document Studio</div>
    <div class="title">{html.escape(title)}</div>
    <div class="meta">Generated on {stamp}</div>
  </div>
  {body}
  <div class="footer">Generated by NexusAI · {stamp}</div>
</body>
</html>"""


def generate_pdf(title: str, blocks: list[dict[str, Any]]) -> bytes:
    import pymupdf

    html_doc = _build_html_document(title, blocks, for_pdf=True)
    mediabox = pymupdf.paper_rect('a4')
    where = mediabox + (42, 42, -42, -42)
    story = pymupdf.Story(html=html_doc)
    buf = io.BytesIO()
    writer = pymupdf.DocumentWriter(buf)
    more = 1
    while more:
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev)
        writer.end_page()
    writer.close()
    return buf.getvalue()


def _clean_conversational_wrappers(raw: str) -> str:
    """Remove chatty preamble/outro lines so exported documents contain only clean content."""
    text = (raw or '').replace('\r\n', '\n').strip()
    lines = text.split('\n')
    preamble_re = re.compile(
        r'^(?:sure|certainly|of course|absolutely|here(?:\'s|\s+is|\s+are)|below\s+is)\b.*[:.]\s*$',
        re.IGNORECASE,
    )
    outro_re = re.compile(
        r'^(?:click\s+the\s+download|you\s+can\s+download|let\s+me\s+know\s+if\s+you|hope\s+this\s+helps|feel\s+free\s+to).*$',
        re.IGNORECASE,
    )
    while lines and (not lines[0].strip() or preamble_re.match(lines[0].strip())):
        if not lines[0].strip():
            lines.pop(0)
            continue
        lines.pop(0)
    while lines and (not lines[-1].strip() or outro_re.match(lines[-1].strip())):
        if not lines[-1].strip():
            lines.pop()
            continue
        lines.pop()
    cleaned = '\n'.join(lines).strip()
    return cleaned or text


def _cast_excel_value(raw_val: str):
    """Parse plain integers, decimals, percentages, and currency strings into native Excel numbers."""
    v = raw_val.strip()
    if re.match(r'^-?\d{1,3}(?:,\d{3})+$', v):
        try:
            return int(v.replace(',', '')), '#,##0'
        except ValueError:
            pass
    if re.match(r'^-?\d+$', v):
        try:
            return int(v), '0'
        except ValueError:
            pass
    if re.match(r'^-?\d+(?:\.\d+)?$', v):
        try:
            return float(v), '0.00'
        except ValueError:
            pass
    m_pct = re.match(r'^(-?\d+(?:\.\d+)?)\s*%$', v)
    if m_pct:
        try:
            return float(m_pct.group(1)) / 100.0, '0.0%'
        except ValueError:
            pass
    m_cur = re.match(r'^([₹$€£])\s*(-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?)$', v)
    if m_cur:
        sym, num = m_cur.group(1), m_cur.group(2).replace(',', '')
        try:
            return float(num), f'"{sym}"#,##0.00'
        except ValueError:
            pass
    return v, None


def generate_docx(title: str, blocks: list[dict[str, Any]]) -> bytes:
    from docx import Document
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    def _shade_cell(cell, hex_color: str) -> None:
        tcPr = cell._tc.get_or_add_tcPr()
        shd = OxmlElement('w:shd')
        shd.set(qn('w:fill'), hex_color)
        tcPr.append(shd)

    doc = Document()
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')

    brand = doc.add_paragraph()
    br = brand.add_run('NEXUSAI DOCUMENT STUDIO')
    br.bold = True
    br.font.size = Pt(8.5)
    br.font.color.rgb = RGBColor(0x7C, 0x3A, 0xED)

    heading = doc.add_heading(title, level=0)
    for run in heading.runs:
        run.font.color.rgb = RGBColor(0x11, 0x18, 0x27)

    meta = doc.add_paragraph()
    mr = meta.add_run(f'Generated on {stamp}')
    mr.font.size = Pt(9)
    mr.font.color.rgb = RGBColor(0x6B, 0x72, 0x80)

    for b in blocks:
        btype = b['type']
        if btype == 'heading':
            lvl = min(max(int(b['level']), 1), 4)
            hp = doc.add_heading(_strip_inline_md(b['text']), level=lvl)
            for run in hp.runs:
                if lvl == 2:
                    run.font.color.rgb = RGBColor(0x4C, 0x1D, 0x95)
        elif btype == 'paragraph':
            p = doc.add_paragraph(_strip_inline_md(b['text']))
            p.paragraph_format.space_after = Pt(6)
        elif btype == 'quote':
            p = doc.add_paragraph(_strip_inline_md(b['text']))
            p.paragraph_format.left_indent = Pt(18)
            for run in p.runs:
                run.italic = True
                run.font.color.rgb = RGBColor(0x4B, 0x55, 0x63)
        elif btype == 'code':
            p = doc.add_paragraph()
            run = p.add_run(b['text'])
            run.font.name = 'Courier New'
            run.font.size = Pt(9)
            run.font.color.rgb = RGBColor(0x11, 0x18, 0x27)
        elif btype == 'list':
            style = 'List Number' if b.get('ordered') else 'List Bullet'
            for item in b['items']:
                doc.add_paragraph(_strip_inline_md(item), style=style)
        elif btype == 'table':
            headers = b['headers']
            rows = b['rows']
            tbl = doc.add_table(rows=1 + len(rows), cols=len(headers))
            tbl.style = 'Table Grid'
            for c_idx, h_text in enumerate(headers):
                cell = tbl.rows[0].cells[c_idx]
                cell.text = _strip_inline_md(h_text)
                _shade_cell(cell, '7C3AED')
                for p in cell.paragraphs:
                    for r in p.runs:
                        r.bold = True
                        r.font.size = Pt(10)
                        r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            for r_idx, row in enumerate(rows):
                bg = 'F8F9FC' if r_idx % 2 == 1 else 'FFFFFF'
                for c_idx, val in enumerate(row):
                    cell = tbl.rows[r_idx + 1].cells[c_idx]
                    cell.text = _strip_inline_md(val)
                    if r_idx % 2 == 1:
                        _shade_cell(cell, bg)
                    for p in cell.paragraphs:
                        for r in p.runs:
                            r.font.size = Pt(9.5)
        elif btype == 'hr':
            doc.add_paragraph('─' * 50)

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def generate_xlsx(title: str, blocks: list[dict[str, Any]]) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    header_fill = PatternFill(start_color='7C3AED', end_color='7C3AED', fill_type='solid')
    header_font = Font(bold=True, color='FFFFFF', size=11)
    zebra_fill = PatternFill(start_color='F8F9FC', end_color='F8F9FC', fill_type='solid')
    tables = [b for b in blocks if b['type'] == 'table']

    def _autosize(ws) -> None:
        for col_idx in range(1, ws.max_column + 1):
            max_len = 10
            for row_idx in range(1, min(ws.max_row + 1, 200)):
                val = ws.cell(row=row_idx, column=col_idx).value
                if val is not None:
                    max_len = max(max_len, min(len(str(val)) + 3, 55))
            ws.column_dimensions[get_column_letter(col_idx)].width = max_len

    if tables:
        for idx, tbl in enumerate(tables):
            ws = wb.active if idx == 0 else wb.create_sheet(title=f'Table_{idx + 1}')
            if idx == 0:
                ws.title = re.sub(r'[\\/*?:\[\]]', '', title)[:28] or 'Data'
            headers = [_strip_inline_md(h) for h in tbl['headers']]
            ws.append(headers)
            for c_idx in range(1, len(headers) + 1):
                cell = ws.cell(row=1, column=c_idx)
                cell.fill = header_fill
                cell.font = header_font
                cell.alignment = Alignment(horizontal='left', vertical='center', wrap_text=True)
            for r_idx, row in enumerate(tbl['rows'], start=2):
                cleaned = [_strip_inline_md(v) for v in row]
                typed_row = []
                formats_row = []
                for v in cleaned:
                    cast_val, num_fmt = _cast_excel_value(v)
                    typed_row.append(cast_val)
                    formats_row.append(num_fmt)
                ws.append(typed_row)
                for c_idx, num_fmt in enumerate(formats_row, start=1):
                    cell = ws.cell(row=r_idx, column=c_idx)
                    if num_fmt:
                        cell.number_format = num_fmt
                    if r_idx % 2 == 1:
                        cell.fill = zebra_fill
            ws.freeze_panes = 'A2'
            ws.auto_filter.ref = ws.dimensions
            _autosize(ws)

        # Add a summary/notes sheet containing the narrative text
        notes_ws = wb.create_sheet(title='Notes')
        notes_ws.append(['Section', 'Content'])
        for c_idx in (1, 2):
            cell = notes_ws.cell(row=1, column=c_idx)
            cell.fill = header_fill
            cell.font = header_font
        cur_section = title
        for b in blocks:
            if b['type'] == 'heading':
                cur_section = _strip_inline_md(b['text'])
            elif b['type'] in ('paragraph', 'quote', 'code'):
                notes_ws.append([cur_section, _strip_inline_md(b['text']) if b['type'] != 'code' else b['text']])
            elif b['type'] == 'list':
                for it in b['items']:
                    notes_ws.append([cur_section, _strip_inline_md(it)])
        notes_ws.freeze_panes = 'A2'
        _autosize(notes_ws)
    else:
        ws = wb.active
        ws.title = re.sub(r'[\\/*?:\[\]]', '', title)[:28] or 'Sheet1'
        ws.append(['Section', 'Type', 'Content'])
        for c_idx in (1, 2, 3):
            cell = ws.cell(row=1, column=c_idx)
            cell.fill = header_fill
            cell.font = header_font
        cur_section = title
        for b in blocks:
            if b['type'] == 'heading':
                cur_section = _strip_inline_md(b['text'])
                ws.append([cur_section, 'heading', cur_section])
            elif b['type'] == 'list':
                for it in b['items']:
                    ws.append([cur_section, 'item', _strip_inline_md(it)])
            elif b['type'] in ('paragraph', 'quote', 'code'):
                ws.append([cur_section, b['type'], _strip_inline_md(b['text']) if b['type'] != 'code' else b['text']])
        ws.freeze_panes = 'A2'
        ws.auto_filter.ref = ws.dimensions
        _autosize(ws)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def generate_pptx(title: str, blocks: list[dict[str, Any]]) -> bytes:
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.util import Inches, Pt

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')

    def _set_bg(slide, r, g, b):
        bg = slide.background.fill
        bg.solid()
        bg.fore_color.rgb = RGBColor(r, g, b)

    # Title Slide (Obsidian Aurora style)
    s0 = prs.slides.add_slide(blank)
    _set_bg(s0, 0x05, 0x05, 0x07)

    brand_box = s0.shapes.add_textbox(Inches(0.9), Inches(2.0), Inches(11.5), Inches(0.5))
    btf = brand_box.text_frame
    bp = btf.paragraphs[0]
    bp.text = 'NEXUSAI PRESENTATION STUDIO'
    bp.font.size = Pt(12)
    bp.font.bold = True
    bp.font.color.rgb = RGBColor(0x9D, 0x5C, 0xFF)

    t_box = s0.shapes.add_textbox(Inches(0.9), Inches(2.6), Inches(11.5), Inches(2.0))
    ttf = t_box.text_frame
    ttf.word_wrap = True
    tp = ttf.paragraphs[0]
    tp.text = title
    tp.font.size = Pt(40)
    tp.font.bold = True
    tp.font.color.rgb = RGBColor(0xF4, 0xF4, 0xF8)

    m_box = s0.shapes.add_textbox(Inches(0.9), Inches(4.8), Inches(11.5), Inches(0.6))
    mtf = m_box.text_frame
    mp = mtf.paragraphs[0]
    mp.text = f'Generated by NexusAI · {stamp}'
    mp.font.size = Pt(14)
    mp.font.color.rgb = RGBColor(0x93, 0x93, 0xA8)

    # Group blocks into slides by heading
    slides_data: list[dict[str, Any]] = []
    cur: dict[str, Any] | None = None
    for b in blocks:
        if b['type'] == 'heading' and b['level'] <= 2:
            if cur:
                slides_data.append(cur)
            cur = {'title': _strip_inline_md(b['text']), 'lines': [], 'table': None}
        else:
            if cur is None:
                cur = {'title': 'Overview', 'lines': [], 'table': None}
            if b['type'] == 'table' and cur['table'] is None:
                cur['table'] = b
            elif b['type'] == 'list':
                for it in b['items']:
                    cur['lines'].append(f'• {_strip_inline_md(it)}')
            elif b['type'] == 'heading':
                cur['lines'].append(_strip_inline_md(b['text']))
            elif b['type'] in ('paragraph', 'quote', 'code'):
                text = _strip_inline_md(b['text']) if b['type'] != 'code' else b['text']
                cur['lines'].append(text)
    if cur:
        slides_data.append(cur)

    for idx, sd in enumerate(slides_data[:25], start=2):
        slide = prs.slides.add_slide(blank)
        _set_bg(slide, 0xFF, 0xFF, 0xFF)

        hdr = slide.shapes.add_textbox(Inches(0.8), Inches(0.55), Inches(11.7), Inches(0.85))
        htf = hdr.text_frame
        htf.word_wrap = True
        hp = htf.paragraphs[0]
        hp.text = sd['title'][:100]
        hp.font.size = Pt(26)
        hp.font.bold = True
        hp.font.color.rgb = RGBColor(0x11, 0x18, 0x27)

        if sd['table']:
            t_data = sd['table']
            rows = min(len(t_data['rows']) + 1, 12)
            cols = min(len(t_data['headers']), 8)
            tbl_shape = slide.shapes.add_table(rows, cols, Inches(0.8), Inches(1.65), Inches(11.7), Inches(4.6))
            tbl = tbl_shape.table
            for c_idx in range(cols):
                cell = tbl.cell(0, c_idx)
                cell.text = _strip_inline_md(t_data['headers'][c_idx])
                cell.fill.solid()
                cell.fill.fore_color.rgb = RGBColor(0x7C, 0x3A, 0xED)
                for p in cell.text_frame.paragraphs:
                    p.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
                    p.font.bold = True
                    p.font.size = Pt(12)
            for r_idx in range(1, rows):
                for c_idx in range(cols):
                    cell = tbl.cell(r_idx, c_idx)
                    cell.text = _strip_inline_md(t_data['rows'][r_idx - 1][c_idx])
                    for p in cell.text_frame.paragraphs:
                        p.font.size = Pt(11)
                        p.font.color.rgb = RGBColor(0x1F, 0x29, 0x37)
        else:
            body_box = slide.shapes.add_textbox(Inches(0.8), Inches(1.6), Inches(11.7), Inches(5.0))
            btf = body_box.text_frame
            btf.word_wrap = True
            for l_idx, line in enumerate(sd['lines'][:14]):
                p = btf.paragraphs[0] if l_idx == 0 else btf.add_paragraph()
                p.text = line[:260]
                p.font.size = Pt(16)
                p.font.color.rgb = RGBColor(0x1F, 0x29, 0x37)
                p.space_after = Pt(8)

        ftr = slide.shapes.add_textbox(Inches(0.8), Inches(6.9), Inches(11.7), Inches(0.4))
        fp = ftr.text_frame.paragraphs[0]
        fp.text = f'NexusAI  ·  Slide {idx}'
        fp.font.size = Pt(10)
        fp.font.color.rgb = RGBColor(0x6B, 0x72, 0x80)

    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def generate_csv(title: str, blocks: list[dict[str, Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    tables = [b for b in blocks if b['type'] == 'table']
    if tables:
        for t_idx, tbl in enumerate(tables):
            if t_idx > 0:
                writer.writerow([])
            writer.writerow([_strip_inline_md(h) for h in tbl['headers']])
            for row in tbl['rows']:
                writer.writerow([_strip_inline_md(v) for v in row])
    else:
        writer.writerow(['Section', 'Content'])
        cur = title
        for b in blocks:
            if b['type'] == 'heading':
                cur = _strip_inline_md(b['text'])
            elif b['type'] == 'list':
                for it in b['items']:
                    writer.writerow([cur, _strip_inline_md(it)])
            elif b['type'] in ('paragraph', 'quote', 'code'):
                writer.writerow([cur, _strip_inline_md(b['text']) if b['type'] != 'code' else b['text']])
    return ('\ufeff' + buf.getvalue()).encode('utf-8')


def generate_json(title: str, blocks: list[dict[str, Any]], raw_content: str) -> bytes:
    # If the response contains a valid fenced JSON block, export it cleanly as-is
    for b in blocks:
        if b['type'] == 'code' and str(b.get('lang', '')).lower() == 'json':
            try:
                parsed = json.loads(b['text'])
                return json.dumps(parsed, indent=2, ensure_ascii=False).encode('utf-8')
            except Exception:
                pass
    payload = {
        'title': title,
        'generated_at': datetime.now(timezone.utc).isoformat(),
        'generator': 'NexusAI Document Studio',
        'tables': [
            {'headers': b['headers'], 'rows': b['rows']}
            for b in blocks
            if b['type'] == 'table'
        ],
        'blocks': blocks,
        'markdown': raw_content,
    }
    return json.dumps(payload, indent=2, ensure_ascii=False).encode('utf-8')


def generate_txt(title: str, blocks: list[dict[str, Any]]) -> bytes:
    lines = [title, '=' * len(title), '']
    for b in blocks:
        if b['type'] == 'heading':
            t = _strip_inline_md(b['text'])
            lines += [t, '-' * min(len(t), 60)]
        elif b['type'] == 'paragraph':
            lines += [_strip_inline_md(b['text']), '']
        elif b['type'] == 'quote':
            lines += [f'> {_strip_inline_md(b["text"])}', '']
        elif b['type'] == 'list':
            for idx, it in enumerate(b['items'], 1):
                prefix = f'{idx}. ' if b.get('ordered') else '- '
                lines.append(prefix + _strip_inline_md(it))
            lines.append('')
        elif b['type'] == 'code':
            lines += [b['text'], '']
        elif b['type'] == 'table':
            lines.append(' | '.join(_strip_inline_md(h) for h in b['headers']))
            lines.append('-+-'.join('-' * max(len(h), 4) for h in b['headers']))
            for row in b['rows']:
                lines.append(' | '.join(_strip_inline_md(v) for v in row))
            lines.append('')
    return '\n'.join(lines).encode('utf-8')


def generate_document(content: str, fmt: str, title: str | None = None, filename: str | None = None) -> tuple[bytes, str, str]:
    """Return (file_bytes, mime_type, download_filename)."""
    norm_fmt = normalize_format(fmt)
    raw = _clean_conversational_wrappers(str(content or ''))
    if not raw:
        raise ValueError('Document content cannot be empty.')
    if len(raw) > 200_000:
        raise ValueError('Document content exceeds maximum size (200,000 characters).')

    blocks = parse_markdown_blocks(raw)
    resolved_title = _infer_title(title, blocks)
    meta = SUPPORTED_FORMATS[norm_fmt]
    out_name = safe_filename(filename or resolved_title, meta['ext'])

    if norm_fmt == 'pdf':
        data = generate_pdf(resolved_title, blocks)
    elif norm_fmt == 'docx':
        data = generate_docx(resolved_title, blocks)
    elif norm_fmt == 'xlsx':
        data = generate_xlsx(resolved_title, blocks)
    elif norm_fmt == 'pptx':
        data = generate_pptx(resolved_title, blocks)
    elif norm_fmt == 'csv':
        data = generate_csv(resolved_title, blocks)
    elif norm_fmt == 'html':
        data = _build_html_document(resolved_title, blocks, for_pdf=False).encode('utf-8')
    elif norm_fmt == 'md':
        data = f'# {resolved_title}\n\n{raw}\n'.encode('utf-8')
    elif norm_fmt == 'json':
        data = generate_json(resolved_title, blocks, raw)
    else:
        data = generate_txt(resolved_title, blocks)

    return data, meta['mime'], out_name
