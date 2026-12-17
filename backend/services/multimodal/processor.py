from __future__ import annotations

import io
import json
import mimetypes
import os
import shutil
import tempfile
from typing import Any

from PIL import Image, ImageOps
from django.conf import settings

_HEIF_REGISTERED = False


def _ensure_heif():
    global _HEIF_REGISTERED
    if not _HEIF_REGISTERED:
        import pillow_heif
        pillow_heif.register_heif_opener()
        _HEIF_REGISTERED = True

IMAGE_EXTENSIONS = {'jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'}
DOCUMENT_EXTENSIONS = {'pdf', 'docx', 'pptx', 'xlsx', 'csv', 'txt', 'json', 'md'}
CODE_EXTENSIONS = {
    'py', 'js', 'jsx', 'ts', 'tsx', 'java', 'c', 'cpp', 'h', 'hpp', 'cs',
    'go', 'rs', 'rb', 'php', 'sql', 'html', 'htm', 'css', 'scss', 'yaml',
    'yml', 'xml', 'sh', 'bash', 'ps1', 'r', 'kt', 'swift', 'dart', 'toml', 'ini',
}
ALLOWED_EXTENSIONS = IMAGE_EXTENSIONS | DOCUMENT_EXTENSIONS | CODE_EXTENSIONS
SUPPORTED_EXTENSIONS_DISPLAY = (
    'Images (JPG, JPEG, PNG, WEBP, HEIC, GIF), Documents (PDF, DOCX, PPTX, XLSX, CSV, TXT, JSON, MD), '
    'and Programming files (PY, JS, JSX, TS, TSX, JAVA, C, CPP, GO, RS, SQL, HTML, CSS, YAML, SH, etc.)'
)

MAX_VISION_EDGE = 2048
MAX_PREVIEW_EDGE = 720
MAX_OCR_CHARS_PER_PAGE = 16000
MAX_DOCX_VISUALS = 4
MAX_PPTX_VISUALS = 4


def _clean_pg_text(val: str) -> str:
    return (val or '').replace('\x00', '')


def _decode_text_bytes(raw_bytes: bytes) -> str:
    for enc in ('utf-8', 'utf-8-sig', 'cp1252', 'latin-1'):
        try:
            return _clean_pg_text(raw_bytes.decode(enc))
        except UnicodeDecodeError:
            continue
    return _clean_pg_text(raw_bytes.decode('utf-8', errors='replace'))


def _pil_to_jpeg_bytes(img: Image.Image, max_edge: int, quality: int = 88) -> tuple[bytes, int, int]:
    rgb = img.convert('RGB')
    w, h = rgb.size
    if max(w, h) > max_edge:
        scale = max_edge / float(max(w, h))
        rgb = rgb.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    rgb.save(buf, format='JPEG', quality=quality, optimize=True)
    return buf.getvalue(), rgb.width, rgb.height


def _estimate_skew_angle(small_gray: np.ndarray) -> float:
    import cv2
    import numpy as np
    try:
        inv = cv2.bitwise_not(small_gray)
        _, thresh = cv2.threshold(inv, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)
        coords = np.column_stack(np.where(thresh > 0))
        if len(coords) < 200:
            return 0.0
        if len(coords) > 50000:
            step = max(1, len(coords) // 50000)
            coords = coords[::step]
        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = -(90 + angle)
        else:
            angle = -angle
        if 1.5 <= abs(angle) <= 15.0:
            return float(angle)
    except Exception:
        pass
    return 0.0


def _preprocess_cv_image(pil_img: Image.Image) -> tuple[Image.Image, Image.Image | None, dict]:
    """
    Memory-safe image preprocessing for 512 MB containers:
    EXIF orientation correction, bounded resize (<=2048px) before OpenCV matrices,
    fast thumbnail quality diagnostics, optional document deskew, CLAHE for dark frames,
    and optional OCR matrix only when system Tesseract is installed.
    """
    import cv2
    import numpy as np
    oriented = ImageOps.exif_transpose(pil_img)
    orig_w, orig_h = oriented.size
    if oriented.mode in ('RGBA', 'LA') or (oriented.mode == 'P' and 'transparency' in oriented.info):
        rgba = oriented.convert('RGBA')
        bg = Image.new('RGB', rgba.size, (255, 255, 255))
        bg.paste(rgba, mask=rgba.split()[-1])
        rgb_pil = bg
    else:
        rgb_pil = oriented.convert('RGB')

    if max(rgb_pil.size) > MAX_VISION_EDGE:
        rgb_pil.thumbnail((MAX_VISION_EDGE, MAX_VISION_EDGE), Image.Resampling.LANCZOS)

    bgr = cv2.cvtColor(np.array(rgb_pil), cv2.COLOR_RGB2BGR)
    h, w = bgr.shape[:2]

    # Run quality metrics and skew estimation on a compact <=640px grayscale copy
    diag_scale = min(1.0, 640.0 / float(max(w, h)))
    small_bgr = cv2.resize(bgr, (max(1, int(w * diag_scale)), max(1, int(h * diag_scale))), interpolation=cv2.INTER_AREA) if diag_scale < 1.0 else bgr
    small_gray = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2GRAY)

    blur_var = float(cv2.Laplacian(small_gray, cv2.CV_32F).var())
    mean_luma = float(np.mean(small_gray))
    contrast_std = float(np.std(small_gray))

    skew = _estimate_skew_angle(small_gray) if mean_luma >= 145.0 else 0.0
    deskewed = False
    if skew != 0.0:
        center = (w / 2.0, h / 2.0)
        mat = cv2.getRotationMatrix2D(center, skew, 1.0)
        bgr = cv2.warpAffine(bgr, mat, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        deskewed = True

    enhanced_contrast = False
    if mean_luma < 85 or contrast_std < 32:
        lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        l_ch = clahe.apply(l_ch)
        bgr = cv2.cvtColor(cv2.merge((l_ch, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
        enhanced_contrast = True

    vision_pil = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))

    ocr_pil = None
    if shutil.which('tesseract'):
        ocr_gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        if w < 1200:
            scale = min(1.8, 1400.0 / max(1, w))
            ocr_gray = cv2.resize(ocr_gray, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
        denoised = cv2.bilateralFilter(ocr_gray, 5, 45, 45)
        clahe_ocr = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        ocr_pil = Image.fromarray(clahe_ocr.apply(denoised))

    warnings = []
    if blur_var < 35.0:
        warnings.append('Image appears blurry or low-detail; small text may be partially unreadable.')
    if mean_luma < 45.0:
        warnings.append('Image lighting is very dark.')

    metrics = {
        'width': int(orig_w),
        'height': int(orig_h),
        'blur_score': round(blur_var, 2),
        'mean_brightness': round(mean_luma, 1),
        'contrast_std': round(contrast_std, 1),
        'deskew_degrees': round(skew, 2) if deskewed else 0.0,
        'contrast_enhanced': enhanced_contrast,
        'quality_warnings': warnings,
    }
    return vision_pil, ocr_pil, metrics


def _run_optional_tesseract(ocr_pil: Image.Image | None) -> tuple[str, str]:
    """
    Runs local Tesseract OCR across installed multilingual packs (English, Indic, Arabic,
    European, CJK) if the `tesseract` system binary is installed.
    Gracefully returns ('', '') when binary is absent (e.g. Render Linux).
    """
    if ocr_pil is None or not shutil.which('tesseract'):
        return '', ''
    try:
        import pytesseract
        available_langs = set()
        try:
            available_langs = set(pytesseract.get_languages(config=''))
        except Exception:
            pass
        preferred_packs = (
            'eng', 'hin', 'guj', 'mar', 'tam', 'tel', 'ben', 'pan', 'urd', 'san',
            'ara', 'fas', 'heb', 'fra', 'deu', 'spa', 'ita', 'por', 'rus', 'jpn', 'kor', 'chi_sim',
        )
        if available_langs:
            wanted = [l for l in preferred_packs if l in available_langs][:6]
        else:
            wanted = ['eng', 'hin', 'guj']
        lang_str = '+'.join(wanted) if wanted else 'eng'
        txt = pytesseract.image_to_string(ocr_pil, lang=lang_str, config='--psm 6')
        return txt.strip(), lang_str
    except Exception:
        return '', ''


def _process_image(filename: str, ext: str, raw_bytes: bytes) -> dict[str, Any]:
    _ensure_heif()
    try:
        pil_img = Image.open(io.BytesIO(raw_bytes))
        frame_count = getattr(pil_img, 'n_frames', 1)
        pil_img.load()
    except Exception:
        raise ValueError(f'Unable to decode image "{filename}". File may be corrupted or an invalid {ext.upper()} image.')

    vision_pil, ocr_pil, metrics = _preprocess_cv_image(pil_img)
    metrics['frame_count'] = int(frame_count)
    vision_bytes, vw, vh = _pil_to_jpeg_bytes(vision_pil, MAX_VISION_EDGE, quality=88)
    preview_bytes, pw, ph = _pil_to_jpeg_bytes(vision_pil, MAX_PREVIEW_EDGE, quality=82)
    ocr_text, ocr_langs = _run_optional_tesseract(ocr_pil)

    notes = []
    if frame_count > 1:
        notes.append(f'Animated GIF ({frame_count} frames); primary frame extracted for inspection.')
    if ocr_text:
        notes.append(f'Local OCR ({ocr_langs}):\n{ocr_text[:MAX_OCR_CHARS_PER_PAGE]}')

    return {
        'kind': 'image',
        'mime_type': mimetypes.guess_type(filename)[0] or f'image/{ext}',
        'page_count': 1,
        'is_scanned': bool(ocr_text),
        'ocr_languages': ocr_langs or 'eng+hin+guj (Gemini Vision)',
        'extracted_text': '\n\n'.join(notes),
        'pages': [{'page_number': 1, 'label': 'Image', 'text': '\n\n'.join(notes)}] if notes else [],
        'visual_assets': [
            {
                'page_number': 1,
                'label': f'{filename} (Preprocessed High-Res)',
                'mime_type': 'image/jpeg',
                'width': vw,
                'height': vh,
                'is_preview': False,
                'image_bytes': vision_bytes,
            },
            {
                'page_number': 1,
                'label': f'{filename} (Preview)',
                'mime_type': 'image/jpeg',
                'width': pw,
                'height': ph,
                'is_preview': True,
                'image_bytes': preview_bytes,
            },
        ],
        'metadata': {
            **metrics,
            'tesseract_used': bool(ocr_text),
            'vision_resolution': f'{vw}x{vh}',
        },
    }


def _process_pdf(filename: str, raw_bytes: bytes) -> dict[str, Any]:
    import pymupdf as fitz
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = os.path.join(tmpdir, 'upload.pdf')
        with open(tmp_path, 'wb') as f:
            f.write(raw_bytes)
        try:
            doc = fitz.open(tmp_path)
        except Exception:
            raise ValueError(f'Could not open PDF "{filename}". Ensure it is a valid, uncorrupted PDF.')

        if doc.needs_pass:
            doc.close()
            raise ValueError(f'PDF "{filename}" is password-protected. Please remove the password and re-upload.')

        page_count = len(doc)
        if page_count == 0:
            doc.close()
            raise ValueError(f'PDF "{filename}" contains zero pages.')

        max_vision_pages = int(getattr(settings, 'MAX_SCANNED_PAGES_VISION', 6))
        pages_out = []
        visual_assets = []
        scanned_pages = []
        visual_pages = []
        ocr_langs_used = set()

        for idx in range(page_count):
            pno = idx + 1
            page = doc[idx]
            text = (page.get_text('text') or '').strip()
            img_count = len(page.get_images(full=False))
            draw_count = len(page.get_drawings())
            likely_scanned = len(text) < 40 and (img_count > 0 or draw_count > 5 or page_count <= max_vision_pages)
            has_diagrams = img_count > 0 or draw_count > 12

            if likely_scanned and len(text) < 40:
                scanned_pages.append(pno)

            # Always keep Page 1 as a clean UI preview thumbnail; send scanned/visual pages up to cap to Gemini Vision
            need_vision = (likely_scanned or has_diagrams) and len(visual_pages) < max_vision_pages
            if pno == 1 or need_vision:
                dpi = 180 if need_vision else 130
                pix = page.get_pixmap(dpi=dpi, alpha=False)
                pil_page = Image.frombytes('RGB', [pix.width, pix.height], pix.samples)
                vision_pil, ocr_pil, page_metrics = _preprocess_cv_image(pil_page)
                if pno == 1:
                    prev_bytes, pw, ph = _pil_to_jpeg_bytes(vision_pil, MAX_PREVIEW_EDGE, quality=80)
                    visual_assets.append({
                        'page_number': 1,
                        'label': f'{filename} · Page 1 Preview',
                        'mime_type': 'image/jpeg',
                        'width': pw,
                        'height': ph,
                        'is_preview': True,
                        'image_bytes': prev_bytes,
                    })
                if need_vision:
                    v_bytes, vw, vh = _pil_to_jpeg_bytes(vision_pil, MAX_VISION_EDGE, quality=86)
                    visual_assets.append({
                        'page_number': pno,
                        'label': f'{filename} · Page {pno}' + (' (Scanned/OCR)' if pno in scanned_pages else ' (Visual)'),
                        'mime_type': 'image/jpeg',
                        'width': vw,
                        'height': vh,
                        'is_preview': False,
                        'image_bytes': v_bytes,
                    })
                    visual_pages.append(pno)
                    if not text or pno in scanned_pages:
                        ocr_txt, langs = _run_optional_tesseract(ocr_pil)
                        if ocr_txt:
                            text = f'[OCR Extracted]\n{ocr_txt[:MAX_OCR_CHARS_PER_PAGE]}'
                            ocr_langs_used.update(langs.split('+'))

            page_header = f'[Page {pno}' + (' - Scanned/Visual' if pno in scanned_pages else '') + ']'
            page_body = text or '(No selectable text; page image attached for multimodal Vision/OCR inspection.)'
            pages_out.append({'page_number': pno, 'label': f'Page {pno}', 'text': f'{page_header}\n{page_body}'})

        doc.close()

    extracted = '\n\n'.join(p['text'] for p in pages_out)
    return {
        'kind': 'pdf',
        'mime_type': 'application/pdf',
        'page_count': page_count,
        'is_scanned': bool(scanned_pages),
        'ocr_languages': '+'.join(sorted(ocr_langs_used)) if ocr_langs_used else ('eng+hin+guj (Gemini Vision)' if visual_pages else ''),
        'extracted_text': extracted,
        'pages': pages_out,
        'visual_assets': visual_assets,
        'metadata': {
            'page_count': page_count,
            'scanned_pages': scanned_pages,
            'visual_pages_sent': visual_pages,
            'truncated_visual_pages': max(0, len(scanned_pages) - len(visual_pages)),
        },
    }


def _rows_to_markdown(rows: list[list[str]], max_rows: int = 30) -> str:
    if not rows:
        return ''
    clean_rows = [[str(c or '').replace('\n', ' ').strip() for c in r] for r in rows[:max_rows]]
    width = max((len(r) for r in clean_rows), default=0)
    if width == 0:
        return ''
    norm = [r + [''] * (width - len(r)) for r in clean_rows]
    header = '| ' + ' | '.join(norm[0]) + ' |'
    sep = '| ' + ' | '.join(['---'] * width) + ' |'
    body = '\n'.join('| ' + ' | '.join(r) + ' |' for r in norm[1:])
    return f'{header}\n{sep}\n{body}' if body else f'{header}\n{sep}'


def _process_docx(filename: str, raw_bytes: bytes) -> dict[str, Any]:
    from docx import Document as DocxDocument
    try:
        doc = DocxDocument(io.BytesIO(raw_bytes))
    except Exception:
        raise ValueError(f'Unable to read Word file "{filename}". Ensure it is a valid .docx document.')

    parts = []
    for p in doc.paragraphs:
        txt = p.text.strip()
        if txt:
            style_name = getattr(p.style, 'name', '') or ''
            if style_name.startswith('Heading'):
                parts.append(f'## {txt}')
            else:
                parts.append(txt)

    for idx, tbl in enumerate(doc.tables, start=1):
        rows = [[cell.text for cell in row.cells] for row in tbl.rows]
        md = _rows_to_markdown(rows)
        if md:
            parts.append(f'[Table {idx}]\n{md}')

    visual_assets = []
    for rel in doc.part.rels.values():
        if len(visual_assets) >= MAX_DOCX_VISUALS:
            break
        if 'image' in rel.reltype:
            try:
                img_bytes = rel.target_part.blob
                pil_img = Image.open(io.BytesIO(img_bytes))
                vision_pil, _, _ = _preprocess_cv_image(pil_img)
                v_bytes, vw, vh = _pil_to_jpeg_bytes(vision_pil, 1600, quality=85)
                idx_img = len(visual_assets) + 1
                visual_assets.append({
                    'page_number': idx_img,
                    'label': f'{filename} · Embedded Image {idx_img}',
                    'mime_type': 'image/jpeg',
                    'width': vw,
                    'height': vh,
                    'is_preview': idx_img == 1,
                    'image_bytes': v_bytes,
                })
            except Exception:
                continue

    extracted = '\n\n'.join(parts).strip()
    if not extracted and not visual_assets:
        raise ValueError(f'Word file "{filename}" contains no readable text or images.')

    return {
        'kind': 'word',
        'mime_type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'page_count': max(1, len(doc.paragraphs) // 35 + 1),
        'is_scanned': False,
        'ocr_languages': 'eng+hin+guj (Gemini Vision)' if visual_assets else '',
        'extracted_text': extracted or '(Document contains embedded images only; attached for visual inspection.)',
        'pages': [{'page_number': 1, 'label': 'Document', 'text': extracted}] if extracted else [],
        'visual_assets': visual_assets,
        'metadata': {
            'paragraph_count': len([p for p in doc.paragraphs if p.text.strip()]),
            'table_count': len(doc.tables),
            'embedded_images': len(visual_assets),
        },
    }


def _process_pptx(filename: str, raw_bytes: bytes) -> dict[str, Any]:
    from pptx import Presentation
    try:
        prs = Presentation(io.BytesIO(raw_bytes))
    except Exception:
        raise ValueError(f'Unable to read presentation "{filename}". Ensure it is a valid .pptx file.')

    pages_out = []
    visual_assets = []
    for s_idx, slide in enumerate(prs.slides, start=1):
        lines = [f'[Slide {s_idx}]']
        for shape in slide.shapes:
            if getattr(shape, 'has_text_frame', False) and shape.text_frame:
                for p in shape.text_frame.paragraphs:
                    t = p.text.strip()
                    if t:
                        lines.append(t)
            if getattr(shape, 'has_table', False) and shape.table:
                rows = [[c.text for c in r.cells] for r in shape.table.rows]
                md = _rows_to_markdown(rows)
                if md:
                    lines.append(md)
            if len(visual_assets) < MAX_PPTX_VISUALS and getattr(shape, 'shape_type', None) == 13:  # PICTURE
                try:
                    img_bytes = shape.image.blob
                    pil_img = Image.open(io.BytesIO(img_bytes))
                    vision_pil, _, _ = _preprocess_cv_image(pil_img)
                    v_bytes, vw, vh = _pil_to_jpeg_bytes(vision_pil, 1600, quality=85)
                    visual_assets.append({
                        'page_number': s_idx,
                        'label': f'{filename} · Slide {s_idx} Image',
                        'mime_type': 'image/jpeg',
                        'width': vw,
                        'height': vh,
                        'is_preview': len(visual_assets) == 0,
                        'image_bytes': v_bytes,
                    })
                except Exception:
                    pass
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                lines.append(f'Speaker Notes: {notes}')
        pages_out.append({'page_number': s_idx, 'label': f'Slide {s_idx}', 'text': '\n'.join(lines)})

    extracted = '\n\n'.join(p['text'] for p in pages_out).strip()
    if not extracted and not visual_assets:
        raise ValueError(f'Presentation "{filename}" contains no readable slides.')

    return {
        'kind': 'presentation',
        'mime_type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'page_count': max(1, len(prs.slides)),
        'is_scanned': False,
        'ocr_languages': 'eng+hin+guj (Gemini Vision)' if visual_assets else '',
        'extracted_text': extracted,
        'pages': pages_out,
        'visual_assets': visual_assets,
        'metadata': {
            'slide_count': len(prs.slides),
            'embedded_images': len(visual_assets),
        },
    }


def _df_summary(sheet_name: str, df: 'pd.DataFrame') -> tuple[str, dict]:
    import numpy as np
    import pandas as pd
    rows, cols = df.shape
    lines = [f'[Sheet: {sheet_name}] ({rows} rows x {cols} columns)']
    lines.append('Columns: ' + ', '.join(f'{c} ({str(df[c].dtype)})' for c in df.columns))

    nulls = {str(c): int(df[c].isna().sum()) for c in df.columns if int(df[c].isna().sum()) > 0}
    if nulls:
        lines.append('Missing values: ' + ', '.join(f'{k}: {v}' for k, v in nulls.items()))

    numeric_stats = {}
    num_cols = df.select_dtypes(include=[np.number]).columns.tolist()
    if num_cols:
        stat_lines = []
        for col in num_cols[:20]:
            s = pd.to_numeric(df[col], errors='coerce').dropna()
            if len(s) == 0:
                continue
            stats = {
                'count': int(len(s)),
                'sum': round(float(s.sum()), 4),
                'mean': round(float(s.mean()), 4),
                'median': round(float(s.median()), 4),
                'min': round(float(s.min()), 4),
                'max': round(float(s.max()), 4),
            }
            numeric_stats[str(col)] = stats
            stat_lines.append(
                f"- {col}: sum={stats['sum']}, mean={stats['mean']}, median={stats['median']}, min={stats['min']}, max={stats['max']} (n={stats['count']})"
            )
        if stat_lines:
            lines.append('Verified Pandas/NumPy Numeric Summary:\n' + '\n'.join(stat_lines))

    sample_df = df.head(30).fillna('')
    md_rows = [[str(c) for c in sample_df.columns]] + [[str(v) for v in row] for row in sample_df.values.tolist()]
    md_table = _rows_to_markdown(md_rows, max_rows=31)
    if md_table:
        lines.append(f'Sample Rows (first {min(30, rows)} of {rows}):\n{md_table}')

    chart_preview = None
    if num_cols and rows > 0:
        label_col = next((c for c in df.columns if c not in num_cols), None)
        chart_df = df.head(20)
        series_cols = [str(c) for c in num_cols[:3]]
        chart_rows = []
        for i, (_, r) in enumerate(chart_df.iterrows(), start=1):
            item = {'label': str(r[label_col])[:24] if label_col is not None else f'Row {i}'}
            for sc in num_cols[:3]:
                val = r[sc]
                item[str(sc)] = round(float(val), 4) if pd.notna(val) else 0
            chart_rows.append(item)
        chart_preview = {
            'title': f'{sheet_name} ({", ".join(series_cols)})',
            'series': series_cols,
            'data': chart_rows,
        }

    return '\n\n'.join(lines), {
        'sheet': sheet_name,
        'rows': int(rows),
        'columns': int(cols),
        'column_names': [str(c) for c in df.columns],
        'numeric_stats': numeric_stats,
        'chart_preview': chart_preview,
    }


def _process_spreadsheet(filename: str, ext: str, raw_bytes: bytes) -> dict[str, Any]:
    import pandas as pd
    try:
        if ext == 'csv':
            decoded = _decode_text_bytes(raw_bytes)
            sheets = {'CSV': pd.read_csv(io.StringIO(decoded))}
        else:
            sheets = pd.read_excel(io.BytesIO(raw_bytes), sheet_name=None, engine='openpyxl')
    except Exception as exc:
        raise ValueError(f'Unable to parse spreadsheet "{filename}": {str(exc)[:140]}')

    if not sheets:
        raise ValueError(f'Spreadsheet "{filename}" has no sheets or rows.')

    pages_out = []
    sheet_metas = []
    chart_preview = None
    for idx, (s_name, df) in enumerate(sheets.items(), start=1):
        summary_text, meta = _df_summary(str(s_name), df)
        if chart_preview is None and meta.get('chart_preview'):
            chart_preview = meta['chart_preview']
        sheet_metas.append(meta)
        pages_out.append({'page_number': idx, 'label': f'Sheet: {s_name}', 'text': summary_text})

    return {
        'kind': 'spreadsheet',
        'mime_type': 'text/csv' if ext == 'csv' else 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'page_count': len(pages_out),
        'is_scanned': False,
        'ocr_languages': '',
        'extracted_text': '\n\n'.join(p['text'] for p in pages_out),
        'pages': pages_out,
        'visual_assets': [],
        'metadata': {
            'sheet_count': len(sheet_metas),
            'sheets': [{k: v for k, v in m.items() if k != 'chart_preview'} for m in sheet_metas],
            'chart_preview': chart_preview,
        },
    }


def _process_text_or_code(filename: str, ext: str, raw_bytes: bytes) -> dict[str, Any]:
    text = _decode_text_bytes(raw_bytes).strip('\ufeff')
    if not text.strip():
        raise ValueError(f'File "{filename}" is empty.')

    kind = 'text' if ext in ('txt', 'md', 'json') else 'code'
    extra_meta = {'line_count': len(text.splitlines())}
    formatted = text

    if ext == 'json':
        try:
            parsed = json.loads(text)
            formatted = json.dumps(parsed, indent=2, ensure_ascii=False)
            extra_meta['json_type'] = type(parsed).__name__
            if isinstance(parsed, dict):
                extra_meta['top_keys'] = list(parsed.keys())[:25]
        except json.JSONDecodeError as je:
            extra_meta['json_warning'] = f'Invalid JSON near line {je.lineno}: {je.msg}'
    elif kind == 'code':
        lines = text.splitlines()
        numbered = '\n'.join(f'{i + 1}: {ln}' for i, ln in enumerate(lines[:1500]))
        if len(lines) > 1500:
            numbered += f'\n... ({len(lines) - 1500} additional lines omitted from preview; indexed via RAG)'
        formatted = numbered

    return {
        'kind': kind,
        'mime_type': mimetypes.guess_type(filename)[0] or 'text/plain',
        'page_count': max(1, (extra_meta['line_count'] // 60) + 1),
        'is_scanned': False,
        'ocr_languages': '',
        'extracted_text': formatted,
        'pages': [{'page_number': 1, 'label': filename, 'text': formatted}],
        'visual_assets': [],
        'metadata': extra_meta,
    }


def process_uploaded_file(filename: str, raw_bytes: bytes) -> dict[str, Any]:
    clean_name = os.path.basename(filename or 'upload').strip() or 'upload'
    ext = clean_name.rsplit('.', 1)[-1].lower() if '.' in clean_name else ''
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f'Unsupported file format ".{ext or "unknown"}" for "{clean_name}". Supported formats: {SUPPORTED_EXTENSIONS_DISPLAY}.'
        )
    max_mb = int(getattr(settings, 'MAX_UPLOAD_FILE_MB', 10))
    if not raw_bytes:
        raise ValueError(f'Uploaded file "{clean_name}" is empty.')
    if len(raw_bytes) > max_mb * 1024 * 1024:
        raise ValueError(f'File "{clean_name}" exceeds the {max_mb} MB upload limit.')

    if ext in IMAGE_EXTENSIONS:
        res = _process_image(clean_name, ext, raw_bytes)
    elif ext == 'pdf':
        res = _process_pdf(clean_name, raw_bytes)
    elif ext == 'docx':
        res = _process_docx(clean_name, raw_bytes)
    elif ext == 'pptx':
        res = _process_pptx(clean_name, raw_bytes)
    elif ext in ('xlsx', 'csv'):
        res = _process_spreadsheet(clean_name, ext, raw_bytes)
    else:
        res = _process_text_or_code(clean_name, ext, raw_bytes)

    clean_pages = [
        {
            **p,
            'label': _clean_pg_text(str(p.get('label') or '')),
            'text': _clean_pg_text(str(p.get('text') or '')),
        }
        for p in (res.get('pages') or [])
    ]
    return {
        'filename': _clean_pg_text(clean_name),
        'ext': ext,
        'file_size': len(raw_bytes),
        **res,
        'extracted_text': _clean_pg_text(res.get('extracted_text') or ''),
        'pages': clean_pages,
    }
