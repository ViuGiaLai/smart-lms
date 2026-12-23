"""Private extraction and citation rules. No AI provider or database needed."""
import io
import json
import unittest
import zipfile
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException, UploadFile
from PyPDF2 import PdfWriter
from PyPDF2.generic import DecodedStreamObject, NameObject, DictionaryObject
from routers import personal


def docx(content):
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("word/document.xml", content)
    return output.getvalue()


def pdf(pages=1, locked=False):
    writer = PdfWriter()
    writer.add_blank_page(300, 500)
    page = writer.pages[0]
    font = DictionaryObject({NameObject("/Type"): NameObject("/Font"),
                             NameObject("/Subtype"): NameObject("/Type1"),
                             NameObject("/BaseFont"): NameObject("/Helvetica")})
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 12 Tf 20 100 Td (Python for beginners) Tj ET")
    page[NameObject("/Contents")] = stream
    for _ in range(1, pages):
        writer.add_blank_page(300, 500)
    if locked:
        writer.encrypt("demo")
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


class TestPrivateSource(unittest.IsolatedAsyncioTestCase):
    async def test_pdf(self):
        result = await personal.read_source(UploadFile(io.BytesIO(pdf()), filename="source.pdf"))
        self.assertEqual(result["content"], "Python for beginners")

    async def test_docx(self):
        data = docx('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                    '<w:p><w:t>Lập trình </w:t><w:t>căn bản</w:t></w:p><w:p><w:t>Python</w:t></w:p></w:document>')
        self.assertEqual(personal.extract(data, "source.docx"), "Lập trình căn bản\n\nPython")

    async def test_invalid_files(self):
        for raw, name, status in [
            (pdf(121), "source.pdf", 422), (pdf(locked=True), "source.pdf", 422),
            (b"wrong", "source.pdf", 415), (b"PK\x03\x04", "source.docx", 422),
            (docx('<!DOCTYPE d><d/>'), "source.docx", 422),
            (b"x"*(personal.MAX_FILE+1), "source.docx", 413),
            (docx('<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:t>'
                  + "x"*(personal.MAX_TEXT+1) + '</w:t></w:p>'), "source.docx", 413)
        ]:
            with self.subTest(name=name, size=len(raw)):
                with self.assertRaises(HTTPException) as ctx:
                    await personal.read_source(UploadFile(io.BytesIO(raw), filename=name))
                self.assertEqual(ctx.exception.status_code, status)

    async def test_source_grounding(self):
        source = "Hàm Python được khai báo bằng từ khóa def."
        data = personal.Question(question="Khai báo hàm như thế nào?", passages=[source])
        with patch.object(personal.genai, 'GenerativeModel') as provider, patch.object(
                personal, 'record_usage', new_callable=AsyncMock) as usage:
            model = provider.return_value
            for quote in ("Trích dẫn không tồn tại.", source):
                model.generate_content.return_value = SimpleNamespace(text=json.dumps({"answer":"Dùng def.","quote":quote}))
                reply = await personal.answer(data, 42)
                self.assertEqual(reply["answer"], "Dùng def." if quote == source else None)
            self.assertEqual(usage.await_count, 2)
            model.generate_content.side_effect = TimeoutError()
            with self.assertRaises(HTTPException) as ctx:
                await personal.answer(data, 42)
            self.assertEqual(ctx.exception.status_code, 503)
