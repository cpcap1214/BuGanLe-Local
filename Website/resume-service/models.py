import uuid
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator

class Model(BaseModel):
    # Preserve editor text verbatim. Trimming on every save makes the client see
    # a perpetual difference and repeatedly save the same draft.
    model_config = ConfigDict(extra='forbid')

class Bullet(Model):
    id: str = Field(min_length=1, max_length=80)
    text: str = Field(max_length=1500)
    source: str = Field(max_length=1500)
    reason: str = Field(default='', max_length=1000)
    requirement: str = Field(default='', max_length=1000)

class Entry(Model):
    id: str = Field(min_length=1, max_length=80)
    section: Literal['Experience', 'Projects', 'Education']
    title: str = Field(max_length=200)
    organization: str = Field(default='', max_length=200)
    date: str = Field(default='', max_length=100)
    location: str = Field(default='', max_length=150)
    included: bool = True
    bullets: list[Bullet] = Field(default_factory=list, max_length=12)

class Resume(Model):
    name: str = Field(default='', max_length=150)
    email: str = Field(default='', max_length=200)
    location: str = Field(default='', max_length=150)
    phone: str = Field(default='', max_length=80)
    website: str = Field(default='', max_length=500)
    summary: str = Field(default='', max_length=2000)
    skills: str = Field(default='', max_length=2000)
    entries: list[Entry] = Field(default_factory=list, max_length=30)

    @field_validator('website')
    @classmethod
    def url(cls, v):
        if v and not v.startswith('https://'):
            raise ValueError('Website must start with https://')
        return v

    @model_validator(mode='after')
    def unique_ids(self):
        ids = [e.id for e in self.entries]
        bullets = [b.id for e in self.entries for b in e.bullets]
        if len(ids) != len(set(ids)) or len(bullets) != len(set(bullets)):
            raise ValueError('Duplicate entry or bullet IDs')
        return self

class Job(Model):
    id: str = Field(default='', max_length=150)
    title: str = Field(default='', max_length=300)
    company: str = Field(default='', max_length=300)
    description: str = Field(default='', max_length=40000)
    url: str = Field(default='', max_length=2000)

class Question(Model):
    question: str = Field(max_length=500)
    answer: str = Field(default='', max_length=2000)

class Layout(Model):
    header_alignment: Literal['left', 'center', 'right'] = 'center'
    margins: Literal['narrow', 'normal', 'wide'] = 'normal'

class AssessmentDimension(Model):
    score: int = Field(ge=0, le=25, strict=True)
    reason: str = Field(min_length=1, max_length=600)

class ResumeAssessment(Model):
    relevance: AssessmentDimension
    evidence: AssessmentDimension
    clarity: AssessmentDimension
    completeness: AssessmentDimension
    improvements: list[str] = Field(min_length=1, max_length=4)
    generated_at: str = ''
    job_title: str = ''
    company: str = ''

class FitCriterion(Model):
    title: str = Field(default='', max_length=60)
    requirement: str = Field(min_length=1, max_length=1200)
    importance: Literal['required', 'preferred'] = 'required'
    evidence: str = Field(default='', max_length=1500)
    status: Literal['matched', 'partial', 'not_shown']
    reason: str = Field(default='', max_length=300)
    advice: str = Field(default='', max_length=1000)

class FitReview(Model):
    operation_id: str = ""
    score: int = Field(ge=0, le=100, strict=True)
    summary: str = Field(default='', max_length=300)
    criteria: list[FitCriterion] = Field(min_length=1, max_length=12)
    generated_at: str
    job_title: str
    company: str
    source_name: str = Field(max_length=300)

class FitRequest(Model):
    prepare_document: bool = False
    save_result: bool = False
    operation_id: str = Field(default="", max_length=36)
    document_id: str = Field(default="", max_length=100)
    revision: int | None = Field(default=None, ge=1)
    resume_text: str = Field(default="", max_length=60000)
    resume: Resume
    job: Job
    source_name: str = Field(default='目前履歷', max_length=300)
    consent: bool = False

JobSetKey = Literal['2027-internships', '2027-new-grad']

class Document(Model):
    job_set_key: Literal['', '2027-internships', '2027-new-grad'] = ''
    batch_pending: bool = False
    batch_id: str = Field(default="", max_length=36)
    batch_status: Literal["", "queued", "succeeded", "failed"] = ""
    batch_error: str = Field(default="", max_length=300)
    fit_review: FitReview | None = None
    review_assessment: ResumeAssessment | None = None
    section_order: list[Literal['contact', 'summary', 'Experience', 'Projects', 'Education', 'skills']] = Field(default_factory=list, max_length=6)
    single_content: bool = False
    title: str = Field(default='Untitled resume', max_length=300)
    job: Job = Field(default_factory=Job)
    base: Resume = Field(default_factory=Resume)
    resume: Resume = Field(default_factory=Resume)
    theme: Literal['engineeringresumes', 'classic', 'engineeringclassic', 'moderncv', 'sb2nov'] = 'engineeringresumes'
    layout: Layout | None = None
    page_target: Literal[1, 2] = 1
    questions: list[Question] = Field(default_factory=list, max_length=3)
    notes: list[str] = Field(default_factory=list, max_length=20)
    demo: bool = False
    review_resume: Resume | None = None
    review_original: Resume | None = None
    review_decisions: dict[str, bool] = Field(default_factory=dict, max_length=500)

class Save(Model):
    revision: int = Field(ge=0)
    document: Document

class TaskRequest(Model):
    batch: bool = False
    kind: Literal['tailor', 'render', 'analyze']
    revision: int = Field(ge=1)
    consent: bool = False
    version: Literal['base', 'tailored'] = 'tailored'

class RewriteRequest(Model):
    revision: int = Field(ge=1)
    version: Literal['base', 'tailored']
    entry_id: str = Field(max_length=100)
    bullet_id: str = Field(max_length=100)
    style: Literal['concise', 'impact', 'job']
    consent: bool = False


class BatchRequest(Model):
    job_set_key: Literal['', '2027-internships', '2027-new-grad'] = ''
    request_id: uuid.UUID
    document_id: str = Field(default='', max_length=100)
    revision: int | None = Field(default=None, ge=1)
    uploaded: Document | None = None
    jobs: list[Job] = Field(min_length=1, max_length=20)
    consent: bool = False

    @model_validator(mode='after')
    def sources(self):
        if bool(self.document_id) == bool(self.uploaded):
            raise ValueError('Choose one resume source')
        keys = [job.id or job.url or (job.company + ':' + job.title) for job in self.jobs]
        if len(set(keys)) != len(keys):
            raise ValueError('Duplicate jobs')
        if any(len(job.description.strip()) < 40 for job in self.jobs):
            raise ValueError('Job description too short')
        return self


class JobSetData(Model):
    jobs: list[Job] = Field(default_factory=list, max_length=500)
    document_id: str = Field(default='', max_length=100)
    uploaded: Document | None = None

class JobSetUpdate(Model):
    action: Literal['add', 'remove', 'source']
    job: Job | None = None
    job_id: str = Field(default='', max_length=150)
    document_id: str = Field(default='', max_length=100)
    uploaded: Document | None = None
    revision: int | None = Field(default=None, ge=1)

    @model_validator(mode='after')
    def validate_action(self):
        if self.action == 'add' and (self.job is None or not self.job.id):
            raise ValueError('Job ID required')
        if self.action == 'remove' and not self.job_id:
            raise ValueError('Job ID required')
        if self.document_id and self.uploaded:
            raise ValueError('Choose one resume source')
        if self.action == 'source' and self.revision is None:
            raise ValueError('Source revision required')
        return self
