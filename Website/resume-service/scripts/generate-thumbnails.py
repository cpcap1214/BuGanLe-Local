"""Regenerate static template thumbnails with the same renderer as exported PDFs.
Run from resume-service: uv run python scripts/generate-thumbnails.py
"""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pymupdf
from engine import render
from models import Document, Resume, Entry, Bullet

resume = Resume(
    name='Alex Chen', email='alex@example.com', location='Taipei, Taiwan',
    summary='Software engineer building thoughtful products and reliable systems.',
    skills='TypeScript · Python · React · SQL',
    entries=[
        Entry(id='work', section='Experience', title='Software Engineer', organization='Northstar', date='2023 – Present', bullets=[
            Bullet(id=str(i), text=text, source=text) for i, text in enumerate([
                'Built reliable services used by thousands of customers.',
                'Collaborated with designers to deliver accessible products.',
                'Improved performance through testing and monitoring.',
            ])
        ]),
        Entry(id='project', section='Projects', title='Campus Opportunities', organization='Personal project', date='2022 – 2023',
              bullets=[Bullet(id='p', text='Designed a platform connecting students with opportunities.', source='')]),
        Entry(id='edu', section='Education', title='B.S. in Computer Science', organization='Example University', date='2019 – 2023'),
    ],
)
destination = Path(__file__).resolve().parents[2] / 'public' / 'resume-templates'
destination.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    for theme in ['engineeringresumes', 'classic', 'engineeringclassic', 'moderncv', 'sb2nov']:
        pdf = Path(tmp) / f'{theme}.pdf'
        render(Document(theme=theme, resume=resume), pdf)
        with pymupdf.open(pdf) as doc:
            doc[0].get_pixmap(matrix=pymupdf.Matrix(.6, .6)).save(destination / f'{theme}.png')
        print(theme)
