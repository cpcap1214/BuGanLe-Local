"""Check shared resume typography inside the editor's surrounding styles."""
from pathlib import Path

from playwright.sync_api import sync_playwright

from engine import layout_css
from models import Document, Resume


def test_editor_styles_preserve_resume_header_spacing():
    website = Path(__file__).resolve().parent.parent
    public = website / 'public'
    css = layout_css()
    studio_css = (website / 'components/resume/resume.css').read_text()
    script = (public / 'resume-layout.js').read_text().replace('export function ', 'function ')
    resume = Resume(name='Alex Chen', email='alex@example.com',
                    phone='+886-912345678', website='https://example.com')
    doc = Document(base=resume, resume=resume)
    with sync_playwright() as api:
        browser = api.chromium.launch(headless=True)
        try:
            page = browser.new_page()
            for theme in ['engineeringresumes', 'classic', 'engineeringclassic', 'moderncv', 'sb2nov']:
                doc.theme = theme
                for styles in [css, css + studio_css, studio_css + css]:
                    page.set_content('<style>' + styles + '</style><div class="resume-studio"><main id="resume"></main></div>')
                    page.add_script_tag(content=script)
                    page.evaluate('(doc) => renderResume(document.getElementById("resume"), doc)', doc.model_dump())
                    page.evaluate('() => document.fonts.ready')
                    metrics = page.evaluate('''() => {
                        const name = document.querySelector('.live-paper h1');
                        const contacts = document.querySelector('.live-paper-contacts');
                        const glyphBounds = (node) => {
                            const range = document.createRange();
                            range.selectNodeContents(node);
                            return range.getBoundingClientRect();
                        };
                        return {
                            margin: parseFloat(getComputedStyle(name).marginBottom),
                            gap: glyphBounds(contacts).top - glyphBounds(name).bottom,
                            headerHeight: document.querySelector('.live-paper-header').getBoundingClientRect().height,
                        };
                    }''')
                    assert metrics['margin'] > 26, (theme, metrics)
                    assert metrics['gap'] > 0, (theme, metrics)
                    if styles == css:
                        standalone = metrics
                    else:
                        assert metrics == standalone, (theme, metrics, standalone)
        finally:
            browser.close()
