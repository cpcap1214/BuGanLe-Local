"""Server-only settings. Credentials never enter API responses or browser code."""
import os


def ai_key():
    return (os.environ.get('RESUME_OPENAI_API_KEY') or
            os.environ.get('OPENAI_CV_API_KEY') or
            os.environ.get('OPENAI_API_KEY') or '').strip()
