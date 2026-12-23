from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import AwareDatetime, BaseModel, Field, model_validator


# ── Question option ───────
class QuestionOption(BaseModel):
    key: str  # "A", "B", "C", "D"
    text: str


# ── Quiz Question ─────────
QuestionKind = Literal["single", "multiple", "boolean", "fill", "short", "essay"]


class QuizQuestionBase(BaseModel):
    kind: QuestionKind = "single"
    question_text: str
    options: list[QuestionOption]
    correct_answer: str
    explanation: str | None = None
    order_index: int = Field(0, ge=0)


class QuizQuestionCreate(QuizQuestionBase):
    @model_validator(mode="after")
    def validate_multiple_choice(self):
        if not self.question_text.strip():
            raise ValueError("Nội dung câu hỏi không được rỗng")
        self.correct_answer = self.correct_answer.strip()
        if self.kind in {"fill", "short", "essay"}:
            self.options = []
            if self.kind == "essay":
                self.correct_answer = ""
            elif not self.correct_answer or len(self.correct_answer) > 500:
                raise ValueError("Nhập đáp án mẫu dài tối đa 500 ký tự.")
            return self
        expected = ["A", "B"] if self.kind == "boolean" else ["A", "B", "C", "D"]
        if [opt.key for opt in self.options] != expected or any(not opt.text.strip() for opt in self.options):
            raise ValueError("Vui lòng nhập đủ các phương án theo thứ tự.")
        keys = set(self.correct_answer.upper().split(","))
        if not keys <= set(expected) or (len(keys) > 1) != (self.kind == "multiple"):
            raise ValueError("Cần chọn đúng số đáp án cho loại câu hỏi.")
        self.correct_answer = ",".join(sorted(keys))
        if not (self.explanation or "").strip():
            raise ValueError("Lời giải thích không được rỗng")
        return self


class QuizQuestionResponse(QuizQuestionBase):
    id: int
    quiz_id: int

    model_config = {"from_attributes": True}


class QuizStudentQuestionResponse(BaseModel):
    kind: QuestionKind = "single"
    id: int
    quiz_id: int
    question_text: str
    options: list[QuestionOption]
    order_index: int

    model_config = {"from_attributes": True}


# ── Quiz ────────
class QuizBase(BaseModel):
    max_attempts: int | None = Field(None, ge=1, le=100)
    shuffle: bool = False
    lesson_id: int | None = None
    title: str = Field(..., min_length=1, max_length=512)
    description: str | None = None
    time_limit: int | None = Field(None, ge=0)
    pass_score: float = Field(0.6, ge=0.0, le=1.0)
    opens_at: AwareDatetime | None = None
    closes_at: AwareDatetime | None = None


class QuizCreate(QuizBase):
    questions: list[QuizQuestionCreate] = []
    bank_question_ids: list[int] = Field(default_factory=list, max_length=100)


class QuizUpdate(BaseModel):
    max_attempts: int | None = Field(None, ge=1, le=100)
    shuffle: bool = False
    lesson_id: int | None = None
    title: str | None = Field(None, min_length=1, max_length=512)
    description: str | None = None
    time_limit: int | None = Field(None, ge=0)
    pass_score: float | None = Field(None, ge=0.0, le=1.0)
    opens_at: AwareDatetime | None = None
    closes_at: AwareDatetime | None = None


class QuizResponse(QuizBase):
    is_required: bool = True
    id: int
    course_id: int
    is_ai_generated: bool
    created_at: datetime
    questions: list[QuizQuestionResponse] = []

    model_config = {"from_attributes": True}


class AttemptStatus(BaseModel):
    availability: Literal["open", "resume", "upcoming", "closed", "pending", "exhausted", "finalizing", "unavailable"]
    used: int
    server_time: datetime
    action_at: datetime | None


class QuizStudentResponse(QuizBase):
    is_required: bool = True
    attempt_status: AttemptStatus | None = None
    question_count: int = 0
    id: int
    course_id: int
    is_ai_generated: bool
    created_at: datetime
    questions: list[QuizStudentQuestionResponse] = []

    model_config = {"from_attributes": True}


# ── Submission ──
class QuizDraftRequest(BaseModel):
    attempt_token: str = Field(min_length=32, max_length=32)
    version: int = Field(ge=0)
    answers: dict[str, str] = Field(max_length=1000)


class SubmitQuizRequest(BaseModel):
    draft_version: int | None = Field(None, ge=0)
    answers: dict[str, str] = Field(default_factory=dict)  # {question_id: selected_key}
    time_spent: int | None = None
    attempt_token: str | None = Field(None, max_length=32)


class QuizQuestionResult(BaseModel):
    question_id: int
    selected: str | None = None
    correct_answer: str
    is_correct: bool
    explanation: str = ""
    question_text: str = ""


class QuizSubmissionResponse(BaseModel):
    pending_review: bool = False
    feedback: str | None = None
    id: int
    quiz_id: int
    user_id: int
    score: float | None
    passed: bool
    answers: dict[str, Any]
    submitted_at: datetime
    correct_count: int | None = None
    total_questions: int | None = None
    results: list[QuizQuestionResult] = []

    model_config = {"from_attributes": True}


# ── AI Generation ─────────
# Giới hạn le=30 khớp với GenerateQuizRequest của AI Service (nếu vượt, AI trả 422
# và Backend sẽ báo 502 "AI từ chối" — gây nhầm lẫn cho giảng viên).
DifficultyLiteral = Literal["easy", "medium", "hard", "mixed"]
# Bloom Taxonomy – đặc tả §V.2 "Sinh đề thi AI (Bloom)" và §X giai đoạn 4.
BloomLiteral = Literal["remember", "understand", "apply", "analyze", "evaluate", "create", "mixed"]


class AIQuizGenRequest(BaseModel):
    course_id: int
    lesson_id: int | None = None
    topic: str
    num_questions: int = Field(10, ge=1, le=30)
    difficulty: DifficultyLiteral = "medium"
    bloom_level: BloomLiteral = "mixed"


class AIQuizGenPreviewRequest(BaseModel):
    lesson_id: int | None = None
    topic: str
    num_questions: int = Field(5, ge=1, le=30)
    difficulty: DifficultyLiteral = "medium"
    bloom_level: BloomLiteral = "mixed"
    course_id: int | None = None
