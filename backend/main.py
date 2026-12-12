"""Rebuilt FastAPI backend for Explain-to-Simulate (Team Code Crafters)."""

from __future__ import annotations

import difflib
import hashlib
import io
import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

from docx import Document
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from pypdf import PdfReader

# Load backend/.env without ever modifying or overwriting it
_ENV_PATH = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=_ENV_PATH)

logger = logging.getLogger("explain_to_simulate")
logging.basicConfig(level=logging.INFO)

MODELS_CHAIN: List[str] = ["gemini-3.5-flash-lite", "gemini-3.8-flash"]
LEARN_CACHE: Dict[str, Any] = {}
ROI_CACHE: Dict[str, Any] = {}
DEBUG_CACHE: Dict[str, Any] = {}

SUPPORTED_UPLOAD_EXTENSIONS = {".pdf", ".docx", ".txt", ".c", ".cpp", ".java", ".py"}
ALLOWED_COLORS = {"blue", "orange", "green", "purple", "red", "teal"}
ALLOWED_SHAPES = {"train_engine", "train_coach", "plate", "shelf", "token", "block"}

BEGINNER_KEYWORD_RULE = (
    "CRITICAL LANGUAGE & KEYWORD RULES:\n"
    "1. Write every explanation, caption, question, peer reaction, summary, warning, and flashcard bullet "
    "in simple, everyday beginner English.\n"
    "2. PRESERVE REAL CODING KEYWORDS: Always use accurate programming terms such as variable, pointer, "
    "node, head, next, null, array, index, loop, function, stack, queue, and return, explaining what they do "
    "in plain words.\n"
    "3. NEVER replace 'variable' with 'box' or 'pointer' with 'rope'."
)


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------


class UploadCodeResponse(BaseModel):
    filename: str
    code: str


class LearnCodeRequest(BaseModel):
    mode: Literal["topic", "code"] = Field(default="code")
    topic_name: str = Field(default="")
    code: str = Field(default="")
    language: str = Field(default="Auto-Detect")


class AnalogyObject(BaseModel):
    id: str
    label: str
    shape: str = "block"
    x: float
    y: float
    z: float = 0.0
    color: str = "blue"


class AnalogyLink(BaseModel):
    from_id: str
    to_id: str
    label: str = "next link"


class AnalogyStep(BaseModel):
    step_number: int
    caption: str
    objects: List[AnalogyObject]
    links: List[AnalogyLink]
    active_id: Optional[str] = None


class DailyLifeAnalogy(BaseModel):
    analogy_title: str
    steps: List[AnalogyStep]


class StackVariable(BaseModel):
    id: str
    name: str
    value_display: str
    x: float = -4.2
    y: float = 2.0
    z: float = 0.0


class StackFrame(BaseModel):
    id: str
    function_name: str
    variables: List[StackVariable] = Field(default_factory=list)


class HeapObject(BaseModel):
    id: str
    value: str
    role: str = "object"
    shape: str = "node_sphere"  # node_sphere | array_cell | null_badge
    x: float = 2.2
    y: float = 1.6
    z: float = 0.0
    color: str = "blue"


class ReferenceWire(BaseModel):
    from_var_id: str
    to_obj_id: str
    label: str = "points to"


class StructureLink(BaseModel):
    from_obj_id: str
    to_obj_id: str
    label: str = "next"  # left | right | next | index


class CodeWalkthroughStep(BaseModel):
    step_number: int
    line_number: int
    code_line: str
    plain_explanation: str
    stack_frames: List[StackFrame] = Field(default_factory=list)
    heap_objects: List[HeapObject] = Field(default_factory=list)
    reference_wires: List[ReferenceWire] = Field(default_factory=list)
    structure_links: List[StructureLink] = Field(default_factory=list)
    active_target_id: Optional[str] = None


class CodeWalkthrough(BaseModel):
    concept_title: str
    full_code: str
    steps: List[CodeWalkthroughStep]


class TeachingQuestion(BaseModel):
    question_text: str
    expected_logic: str


class AutoCorrectSchema(BaseModel):
    was_auto_corrected: bool
    correction_summary: str
    corrected_code: str


class DebugCodeRequest(BaseModel):
    code: str
    language: str = Field(default="Auto-Detect")


class DebugFixItem(BaseModel):
    line_number: int
    bug_type: str = "syntax"  # syntax | logic_memory
    original_line: str
    corrected_line: str
    reason: str


class DebugCodeResponse(BaseModel):
    has_bugs: bool
    corrected_code: str
    summary: str
    fixes: List[DebugFixItem] = Field(default_factory=list)


class LearnCodeResponse(BaseModel):
    was_auto_corrected: bool = False
    correction_summary: str = ""
    corrected_code: str = ""
    daily_life_analogy: DailyLifeAnalogy
    code_walkthrough: CodeWalkthrough
    teaching_questions: List[TeachingQuestion]


class EvaluateTeachingRequest(BaseModel):
    concept_title: str
    code: str
    question_index: int = Field(default=0, ge=0, le=1)
    question_text: str
    expected_logic: str
    user_answer: str
    nodes: List[Dict[str, Any]] = Field(default_factory=list)
    arrows: List[Dict[str, Any]] = Field(default_factory=list)
    stack_frames: List[Dict[str, Any]] = Field(default_factory=list)
    heap_objects: List[Dict[str, Any]] = Field(default_factory=list)
    reference_wires: List[Dict[str, Any]] = Field(default_factory=list)
    structure_links: List[Dict[str, Any]] = Field(default_factory=list)


class TeachingFlashcard(BaseModel):
    concept_title: str
    bullet_points: List[str]
    code_snippet: str
    mistake_made: str


class EvaluateTeachingResponse(BaseModel):
    is_correct: bool
    peer_reaction: str
    broken_node_ids: List[str]
    break_label: str
    what_is_right: str
    what_is_wrong: str
    how_to_correct_it: str
    flashcard: TeachingFlashcard


class ExamRoiRequest(BaseModel):
    subject_code: str = Field(..., min_length=2, description="VTU subject code, e.g. BCS304")


class ExamRoiConcept(BaseModel):
    concept: str
    repeat_percentage: int = Field(ge=0, le=100)


class ExamRoiResponse(BaseModel):
    subject_code: str
    concepts: List[ExamRoiConcept]


# ---------------------------------------------------------------------------
# FastAPI App & CORS
# ---------------------------------------------------------------------------

app = FastAPI(
    title="Explain-to-Simulate API",
    description="Dynamic beginner-friendly 3D code lessons, peer teaching checks, and VTU PYQ Exam ROI.",
    version="3.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Shared Helpers
# ---------------------------------------------------------------------------


def _get_gemini_client() -> Optional[genai.Client]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_key_here":
        return None
    try:
        return genai.Client(api_key=api_key)
    except Exception as exc:
        logger.warning("Could not initialize Gemini client: %s", exc)
        return None


def _extract_json_from_text(raw_text: str) -> Dict[str, Any]:
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            return json.loads(cleaned[start : end + 1])
        raise


def _normalize_color(color: str) -> str:
    c = (color or "").strip().lower()
    if c in ALLOWED_COLORS:
        return c
    if "sky" in c or "cyan" in c:
        return "teal"
    if "amber" in c or "yellow" in c:
        return "orange"
    if "emerald" in c:
        return "green"
    if "crimson" in c or "rose" in c:
        return "red"
    return "blue"


def _normalize_shape(shape: str) -> str:
    s = (shape or "").strip().lower()
    if s in ALLOWED_SHAPES:
        return s
    if "engine" in s:
        return "train_engine"
    if "coach" in s or "train" in s or "car" in s:
        return "train_coach"
    if "plate" in s or "dish" in s:
        return "plate"
    if "shelf" in s or "rack" in s:
        return "shelf"
    if "token" in s or "ticket" in s or "coin" in s:
        return "token"
    return "block"


def _split_code_lines(source_code: str) -> List[str]:
    lines = source_code.replace("\r\n", "\n").strip("\n").split("\n")
    return [line.rstrip() for line in lines] if any(l.strip() for l in lines) else []


def _format_numbered_code(lines: List[str]) -> str:
    return "\n".join(f"{idx}: {line}" for idx, line in enumerate(lines, start=1))


def _short_snippet(code: str, max_lines: int = 7) -> str:
    raw_lines = [l for l in _split_code_lines(code) if l.strip()]
    if not raw_lines:
        return code.strip()
    return "\n".join(raw_lines[:max_lines])


ALLOWED_HEAP_SHAPES = {"node_sphere", "array_cell", "null_badge"}
ALLOWED_STRUCT_LINK_LABELS = {"left", "right", "next", "index"}


def _detect_code_language(source_code: str, hint: str = "Auto-Detect") -> str:
    h = (hint or "").strip().lower()
    if h in {"python", "py"}:
        return "Python"
    if h == "java":
        return "Java"
    if h in {"javascript", "js"}:
        return "JavaScript"
    if h in {"c++", "cpp"}:
        return "C++"
    if h == "c":
        return "C"

    low = source_code.lower()
    if re.search(r"^\s*(?:def|elif)\s+", source_code, re.MULTILINE) or "is None" in source_code:
        return "Python"
    if "system.out" in low or "public class" in low or "public static" in low:
        return "Java"
    if "console.log" in low or re.search(r"\b(?:function|const|let)\s+\w+", low):
        return "JavaScript"
    return "C"


def _auto_correct_code_offline(
    raw_code: str,
    language: str = "Auto-Detect",
) -> tuple[str, bool, str]:
    """Deterministically fix common syntax typos, missing semicolons/colons, headers, and unclosed braces."""
    text = raw_code.replace("\r\n", "\n").strip("\n")
    if not text.strip():
        return text, False, ""

    lang = _detect_code_language(text, language)
    lines = text.split("\n")
    fixes: List[str] = []

    typo_map = [
        (r"\b(?:voiid|viod)\b", "void"),
        (r"\b(?:reutrn|retrun|rturn)\b", "return"),
        (r"\b(?:sturct|stuct)\b", "struct"),
        (r"\b(?:whlie|wihle)\b", "while"),
        (r"\bmaloc\b", "malloc"),
        (r"\b(?:pirntf|prinf)\b", "printf"),
        (r"\b(?:nulll|NULl)\b", "NULL"),
        (r"\btreu\b", "true"),
        (r"\bflase\b", "false"),
    ]

    cleaned_lines: List[str] = []
    typo_fixed = False
    semicolon_fixed = False
    colon_fixed = False

    for line in lines:
        cur = line.rstrip()
        for pat, repl in typo_map:
            new_cur = re.sub(pat, repl, cur)
            if new_cur != cur:
                cur = new_cur
                typo_fixed = True

        s = cur.strip()
        if s and not s.startswith(("#", "//", "/*", "*")):
            if lang == "Python":
                if (
                    re.match(r"^(?:def|class|if|elif|else|for|while)\b", s)
                    and not s.endswith((":", "\\", ","))
                ):
                    cur = cur + ":"
                    colon_fixed = True
            elif lang in {"C", "C++", "Java"}:
                is_header_or_ctrl = bool(
                    re.match(r"^(?:if|else|for|while|switch|typedef|struct|class|void|int|float|double|char|bool|Node)\b", s)
                    and (s.endswith(")") or s.endswith("{") or s.endswith(",") or "{" in s)
                )
                is_statement_candidate = (
                    re.match(r"^return\b", s)
                    or "=" in s
                    or "->" in s
                    or re.search(r"\b(?:printf|scanf|malloc|free)\s*\(", s)
                )
                if (
                    is_statement_candidate
                    and not is_header_or_ctrl
                    and not s.endswith((";", "{", "}", ":", ",", "\\", "("))
                ):
                    cur = cur + ";"
                    semicolon_fixed = True

        cleaned_lines.append(cur)

    if typo_fixed:
        fixes.append("fixed keyword typos")
    if colon_fixed:
        fixes.append("added missing ':' colons")
    if semicolon_fixed:
        fixes.append("added missing ';' semicolons")

    joined = "\n".join(cleaned_lines)

    if lang in {"C", "C++"}:
        headers_to_add: List[str] = []
        if re.search(r"\b(?:printf|scanf)\s*\(", joined) and "<stdio.h>" not in joined and "<iostream>" not in joined:
            headers_to_add.append("#include <stdio.h>")
        if re.search(r"\b(?:malloc|free)\s*\(", joined) and "<stdlib.h>" not in joined and "<cstdlib>" not in joined:
            headers_to_add.append("#include <stdlib.h>")
        if headers_to_add:
            joined = "\n".join(headers_to_add) + "\n" + joined
            fixes.append(f"added {', '.join(headers_to_add)}")

    if lang in {"C", "C++", "Java", "JavaScript"}:
        open_braces = joined.count("{")
        close_braces = joined.count("}")
        if open_braces > close_braces:
            missing_count = open_braces - close_braces
            joined = joined + ("\n}" * missing_count)
            fixes.append(f"closed {missing_count} missing brace" + ("s" if missing_count > 1 else ""))

    was_corrected = bool(fixes) and joined.strip() != text.strip()
    if not was_corrected:
        return text, False, ""

    summary = ", ".join(fixes)
    summary = summary[0].upper() + summary[1:] + "."
    return joined, True, summary


def _auto_correct_with_gemini(
    client: Optional[genai.Client],
    raw_code: str,
    language: str,
) -> tuple[str, bool, str]:
    """Run full syntax + logic/memory debugger so /api/learn-code always simulates clean corrected code."""
    debug_res = _debug_code_internal(client, raw_code, language)
    return debug_res.corrected_code, debug_res.has_bugs, debug_res.summary


def _normalize_bug_type(raw_type: str, reason: str = "") -> str:
    t = f"{raw_type} {reason}".lower()
    if any(
        kw in t
        for kw in (
            "logic",
            "memory",
            "null",
            "none",
            "pointer",
            "orphan",
            "link order",
            "uninit",
            "infinite",
            "loop",
            "bound",
            "off-by-one",
            "index",
        )
    ):
        return "logic_memory"
    return "syntax"


def _infer_safe_null_return(lines: List[str], deref_idx: int, lang: str) -> str:
    if lang == "Python":
        return "return None"
    # Walk backwards to nearest enclosing function signature to infer return type
    for scan in range(deref_idx, -1, -1):
        s = lines[scan].strip()
        if "(" in s and ")" in s and not re.match(r"^(?:if|else|for|while|switch)\b", s.lower()):
            prefix = s.split("(", 1)[0].strip().lower()
            if "*" in prefix:
                return "return NULL;"
            if prefix.startswith("void ") or prefix == "void":
                return "return;"
            if prefix.startswith(("int ", "long ", "float ", "double ", "bool ")):
                return "return 0;"
            return "return NULL;"
    return "return;"


def _offline_debug_code(raw_code: str, language: str = "Auto-Detect") -> DebugCodeResponse:
    """Deterministic syntax + logic/memory debugger when offline or Gemini unavailable."""
    text = raw_code.replace("\r\n", "\n").strip("\n")
    if not text.strip():
        return DebugCodeResponse(
            has_bugs=False,
            corrected_code=text,
            summary="No syntax or memory bugs found—ready for 3D!",
            fixes=[],
        )

    lang = _detect_code_language(text, language)
    lines = text.split("\n")

    # Represent each working line as {"orig": str, "cur": str, "fix": Optional[tuple[bug_type, orig, reason]]}
    records: List[Dict[str, Any]] = [
        {"orig": l.rstrip(), "cur": l.rstrip(), "fix": None}
        for l in lines
    ]

    typo_map = [
        (r"\b(?:voiid|viod)\b", "void"),
        (r"\b(?:reutrn|retrun|rturn)\b", "return"),
        (r"\b(?:sturct|stuct)\b", "struct"),
        (r"\b(?:whlie|wihle)\b", "while"),
        (r"\bmaloc\b", "malloc"),
        (r"\b(?:pirntf|prinf)\b", "printf"),
        (r"\b(?:nulll|NULl)\b", "NULL"),
        (r"\btreu\b", "true"),
        (r"\bflase\b", "false"),
    ]

    # Pass 1: Per-line syntax fixes, uninitialized accumulator variables, and off-by-one loop bounds
    full_lower = text.lower()
    has_array_access = bool(re.search(r"\w+\s*\[\s*[A-Za-z_]\w*\s*\]", text))

    for idx, rec in enumerate(records):
        cur = rec["cur"]
        orig = rec["orig"]
        s = cur.strip()
        if not s or s.startswith(("#", "//", "/*", "*")):
            continue

        line_reasons: List[str] = []
        line_bug_type = "syntax"

        for pat, repl in typo_map:
            updated = re.sub(pat, repl, cur)
            if updated != cur:
                cur = updated
                line_reasons.append("Fixed misspelled keyword so the compiler recognizes it cleanly.")

        s = cur.strip()

        # Off-by-one array bounds check: loop starting at 0 using <= with array[i]
        m_off = re.search(r"\b([A-Za-z_]\w*)\s*<=\s*([A-Za-z_]\w*|\d+)", s)
        if m_off and has_array_access and re.match(r"^(?:for|while)\b", s.lower()):
            loop_var = m_off.group(1)
            limit_expr = m_off.group(2)
            # Trigger on i <= n / i <= size / i <= len(arr) when array[i] is used inside code
            if re.search(rf"\[\s*{re.escape(loop_var)}\s*\]", text):
                cur = re.sub(
                    rf"\b{re.escape(loop_var)}\s*<=\s*{re.escape(limit_expr)}",
                    f"{loop_var} < {limit_expr}",
                    cur,
                    count=1,
                )
                line_bug_type = "logic_memory"
                line_reasons.append(
                    f"Changed '<=' to '<' on array index variable '{loop_var}' so the loop stays inside valid array bounds."
                )

        # Uninitialized accumulator variable (`int sum;` later read cleanly)
        m_uninit_int = re.match(r"^(\s*(?:int|long|float|double)\s+)(sum|total|count|ans|res|result)\s*;?\s*$", cur)
        if m_uninit_int:
            vname = m_uninit_int.group(2)
            if re.search(rf"\b{vname}\s*(?:\+=|=[^=]*\b{vname}\b)", full_lower):
                cur = f"{m_uninit_int.group(1)}{vname} = 0;"
                line_bug_type = "logic_memory"
                line_reasons.append(
                    f"Initialized variable '{vname} = 0' so arithmetic does not start with garbage memory."
                )

        # Uninitialized pointer (`struct Node* curr;` dereferenced later without assignment)
        m_uninit_ptr = re.match(r"^(\s*(?:struct\s+)?\w+\s*\*+\s*)([A-Za-z_]\w*)\s*;?\s*$", cur)
        if m_uninit_ptr and lang in {"C", "C++"}:
            pname = m_uninit_ptr.group(2)
            rest_after = "\n".join(r["orig"] for r in records[idx + 1 :])
            assigned_later = bool(re.search(rf"\b{re.escape(pname)}\s*=", rest_after))
            deref_later = bool(re.search(rf"\b{re.escape(pname)}\s*->", rest_after))
            if deref_later and not assigned_later:
                cur = f"{m_uninit_ptr.group(1)}{pname} = NULL;"
                line_bug_type = "logic_memory"
                line_reasons.append(
                    f"Initialized pointer '{pname} = NULL' before use so it does not hold an uninitialized garbage address."
                )

        s = cur.strip()
        if lang == "Python":
            if (
                re.match(r"^(?:def|class|if|elif|else|for|while)\b", s)
                and not s.endswith((":", "\\", ","))
            ):
                cur = cur + ":"
                line_reasons.append("Added missing ':' colon at the end of this header line.")
        elif lang in {"C", "C++", "Java"}:
            is_header_or_ctrl = bool(
                re.match(r"^(?:if|else|for|while|switch|typedef|struct|class|void|int|float|double|char|bool|Node)\b", s)
                and (s.endswith(")") or s.endswith("{") or s.endswith(",") or "{" in s)
                and "=" not in s.split("(", 1)[0]
            )
            is_statement_candidate = (
                re.match(r"^return\b", s)
                or "=" in s
                or "->" in s
                or re.search(r"\b(?:printf|scanf|malloc|free)\s*\(", s)
            )
            if (
                is_statement_candidate
                and not is_header_or_ctrl
                and not s.endswith((";", "{", "}", ":", ",", "\\", "("))
            ):
                cur = cur + ";"
                line_reasons.append("Added missing semicolon ';' at the end of this statement.")

        if cur != orig and line_reasons:
            rec["cur"] = cur
            rec["fix"] = (line_bug_type, orig, " ".join(line_reasons))

    # Pass 2A: Linked-list head assignment BEFORE linking newNode->next
    non_empty_indices = [i for i, r in enumerate(records) if r["cur"].strip()]
    for pos in range(len(non_empty_indices) - 1):
        i1 = non_empty_indices[pos]
        i2 = non_empty_indices[pos + 1]
        s1 = records[i1]["cur"].strip()
        s2 = records[i2]["cur"].strip()
        if re.match(r"^(?:\*\s*)?head\s*=\s*(?:new_?node|tmp|curr)\b", s1, re.IGNORECASE) and re.search(
            r"(?:new_?node)\s*(?:->|\.)\s*next\s*=\s*(?:\*\s*)?head\b", s2, re.IGNORECASE
        ):
            indent1 = records[i1]["cur"][: len(records[i1]["cur"]) - len(records[i1]["cur"].lstrip())]
            indent2 = records[i2]["cur"][: len(records[i2]["cur"]) - len(records[i2]["cur"].lstrip())]
            new_first = indent1 + s2
            new_second = indent2 + s1
            records[i1] = {
                "orig": records[i1]["orig"],
                "cur": new_first,
                "fix": (
                    "logic_memory",
                    records[i1]["orig"],
                    "Linked newNode->next = head FIRST so the pointer to existing Heap nodes stays saved before moving head.",
                ),
            }
            records[i2] = {
                "orig": records[i2]["orig"],
                "cur": new_second,
                "fix": (
                    "logic_memory",
                    records[i2]["orig"],
                    "Moved head = newNode AFTER linking next so older nodes are never lost or orphaned in memory.",
                ),
            }
            break

    # Pass 2B: Missing NULL / None check before dereferencing pointer parameter fields (`root->data`, `curr->next`, etc.)
    candidate_ptrs = ["root", "curr", "node", "temp", "head"]
    cur_joined = "\n".join(r["cur"] for r in records)
    for ptr in candidate_ptrs:
        has_param = bool(
            re.search(rf"(?:\*\s*|\b(?:Node|TreeNode|ListNode|struct\s+\w+)\s+|def\s+\w+\([^)]*)\b{ptr}\b", cur_joined)
        )
        if not has_param:
            continue
        # Only flag if code creates/reads fields via ptr->field or ptr.left/right/data/next (NOT mere newNode->next = *head)
        deref_pat = re.compile(rf"\b{ptr}\s*(?:->|\.(?:data|val|value|key|left|right|next))\b")
        deref_idx = next((idx for idx, r in enumerate(records) if deref_pat.search(r["cur"])), None)
        if deref_idx is None:
            continue

        # Check if an earlier line already allocated ptr or checked NULL/None
        preceding_text = "\n".join(r["cur"] for r in records[:deref_idx])
        already_guarded = bool(
            re.search(
                rf"(?:if\s*\(?\s*(?:!\s*{ptr}\b|{ptr}\s*(?:==|!=)\s*(?:NULL|nullptr|0)|{ptr}\s+is\s+(?:not\s+)?None)|\b{ptr}\s*=\s*(?:\(|malloc|create|new|Node))",
                preceding_text,
                re.IGNORECASE,
            )
        )
        if not already_guarded:
            target_line = records[deref_idx]["cur"]
            indent = target_line[: len(target_line) - len(target_line.lstrip())]
            ret_stmt = _infer_safe_null_return([r["cur"] for r in records], deref_idx, lang)
            guard_code = (
                f"{indent}if {ptr} is None: {ret_stmt}"
                if lang == "Python"
                else f"{indent}if ({ptr} == NULL) {ret_stmt}"
            )
            records.insert(
                deref_idx,
                {
                    "orig": "",
                    "cur": guard_code,
                    "fix": (
                        "logic_memory",
                        "(missing null guard)",
                        f"Added a null check for pointer '{ptr}' before accessing its node fields to prevent a null-pointer crash.",
                    ),
                },
            )
            break

    # Pass 2C: Infinite while loop (`while (i < n)` without increment in body)
    idx_scan = 0
    while idx_scan < len(records):
        s = records[idx_scan]["cur"].strip()
        m_wh = re.match(r"^while\s*\(?\s*([A-Za-z_]\w*)\s*(?:<|<=|>|>=|!=)\s*[^):]+\)?", s)
        if m_wh:
            wvar = m_wh.group(1)
            indent_w = records[idx_scan]["cur"][: len(records[idx_scan]["cur"]) - len(records[idx_scan]["cur"].lstrip())]
            body_end = None
            body_lines_text: List[str] = []
            if "{" in s or (idx_scan + 1 < len(records) and records[idx_scan + 1]["cur"].strip() == "{"):
                depth = s.count("{") - s.count("}")
                j = idx_scan + 1
                while j < len(records):
                    cur_j = records[j]["cur"]
                    depth += cur_j.count("{") - cur_j.count("}")
                    body_lines_text.append(cur_j)
                    if depth <= 0 and "}" in cur_j:
                        body_end = j
                        break
                    j += 1
            else:
                j = idx_scan + 1
                while j < len(records):
                    cj = records[j]["cur"]
                    if cj.strip() and (len(cj) - len(cj.lstrip())) <= len(indent_w):
                        break
                    body_lines_text.append(cj)
                    body_end = j + 1
                    j += 1

            body_blob = "\n".join(body_lines_text)
            updates_var = bool(
                re.search(
                    rf"(?:\b{re.escape(wvar)}\s*(?:\+\+|--|\+=|-=|\*=|=(?!=))|(?:\+\+|--)\s*{re.escape(wvar)}\b|\b(?:break|return)\b)",
                    body_blob,
                )
            )
            if body_end is not None and not updates_var:
                step_line = (
                    f"{indent_w}    {wvar} += 1"
                    if lang == "Python"
                    else f"{indent_w}    {wvar} = {wvar} + 1;"
                )
                records.insert(
                    body_end,
                    {
                        "orig": "",
                        "cur": step_line,
                        "fix": (
                            "logic_memory",
                            "(missing loop update)",
                            f"Updated loop variable '{wvar}' inside the while loop so the condition stops cleanly instead of running forever.",
                        ),
                    },
                )
                break
        idx_scan += 1

    # Pass 3: Missing C/C++ #include headers & missing closing braces
    cur_joined_after = "\n".join(r["cur"] for r in records)
    headers_needed: List[tuple[str, str]] = []
    if lang in {"C", "C++"}:
        if re.search(r"\b(?:printf|scanf)\s*\(", cur_joined_after) and "<stdio.h>" not in cur_joined_after and "<iostream>" not in cur_joined_after:
            headers_needed.append(
                ("#include <stdio.h>", "Added missing '#include <stdio.h>' header required for printf/scanf.")
            )
        if re.search(r"\b(?:malloc|free)\s*\(", cur_joined_after) and "<stdlib.h>" not in cur_joined_after and "<cstdlib>" not in cur_joined_after:
            headers_needed.append(
                ("#include <stdlib.h>", "Added missing '#include <stdlib.h>' header required for malloc/free memory functions.")
            )

    for hdr_line, hdr_reason in reversed(headers_needed):
        records.insert(
            0,
            {
                "orig": "",
                "cur": hdr_line,
                "fix": ("syntax", "(missing header)", hdr_reason),
            },
        )

    if lang in {"C", "C++", "Java", "JavaScript"}:
        joined_final_check = "\n".join(r["cur"] for r in records)
        missing_braces = joined_final_check.count("{") - joined_final_check.count("}")
        for _ in range(max(0, missing_braces)):
            records.append(
                {
                    "orig": "",
                    "cur": "}",
                    "fix": (
                        "syntax",
                        "(missing closing brace)",
                        "Added missing closing brace '}' to balance the function or block scope.",
                    ),
                }
            )

    corrected_code = "\n".join(r["cur"] for r in records)
    fixes: List[DebugFixItem] = []
    for ln_1based, rec in enumerate(records, start=1):
        if rec["fix"]:
            btype, orig_line, reason = rec["fix"]
            fixes.append(
                DebugFixItem(
                    line_number=ln_1based,
                    bug_type=btype,
                    original_line=orig_line,
                    corrected_line=rec["cur"],
                    reason=reason,
                )
            )

    if not fixes and corrected_code.strip() == text.strip():
        return DebugCodeResponse(
            has_bugs=False,
            corrected_code=text,
            summary="No syntax or memory bugs found—ready for 3D!",
            fixes=[],
        )

    syntax_cnt = sum(1 for f in fixes if f.bug_type == "syntax")
    logic_cnt = sum(1 for f in fixes if f.bug_type == "logic_memory")
    parts_desc: List[str] = []
    if syntax_cnt:
        parts_desc.append(f"{syntax_cnt} syntax fix" + ("es" if syntax_cnt > 1 else ""))
    if logic_cnt:
        parts_desc.append(f"{logic_cnt} memory/logic fix" + ("es" if logic_cnt > 1 else ""))
    summary = (
        f"Auto-fixed {' and '.join(parts_desc)}: {fixes[0].reason}"
        if fixes
        else "Fixed code structure cleanly for 3D simulation."
    )
    return DebugCodeResponse(
        has_bugs=True,
        corrected_code=corrected_code,
        summary=summary,
        fixes=fixes,
    )


def _normalize_debug_code(
    raw: Dict[str, Any],
    orig_code: str,
    language: str,
) -> DebugCodeResponse:
    clean_orig = orig_code.replace("\r\n", "\n").strip("\n")
    corrected = str(raw.get("corrected_code") or "").replace("\r\n", "\n").strip("\n")
    has_bugs = bool(raw.get("has_bugs", False))

    if not corrected.strip():
        return _offline_debug_code(clean_orig, language)

    if corrected.strip() == clean_orig.strip():
        # Double-check deterministically in case Gemini missed an offline bug (e.g., head order / off-by-one)
        offline_check = _offline_debug_code(clean_orig, language)
        if offline_check.has_bugs:
            return offline_check
        return DebugCodeResponse(
            has_bugs=False,
            corrected_code=clean_orig,
            summary="No syntax or memory bugs found—ready for 3D!",
            fixes=[],
        )

    orig_lines = clean_orig.split("\n")
    corr_lines = corrected.split("\n")
    used_line_nums = set()
    fixes: List[DebugFixItem] = []

    for item in raw.get("fixes") or []:
        if not isinstance(item, dict):
            continue
        c_line = str(item.get("corrected_line") or "").rstrip()
        o_line = str(item.get("original_line") or "").rstrip()
        reason = str(item.get("reason") or "").strip() or "Fixed syntax or memory/logic bug on this line."
        btype = _normalize_bug_type(str(item.get("bug_type") or "syntax"), reason)
        try:
            hint_ln = int(item.get("line_number") or 0)
        except (TypeError, ValueError):
            hint_ln = 0

        # Snap line_number accurately to the exact line inside `corrected_code`
        matched_ln = None
        if 1 <= hint_ln <= len(corr_lines) and (
            not c_line.strip() or corr_lines[hint_ln - 1].strip() == c_line.strip()
        ):
            matched_ln = hint_ln
        elif c_line.strip():
            candidates = [
                idx + 1
                for idx, ln_txt in enumerate(corr_lines)
                if ln_txt.strip() == c_line.strip() and (idx + 1) not in used_line_nums
            ]
            if candidates:
                matched_ln = min(candidates, key=lambda ln: abs(ln - (hint_ln or ln)))

        if matched_ln and matched_ln not in used_line_nums:
            used_line_nums.add(matched_ln)
            fixes.append(
                DebugFixItem(
                    line_number=matched_ln,
                    bug_type=btype,
                    original_line=o_line,
                    corrected_line=corr_lines[matched_ln - 1],
                    reason=reason,
                )
            )

    # Fallback diff alignment if Gemini modified `corrected_code` without matching `fixes` line items
    if not fixes:
        matcher = difflib.SequenceMatcher(None, [l.strip() for l in orig_lines], [l.strip() for l in corr_lines])
        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag in {"replace", "insert"}:
                for offset, j in enumerate(range(j1, j2)):
                    orig_txt = orig_lines[i1 + offset] if (tag == "replace" and i1 + offset < i2) else "(added line)"
                    corr_txt = corr_lines[j]
                    btype = "logic_memory" if any(k in corr_txt.lower() for k in ("null", "none", "next", "head", "= 0", "+ 1")) else "syntax"
                    fixes.append(
                        DebugFixItem(
                            line_number=j + 1,
                            bug_type=btype,
                            original_line=orig_txt,
                            corrected_line=corr_txt,
                            reason="Auto-fixed syntax or pointer/memory logic on this line.",
                        )
                    )

    summary = str(raw.get("summary") or "").strip()
    if not summary or "no syntax" in summary.lower():
        summary = fixes[0].reason if fixes else "Auto-fixed syntax and memory bugs for safe 3D simulation."

    return DebugCodeResponse(
        has_bugs=bool(fixes) or has_bugs,
        corrected_code=corrected,
        summary=summary,
        fixes=sorted(fixes, key=lambda f: f.line_number),
    )


def _debug_code_internal(
    client: Optional[genai.Client],
    raw_code: str,
    language: str = "Auto-Detect",
) -> DebugCodeResponse:
    clean_original = raw_code.replace("\r\n", "\n").strip("\n")
    if not clean_original.strip():
        return DebugCodeResponse(
            has_bugs=False,
            corrected_code=clean_original,
            summary="No syntax or memory bugs found—ready for 3D!",
            fixes=[],
        )

    lang = (language or "Auto-Detect").strip() or "Auto-Detect"
    cache_key = f"{lang.lower()}:{hashlib.sha256(clean_original.strip().encode('utf-8')).hexdigest()}"
    if cache_key in DEBUG_CACHE:
        return DEBUG_CACHE[cache_key]

    if not client:
        res = _offline_debug_code(clean_original, lang)
        DEBUG_CACHE[cache_key] = res
        return res

    numbered = _format_numbered_code(clean_original.split("\n"))
    system_instruction = (
        f"{BEGINNER_KEYWORD_RULE}\n"
        f"Programming Language Context: {lang}.\n"
        "Inspect the submitted code for BOTH categories of errors and bugs:\n"
        "1. SYNTAX ERRORS: missing semicolons, missing #include headers or imports, unclosed braces/parentheses, misspelled keywords, type mismatches.\n"
        "2. LOGIC & MEMORY BUGS: uninitialized variable or pointer values, missing NULL/None checks before accessing node fields, "
        "wrong pointer-linking order (e.g., moving head before linking newNode->next = head), infinite loop conditions, and off-by-one array index out-of-bounds bugs.\n"
        "Rules:\n"
        "- If the code has NO syntax errors and NO logic/memory bugs (standalone helper functions without main() are valid unless they miss headers or dereference NULL unchecked), "
        "return `has_bugs: false`, `corrected_code` unchanged, `summary: 'No syntax or memory bugs found—ready for 3D!'`, and `fixes: []`.\n"
        "- If bugs exist, return the complete fixed runnable `corrected_code`, a 1-sentence plain-English `summary`, and `fixes` listing EVERY changed/inserted line "
        "with its EXACT 1-based `line_number` in `corrected_code`, `bug_type` ('syntax' or 'logic_memory'), `original_line`, `corrected_line`, and beginner-friendly `reason`."
    )
    user_prompt = (
        f"Programming Language: {lang}\n"
        f"Original Code:\n{numbered}"
    )

    for model_name in MODELS_CHAIN:
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=DebugCodeResponse,
                    temperature=0.0,
                ),
            )
            parsed = _extract_json_from_text(resp.text or "")
            res = _normalize_debug_code(parsed, clean_original, lang)
            DEBUG_CACHE[cache_key] = res
            return res
        except Exception as exc:
            logger.warning("debug-code model '%s' failed (%s); trying next.", model_name, exc)

    res = _offline_debug_code(clean_original, lang)
    DEBUG_CACHE[cache_key] = res
    return res


def _clamp_heap_coord(x_val: float, y_val: float) -> tuple[float, float]:
    return (
        round(max(0.5, min(5.5, float(x_val))), 2),
        round(max(-2.5, min(3.2, float(y_val))), 2),
    )


def _find_free_heap_slot(existing_coords: List[tuple[float, float]], pref_x: float, pref_y: float) -> tuple[float, float]:
    cx, cy = _clamp_heap_coord(pref_x, pref_y)
    if all(((cx - ex) ** 2 + (cy - ey) ** 2) >= 1.25 ** 2 for ex, ey in existing_coords):
        return cx, cy

    candidates_x = [1.2, 2.8, 4.4, 5.2, 2.0, 3.6]
    candidates_y = [2.6, 1.1, -0.5, -2.0, 1.8, -1.3]
    for gy in candidates_y:
        for gx in candidates_x:
            if all(((gx - ex) ** 2 + (gy - ey) ** 2) >= 1.25 ** 2 for ex, ey in existing_coords):
                return gx, gy
    return cx, cy


def _reposition_stack_frames(frames: List[StackFrame]) -> List[StackFrame]:
    """Ensure Stack frames stay cleanly anchored at x = -4.2 with non-overlapping Y slots."""
    if not frames:
        return []
    total_vars = sum(len(f.variables) for f in frames)
    extra_frame_gaps = max(0, len(frames) - 1) * 0.55
    usable_span = max(2.0, 5.2 - extra_frame_gaps)
    var_step = min(1.08, usable_span / max(1, total_vars))
    cur_y = 2.45

    out_frames: List[StackFrame] = []
    for f_idx, fr in enumerate(frames):
        if f_idx > 0:
            cur_y -= 0.55
        positioned_vars: List[StackVariable] = []
        for v in fr.variables:
            positioned_vars.append(
                StackVariable(
                    id=v.id,
                    name=v.name[:20],
                    value_display=v.value_display[:22],
                    x=-4.2,
                    y=round(max(-2.75, min(2.95, cur_y)), 2),
                    z=0.0,
                )
            )
            cur_y -= var_step
        out_frames.append(
            StackFrame(
                id=fr.id,
                function_name=fr.function_name[:30],
                variables=positioned_vars,
            )
        )
    return out_frames


def _normalize_heap_shape(shape: str, value: str) -> str:
    s = (shape or "").strip().lower()
    if s in ALLOWED_HEAP_SHAPES:
        return s
    val_low = (value or "").strip().lower()
    if val_low in {"null", "none", "nullptr"} or "null" in s:
        return "null_badge"
    if "array" in s or "cell" in s or "index" in s or (value.startswith("[") and value.endswith("]")):
        return "array_cell"
    return "node_sphere"


def _normalize_struct_label(label: str) -> str:
    l = (label or "").strip().lower()
    if l in ALLOWED_STRUCT_LINK_LABELS:
        return l
    if "left" in l:
        return "left"
    if "right" in l:
        return "right"
    if "index" in l or "idx" in l or "[" in l:
        return "index"
    return "next"


def _extract_func_name(lines: List[str]) -> str:
    for line in lines:
        s = line.strip()
        if s.startswith(("#", "//", "/*")):
            continue
        m_py = re.match(r"^def\s+(\w+\s*\([^)]*\))", s)
        if m_py:
            return m_py.group(1)[:28]
        m_c = re.match(r"^(?:[\w*]+\s+)+(\w+\s*\([^)]*\))", s)
        if m_c and not re.match(r"^(?:if|for|while|switch|return)\b", s.lower()):
            name_only = m_c.group(1).split("(")[0].strip()
            params = [
                p.strip().split()[-1].lstrip("*&")
                for p in m_c.group(1).split("(", 1)[1].rstrip(")").split(",")
                if p.strip()
            ]
            return f"{name_only}({', '.join(params[:2])})"[:28]
    return "main()"


def _simulate_memory_steps_offline(
    lines: List[str],
    step_explanations: Dict[int, str],
    concept_title: str = "",
) -> List[CodeWalkthroughStep]:
    """Deterministic Python Program-to-Memory simulator (Stack frames <-> Heap objects + Wires) for any code."""
    code_full = "\n".join(lines)
    low_code = code_full.lower()
    func_title = _extract_func_name(lines)
    non_empty_lines = [(idx, l) for idx, l in enumerate(lines, start=1) if l.strip()]
    if not non_empty_lines:
        non_empty_lines = [(1, lines[0])]

    steps: List[CodeWalkthroughStep] = []

    # Pattern 1: Singly Linked List head insertion -> authentic node/next/head pointer remapping
    if ("next" in low_code and "head" in low_code) and ("new" in low_code or "malloc" in low_code or "node" in low_code):
        heap_list = [
            HeapObject(id="obj_10", value="10", role="old head node", shape="node_sphere", x=2.6, y=2.1, z=0.0, color="blue"),
            HeapObject(id="obj_20", value="20", role="tail node", shape="node_sphere", x=4.6, y=2.1, z=0.0, color="teal"),
            HeapObject(id="obj_null", value="NULL", role="list end", shape="null_badge", x=4.6, y=0.2, z=0.0, color="purple"),
        ]
        struct_links = [
            StructureLink(from_obj_id="obj_10", to_obj_id="obj_20", label="next"),
            StructureLink(from_obj_id="obj_20", to_obj_id="obj_null", label="next"),
        ]
        vars_list = [
            StackVariable(id="var_head", name="head", value_display="0x104 -> 10"),
            StackVariable(id="var_val", name="value", value_display="5"),
        ]
        ref_wires = [
            ReferenceWire(from_var_id="var_head", to_obj_id="obj_10", label="head"),
        ]

        for s_idx, (ln, exact_line) in enumerate(non_empty_lines, start=1):
            st_low = exact_line.strip().lower()
            active_id = "var_head"

            if ("newnode" in st_low or "new_node" in st_low) and ("malloc" in st_low or "node" in st_low or "create" in st_low) and "next" not in st_low and not re.search(r"\bhead\s*=", st_low):
                if not any(v.id == "var_new" for v in vars_list):
                    vars_list.append(StackVariable(id="var_new", name="newNode", value_display="0x208 -> 5"))
                if not any(o.id == "obj_5" for o in heap_list):
                    heap_list.append(HeapObject(id="obj_5", value="5", role="new node", shape="node_sphere", x=1.2, y=-0.4, z=0.0, color="orange"))
                ref_wires = [w for w in ref_wires if w.from_var_id != "var_new"] + [
                    ReferenceWire(from_var_id="var_new", to_obj_id="obj_5", label="newNode")
                ]
                active_id = "obj_5"
            elif "->next" in st_low or ".next" in st_low:
                if not any(o.id == "obj_5" for o in heap_list):
                    heap_list.append(HeapObject(id="obj_5", value="5", role="new node", shape="node_sphere", x=1.2, y=-0.4, z=0.0, color="orange"))
                struct_links = [l for l in struct_links if not (l.from_obj_id == "obj_5" and l.label == "next")] + [
                    StructureLink(from_obj_id="obj_5", to_obj_id="obj_10", label="next")
                ]
                active_id = "obj_5"
            elif re.search(r"\*?\s*head\s*=", st_low) and ("new" in st_low):
                vars_list = [
                    StackVariable(id="var_head", name="head", value_display="0x208 -> 5")
                    if v.id == "var_head"
                    else v
                    for v in vars_list
                ]
                ref_wires = [w for w in ref_wires if w.from_var_id != "var_head"] + [
                    ReferenceWire(from_var_id="var_head", to_obj_id="obj_5", label="head")
                ]
                active_id = "var_head"
            elif ".data" in st_low or "->data" in st_low:
                active_id = "obj_5" if any(o.id == "obj_5" for o in heap_list) else "obj_10"
            elif "return" in st_low or exact_line.strip() == "}":
                active_id = "var_head"

            steps.append(
                CodeWalkthroughStep(
                    step_number=s_idx,
                    line_number=ln,
                    code_line=exact_line,
                    plain_explanation=step_explanations.get(ln) or _explain_single_line(ln, exact_line),
                    stack_frames=_reposition_stack_frames(
                        [StackFrame(id="frame_main", function_name=func_title, variables=list(vars_list))]
                    ),
                    heap_objects=[HeapObject(**o.model_dump()) for o in heap_list],
                    reference_wires=[ReferenceWire(**w.model_dump()) for w in ref_wires],
                    structure_links=[StructureLink(**l.model_dump()) for l in struct_links],
                    active_target_id=active_id,
                )
            )
        return steps

    # Pattern 2: Binary Search Tree -> Stack frames map to Root (50), Right (70), Left (30) heap nodes
    if ("left" in low_code and "right" in low_code) or "bst" in concept_title.lower():
        heap_list = [
            HeapObject(id="obj_50", value="50", role="root node", shape="node_sphere", x=3.1, y=2.5, z=0.0, color="blue"),
            HeapObject(id="obj_70", value="70", role="right child", shape="node_sphere", x=4.8, y=0.5, z=0.0, color="teal"),
        ]
        struct_links = [
            StructureLink(from_obj_id="obj_50", to_obj_id="obj_70", label="right"),
        ]
        frames = [
            StackFrame(
                id="frame_1",
                function_name=func_title,
                variables=[
                    StackVariable(id="var_root", name="root", value_display="0x100 -> 50"),
                    StackVariable(id="var_key", name="key", value_display="30"),
                ],
            )
        ]
        ref_wires = [
            ReferenceWire(from_var_id="var_root", to_obj_id="obj_50", label="root"),
        ]
        for s_idx, (ln, exact_line) in enumerate(non_empty_lines, start=1):
            st_low = exact_line.strip().lower()
            active_id = "var_root"
            if "root == null" in st_low or "root is none" in st_low:
                active_id = "var_root"
            elif "<" in st_low and "root" in st_low:
                active_id = "var_key"
            elif "left" in st_low and "=" in st_low:
                if not any(o.id == "obj_30" for o in heap_list):
                    heap_list.append(HeapObject(id="obj_30", value="30", role="left child", shape="node_sphere", x=1.3, y=0.5, z=0.0, color="green"))
                struct_links = [l for l in struct_links if not (l.from_obj_id == "obj_50" and l.label == "left")] + [
                    StructureLink(from_obj_id="obj_50", to_obj_id="obj_30", label="left")
                ]
                if len(frames) == 1:
                    frames.append(
                        StackFrame(
                            id="frame_2",
                            function_name="insertBST(left, 30)",
                            variables=[StackVariable(id="var_curr", name="curr", value_display="0x140 -> 30")],
                        )
                    )
                ref_wires = [w for w in ref_wires if w.from_var_id != "var_curr"] + [
                    ReferenceWire(from_var_id="var_curr", to_obj_id="obj_30", label="left call")
                ]
                active_id = "obj_30"
            elif "right" in st_low and "=" in st_low:
                active_id = "obj_70"
            elif "return" in st_low:
                active_id = "obj_50"

            steps.append(
                CodeWalkthroughStep(
                    step_number=s_idx,
                    line_number=ln,
                    code_line=exact_line,
                    plain_explanation=step_explanations.get(ln) or _explain_single_line(ln, exact_line),
                    stack_frames=_reposition_stack_frames(frames),
                    heap_objects=[HeapObject(**o.model_dump()) for o in heap_list],
                    reference_wires=[ReferenceWire(**w.model_dump()) for w in ref_wires],
                    structure_links=[StructureLink(**l.model_dump()) for l in struct_links],
                    active_target_id=active_id,
                )
            )
        return steps

    # Pattern 3: Recursion Call Stack (Factorial etc.) -> Multiple Stack frames pointing to call values
    if "fact" in low_code or ("recurs" in concept_title.lower()):
        frames: List[StackFrame] = [
            StackFrame(
                id="frame_call3",
                function_name="factorial(n = 3)",
                variables=[StackVariable(id="var_n3", name="n", value_display="3")],
            )
        ]
        heap_list = [
            HeapObject(id="obj_f3", value="3", role="call frame 1", shape="node_sphere", x=1.6, y=2.4, z=0.0, color="blue"),
        ]
        struct_links: List[StructureLink] = []
        ref_wires = [
            ReferenceWire(from_var_id="var_n3", to_obj_id="obj_f3", label="n = 3"),
        ]
        for s_idx, (ln, exact_line) in enumerate(non_empty_lines, start=1):
            st_low = exact_line.strip().lower()
            active_id = "var_n3"
            if "if" in st_low and ("<=" in st_low or "==" in st_low):
                if len(frames) < 2:
                    frames.append(
                        StackFrame(
                            id="frame_call2",
                            function_name="factorial(n = 2)",
                            variables=[StackVariable(id="var_n2", name="n", value_display="2")],
                        )
                    )
                    heap_list.append(HeapObject(id="obj_f2", value="2", role="call frame 2", shape="node_sphere", x=3.2, y=0.9, z=0.0, color="teal"))
                    struct_links.append(StructureLink(from_obj_id="obj_f3", to_obj_id="obj_f2", label="next"))
                    ref_wires.append(ReferenceWire(from_var_id="var_n2", to_obj_id="obj_f2", label="n = 2"))
                active_id = "var_n2"
            elif "return 1" in st_low or "return 0" in st_low:
                if len(frames) < 3:
                    frames.append(
                        StackFrame(
                            id="frame_call1",
                            function_name="factorial(n = 1)",
                            variables=[StackVariable(id="var_n1", name="n", value_display="1 (base)")],
                        )
                    )
                    heap_list.append(HeapObject(id="obj_f1", value="1", role="base case return", shape="node_sphere", x=1.6, y=-1.1, z=0.0, color="green"))
                    struct_links.append(StructureLink(from_obj_id="obj_f2", to_obj_id="obj_f1", label="next"))
                    ref_wires.append(ReferenceWire(from_var_id="var_n1", to_obj_id="obj_f1", label="base case"))
                active_id = "obj_f1"
            elif "fact" in st_low and ("n - 1" in st_low or "n-1" in st_low or "*" in st_low):
                if not any(o.id == "obj_res" for o in heap_list):
                    heap_list.append(HeapObject(id="obj_res", value="6", role="unwound product", shape="node_sphere", x=4.6, y=2.4, z=0.0, color="orange"))
                struct_links = [l for l in struct_links if l.to_obj_id != "obj_res"] + [
                    StructureLink(from_obj_id="obj_f1", to_obj_id="obj_res", label="next")
                ]
                active_id = "obj_res"
            elif "return" in st_low:
                active_id = "obj_res" if any(o.id == "obj_res" for o in heap_list) else "obj_f3"

            steps.append(
                CodeWalkthroughStep(
                    step_number=s_idx,
                    line_number=ln,
                    code_line=exact_line,
                    plain_explanation=step_explanations.get(ln) or _explain_single_line(ln, exact_line),
                    stack_frames=_reposition_stack_frames(frames),
                    heap_objects=[HeapObject(**o.model_dump()) for o in heap_list],
                    reference_wires=[ReferenceWire(**w.model_dump()) for w in ref_wires],
                    structure_links=[StructureLink(**l.model_dump()) for l in struct_links],
                    active_target_id=active_id,
                )
            )
        return steps

    # Pattern 4: General Stateful Program-to-Memory Mapper for ANY C / C++ / Java / Python / JS code
    var_map: Dict[str, StackVariable] = {}
    var_order: List[str] = []
    heap_map: Dict[str, HeapObject] = {}
    heap_order: List[str] = []
    ref_map: Dict[str, ReferenceWire] = {}
    struct_links_list: List[StructureLink] = []
    current_frame_name = func_title
    obj_counter = 0

    def ensure_var(vname: str, val_disp: str) -> str:
        clean_name = re.sub(r"[^A-Za-z0-9_]", "", vname)[:16] or "var"
        vid = f"var_{clean_name}"
        var_map[vid] = StackVariable(id=vid, name=clean_name, value_display=val_disp[:18])
        if vid not in var_order:
            var_order.append(vid)
        return vid

    def alloc_heap(val: str, role: str, shape: str = "node_sphere", color: str = "blue", reuse_id: Optional[str] = None) -> str:
        nonlocal obj_counter
        if reuse_id and reuse_id in heap_map:
            old = heap_map[reuse_id]
            heap_map[reuse_id] = HeapObject(
                id=reuse_id,
                value=val[:14],
                role=role[:22],
                shape=shape,
                x=old.x,
                y=old.y,
                z=0.0,
                color=color,
            )
            return reuse_id
        obj_counter += 1
        oid = reuse_id or f"obj_{obj_counter}"
        existing_xy = [(heap_map[k].x, heap_map[k].y) for k in heap_order]
        gx, gy = _find_free_heap_slot(existing_xy, 1.4 + ((obj_counter - 1) % 3) * 1.65, 2.5 - ((obj_counter - 1) // 3) * 1.7)
        heap_map[oid] = HeapObject(
            id=oid,
            value=val[:14],
            role=role[:22],
            shape=shape,
            x=gx,
            y=gy,
            z=0.0,
            color=color,
        )
        if oid not in heap_order:
            heap_order.append(oid)
        return oid

    # Pre-seed an initial runtime state if Line 1 is a function signature with parameters
    for s_idx, (ln, exact_line) in enumerate(non_empty_lines, start=1):
        stripped = exact_line.strip()
        st_low = stripped.lower()
        active_id: Optional[str] = None

        # Detect function header with parameter list
        if "(" in stripped and ")" in stripped and not re.match(r"^(?:if|elif|else|for|while|switch|return|printf|print)\b", st_low) and "=" not in stripped.split("(", 1)[0]:
            fn_info = _extract_func_name([stripped])
            if fn_info:
                current_frame_name = fn_info
            params_raw = stripped.split("(", 1)[1].rsplit(")", 1)[0]
            for p_idx, p in enumerate(params_raw.split(",")):
                ptok = p.strip()
                if not ptok or ptok == "void":
                    continue
                pname = ptok.split("=")[0].strip().split()[-1].lstrip("*&").replace("[]", "")
                if pname:
                    is_arr = "[]" in ptok or "queue" in pname.lower() or "stack" in pname.lower() or "arr" in pname.lower()
                    is_ptr = "*" in ptok or "head" in pname.lower() or "root" in pname.lower() or "node" in pname.lower()
                    if is_arr:
                        oid = alloc_heap("[0, ...]", f"{pname} array", "array_cell", "teal", f"obj_{pname}")
                        vid = ensure_var(pname, f"-> {pname}[]")
                    elif is_ptr:
                        oid = alloc_heap("10", f"{pname} target", "node_sphere", "blue", f"obj_{pname}")
                        vid = ensure_var(pname, "0x104 -> 10")
                    else:
                        oid = alloc_heap("val", f"{pname} value", "node_sphere", "orange", f"obj_{pname}")
                        vid = ensure_var(pname, "input")
                    ref_map[vid] = ReferenceWire(from_var_id=vid, to_obj_id=oid, label=pname)
                    if p_idx == 0:
                        active_id = vid
        elif re.match(r"^(?:for|while)\b", st_low):
            m_iter = re.search(r"\b(?:for\s*\(\s*(?:int\s+)?|for\s+)([A-Za-z_]\w*)", stripped)
            iter_name = m_iter.group(1) if m_iter else "i"
            vid = ensure_var(iter_name, "0..n loop")
            oid = alloc_heap("loop i", "loop counter", "node_sphere", "purple", f"obj_{iter_name}")
            ref_map[vid] = ReferenceWire(from_var_id=vid, to_obj_id=oid, label=iter_name)
            active_id = vid
        elif re.match(r"^return\b", st_low):
            ret_expr = stripped[6:].strip().rstrip(";") or "done"
            oid = alloc_heap(ret_expr[:14], "return value", "node_sphere", "green", "obj_return")
            vid = ensure_var("result", ret_expr[:16])
            ref_map[vid] = ReferenceWire(from_var_id=vid, to_obj_id=oid, label="return")
            active_id = oid
        elif "=" in stripped and not any(op in stripped for op in ("==", "!=", "<=", ">=")):
            lhs, rhs = stripped.split("=", 1)
            lhs_clean = lhs.strip().split()[-1].lstrip("*").strip()
            rhs_clean = rhs.strip().rstrip(";")
            if "[" in lhs_clean:
                arr_name = lhs_clean.split("[", 1)[0]
                oid = alloc_heap(f"[{rhs_clean[:8]}]", "array cell", "array_cell", "green")
                vid = ensure_var(arr_name, f"updated [{rhs_clean[:8]}]")
                prev_oid = ref_map[vid].to_obj_id if vid in ref_map else None
                ref_map[vid] = ReferenceWire(from_var_id=vid, to_obj_id=oid, label=arr_name)
                if prev_oid and prev_oid != oid:
                    struct_links_list.append(StructureLink(from_obj_id=prev_oid, to_obj_id=oid, label="index"))
                active_id = oid
            else:
                is_null = rhs_clean.lower() in {"null", "none", "nullptr"}
                shape = "null_badge" if is_null else ("array_cell" if rhs_clean.startswith("[") else "node_sphere")
                color = "purple" if is_null else "teal"
                val_txt = "NULL" if is_null else rhs_clean[:12]
                oid = alloc_heap(val_txt, f"{lhs_clean} data", shape, color, f"obj_{lhs_clean}_{s_idx}" if is_null else None)
                vid = ensure_var(lhs_clean, val_txt)
                prev_oid = ref_map[vid].to_obj_id if vid in ref_map else None
                ref_map[vid] = ReferenceWire(from_var_id=vid, to_obj_id=oid, label=lhs_clean)
                if prev_oid and prev_oid != oid and "->" in stripped:
                    struct_links_list.append(StructureLink(from_obj_id=prev_oid, to_obj_id=oid, label="next"))
                active_id = oid
        else:
            if not var_order:
                vid = ensure_var("state", "running")
                oid = alloc_heap("ready", "program memory", "node_sphere", "blue", "obj_init")
                ref_map[vid] = ReferenceWire(from_var_id=vid, to_obj_id=oid, label="active")
            active_id = heap_order[-1] if heap_order else (var_order[-1] if var_order else None)

        frame_vars = [var_map[vk] for vk in var_order]
        steps.append(
            CodeWalkthroughStep(
                step_number=s_idx,
                line_number=ln,
                code_line=exact_line,
                plain_explanation=step_explanations.get(ln) or _explain_single_line(ln, exact_line),
                stack_frames=_reposition_stack_frames(
                    [StackFrame(id="frame_main", function_name=current_frame_name, variables=frame_vars)]
                ),
                heap_objects=[HeapObject(**heap_map[k].model_dump()) for k in heap_order],
                reference_wires=[ReferenceWire(**ref_map[vk].model_dump()) for vk in ref_map if vk in var_map],
                structure_links=[StructureLink(**l.model_dump()) for l in struct_links_list],
                active_target_id=active_id,
            )
        )

    return steps


def _explain_single_line(line_num: int, line_text: str) -> str:
    stripped = line_text.strip()
    lower = stripped.lower()

    if not stripped:
        return (
            f"Line {line_num} is an empty spacer line that separates logical sections of the function "
            "so the code is easier for developers to read."
        )
    if stripped == "{":
        return (
            f"Line {line_num} opens a code block with '{{', grouping the variables and statements that "
            "run together inside this function, condition, or loop."
        )
    if stripped in {"}", "};"}:
        return (
            f"Line {line_num} closes the current code block with '}}', ending this local scope and "
            "returning control cleanly to the caller or next statement."
        )
    if stripped.startswith(("#", "//", "/*")):
        return (
            f"Line {line_num} is a comment or header note ('{stripped[:40]}'), giving instructions or "
            "definitions before the runtime statements execute."
        )
    if "->next" in lower or ".next" in lower:
        return (
            f"Line {line_num} updates the next pointer on the node so it links directly to the target node "
            "in memory without losing the rest of the chain."
        )
    if re.search(r"\bhead\s*=", lower):
        return (
            f"Line {line_num} updates the head pointer so it now points to the updated starting node "
            "of the linked list."
        )
    if re.match(r"^(if|elif|else)\b", lower):
        return (
            f"Line {line_num} checks a branch condition ('{stripped}') so the function decides which "
            "execution path to follow next."
        )
    if re.match(r"^(for|while)\b", lower):
        return (
            f"Line {line_num} runs a loop ('{stripped}') that repeats its body while updating the index "
            "or pointer variable each pass."
        )
    if re.match(r"^return\b", lower):
        return (
            f"Line {line_num} executes a return statement ('{stripped}'), sending the computed result "
            "back to the caller and unwinding this function frame."
        )
    if any(kw in lower for kw in ("def ", "void ", "int ", "struct ", "class ", "public ")):
        return (
            f"Line {line_num} declares or defines a function, node structure, or variable ('{stripped}'), "
            "reserving its name and type in memory."
        )
    if "=" in stripped:
        return (
            f"Line {line_num} assigns a value into a variable or pointer ('{stripped}'), updating its "
            "stored state in memory for the next lines."
        )
    return (
        f"Line {line_num} runs '{stripped}', updating the current variables or calling a helper function "
        "in sequence."
    )


# ---------------------------------------------------------------------------
# Offline Fallbacks (Zero-Jargon Beginner English + Real Coding Keywords)
# ---------------------------------------------------------------------------


_TOPIC_STARTER_PROGRAMS: Dict[str, Dict[str, tuple[str, str]]] = {
    "linked_list": {
        "C": (
            "Insert a New Node at the Head of a Singly Linked List",
            (
                "void insertAtHead(struct Node** head, int value) {\n"
                "    struct Node* newNode = createNode(value);\n"
                "    newNode->next = *head;\n"
                "    *head = newNode;\n"
                "    return;\n"
                "}"
            ),
        ),
        "Python": (
            "Insert a New Node at the Head of a Singly Linked List",
            (
                "def insert_at_head(head, value):\n"
                "    new_node = Node(value)\n"
                "    new_node.next = head\n"
                "    head = new_node\n"
                "    return head"
            ),
        ),
        "Java": (
            "Insert a New Node at the Head of a Singly Linked List",
            (
                "Node insertAtHead(Node head, int value) {\n"
                "    Node newNode = new Node(value);\n"
                "    newNode.next = head;\n"
                "    head = newNode;\n"
                "    return head;\n"
                "}"
            ),
        ),
        "JavaScript": (
            "Insert a New Node at the Head of a Singly Linked List",
            (
                "function insertAtHead(head, value) {\n"
                "    const newNode = new Node(value);\n"
                "    newNode.next = head;\n"
                "    head = newNode;\n"
                "    return head;\n"
                "}"
            ),
        ),
    },
    "recursion": {
        "Python": (
            "Factorial Using a Recursion Stack",
            (
                "def factorial(n):\n"
                "    if n <= 1:\n"
                "        return 1\n"
                "    smaller = factorial(n - 1)\n"
                "    return n * smaller"
            ),
        ),
        "C": (
            "Factorial Using a Recursion Stack",
            (
                "int factorial(int n) {\n"
                "    if (n <= 1)\n"
                "        return 1;\n"
                "    int smaller = factorial(n - 1);\n"
                "    return n * smaller;\n"
                "}"
            ),
        ),
    },
    "bst": {
        "C": (
            "Insert a Node into a Binary Search Tree",
            (
                "struct Node* insertBST(struct Node* root, int key) {\n"
                "    if (root == NULL)\n"
                "        return createNode(key);\n"
                "    if (key < root->data)\n"
                "        root->left = insertBST(root->left, key);\n"
                "    else if (key > root->data)\n"
                "        root->right = insertBST(root->right, key);\n"
                "    return root;\n"
                "}"
            ),
        ),
        "Python": (
            "Insert a Node into a Binary Search Tree",
            (
                "def insert_bst(root, key):\n"
                "    if root is None:\n"
                "        return Node(key)\n"
                "    if key < root.data:\n"
                "        root.left = insert_bst(root.left, key)\n"
                "    elif key > root.data:\n"
                "        root.right = insert_bst(root.right, key)\n"
                "    return root"
            ),
        ),
    },
    "circular_queue": {
        "C": (
            "Circular Queue Enqueue with Modulo Wrap",
            (
                "void enqueue(int queue[], int size, int front, int* rear, int value) {\n"
                "    if ((*rear + 1) % size == front)\n"
                "        return;\n"
                "    *rear = (*rear + 1) % size;\n"
                "    queue[*rear] = value;\n"
                "}"
            ),
        ),
        "Python": (
            "Circular Queue Enqueue with Modulo Wrap",
            (
                "def enqueue(queue, size, front, rear, value):\n"
                "    if (rear + 1) % size == front:\n"
                "        return rear\n"
                "    rear = (rear + 1) % size\n"
                "    queue[rear] = value\n"
                "    return rear"
            ),
        ),
    },
    "stack": {
        "C": (
            "Push an Element onto an Array Stack",
            (
                "void push(int stack[], int maxSize, int* top, int value) {\n"
                "    if (*top == maxSize - 1)\n"
                "        return;\n"
                "    *top = *top + 1;\n"
                "    stack[*top] = value;\n"
                "}"
            ),
        ),
        "Python": (
            "Push an Element onto a Stack",
            (
                "def push(stack, max_size, value):\n"
                "    if len(stack) == max_size:\n"
                "        return stack\n"
                "    stack.append(value)\n"
                "    return stack"
            ),
        ),
    },
}


def _generate_topic_program_offline(
    topic_name: str, language: str = "Auto-Detect"
) -> tuple[str, str]:
    t = topic_name.lower()
    lang_clean = (language or "Auto-Detect").strip()
    pref_lang = "C" if lang_clean in {"Auto-Detect", "", "C++"} else lang_clean

    key = None
    if "link" in t or "head" in t or "node" in t:
        key = "linked_list"
    elif "recurs" in t or "fact" in t:
        key = "recursion"
    elif "bst" in t or "tree" in t:
        key = "bst"
    elif "queue" in t or "circular" in t:
        key = "circular_queue"
    elif "stack" in t or "push" in t:
        key = "stack"

    if key and key in _TOPIC_STARTER_PROGRAMS:
        variants = _TOPIC_STARTER_PROGRAMS[key]
        if pref_lang in variants:
            return variants[pref_lang]
        if "C" in variants:
            return variants["C"]
        return next(iter(variants.values()))

    clean_name = re.sub(r"[^a-zA-Z0-9]+", "_", topic_name.strip()).strip("_").lower() or "solve_topic"
    if pref_lang in {"C", "C++", "Java"}:
        code = (
            f"int {clean_name}(int items[], int size) {{\n"
            "    int total = 0;\n"
            "    for (int index = 0; index < size; index++) {\n"
            "        total = total + items[index];\n"
            "    }\n"
            "    return total;\n"
            "}"
        )
    elif pref_lang == "JavaScript":
        code = (
            f"function {clean_name}(items) {{\n"
            "    let total = 0;\n"
            "    for (let index = 0; index < items.length; index++) {\n"
            "        total = total + items[index];\n"
            "    }\n"
            "    return total;\n"
            "}"
        )
    else:
        code = (
            f"def {clean_name}(items):\n"
            "    total = 0\n"
            "    for index in range(len(items)):\n"
            "        total = total + items[index]\n"
            "    return total"
        )
    return f"{topic_name.strip()} Walkthrough", code


def _build_offline_analogy(code: str, concept_title: str) -> DailyLifeAnalogy:
    lower = code.lower()
    if "next" in lower and "head" in lower:
        return DailyLifeAnalogy(
            analogy_title="Coupling Coaches on a Goods Train",
            steps=[
                AnalogyStep(
                    step_number=1,
                    caption=(
                        "Picture an existing train where the head pointer labels Coach 10 as the front coach, "
                        "linked via its next pointer to Coach 20 and null."
                    ),
                    objects=[
                        AnalogyObject(id="obj1", label="Front Coach (10)", shape="train_coach", x=-0.8, y=0, z=0, color="blue"),
                        AnalogyObject(id="obj2", label="Coach (20)", shape="train_coach", x=1.8, y=0, z=0, color="teal"),
                    ],
                    links=[AnalogyLink(from_id="obj1", to_id="obj2", label="next link")],
                    active_id="obj1",
                ),
                AnalogyStep(
                    step_number=2,
                    caption=(
                        "A new Engine node (newNode) pulls up beside the track. Before moving the head pointer, "
                        "we hook its next pointer directly onto the current front coach."
                    ),
                    objects=[
                        AnalogyObject(id="obj0", label="New Engine (newNode)", shape="train_engine", x=-3.3, y=0, z=0, color="orange"),
                        AnalogyObject(id="obj1", label="Coach (10)", shape="train_coach", x=-0.6, y=0, z=0, color="blue"),
                        AnalogyObject(id="obj2", label="Coach (20)", shape="train_coach", x=2.0, y=0, z=0, color="teal"),
                    ],
                    links=[
                        AnalogyLink(from_id="obj0", to_id="obj1", label="next link"),
                        AnalogyLink(from_id="obj1", to_id="obj2", label="next link"),
                    ],
                    active_id="obj0",
                ),
                AnalogyStep(
                    step_number=3,
                    caption=(
                        "Now that the entire train is safely coupled behind newNode, we move the head pointer to "
                        "the new engine node without losing any trailing coaches."
                    ),
                    objects=[
                        AnalogyObject(id="obj0", label="Engine (head)", shape="train_engine", x=-3.3, y=0, z=0, color="green"),
                        AnalogyObject(id="obj1", label="Coach (10)", shape="train_coach", x=-0.6, y=0, z=0, color="blue"),
                        AnalogyObject(id="obj2", label="Coach (20)", shape="train_coach", x=2.0, y=0, z=0, color="teal"),
                    ],
                    links=[
                        AnalogyLink(from_id="obj0", to_id="obj1", label="next link"),
                        AnalogyLink(from_id="obj1", to_id="obj2", label="next link"),
                    ],
                    active_id="obj0",
                ),
            ],
        )

    if "fact" in lower or "stack" in lower or "push" in lower:
        return DailyLifeAnalogy(
            analogy_title="Stacking Plates in a Cafeteria",
            steps=[
                AnalogyStep(
                    step_number=1,
                    caption=(
                        "Each function call or stack push places one new plate onto the shelf, keeping track "
                        "of the current variable values for that step."
                    ),
                    objects=[
                        AnalogyObject(id="obj1", label="Plate 1 (Frame)", shape="plate", x=0, y=-0.9, z=0, color="blue"),
                        AnalogyObject(id="obj2", label="Plate 2 (Frame)", shape="plate", x=0, y=0.1, z=0, color="orange"),
                    ],
                    links=[AnalogyLink(from_id="obj2", to_id="obj1", label="stacked on")],
                    active_id="obj2",
                ),
                AnalogyStep(
                    step_number=2,
                    caption=(
                        "Once the base condition hits return, we lift off the top plate first and pass its "
                        "return value down to finish each waiting frame on the stack."
                    ),
                    objects=[
                        AnalogyObject(id="obj1", label="Plate 1 (Done)", shape="plate", x=0, y=-0.9, z=0, color="green"),
                        AnalogyObject(id="obj2", label="Top Plate (return)", shape="plate", x=0, y=0.2, z=0, color="green"),
                    ],
                    links=[AnalogyLink(from_id="obj2", to_id="obj1", label="returns to")],
                    active_id="obj2",
                ),
            ],
        )

    if "queue" in lower or "%" in lower:
        return DailyLifeAnalogy(
            analogy_title="Numbered Service Tokens at a Round Counter",
            steps=[
                AnalogyStep(
                    step_number=1,
                    caption=(
                        "Imagine numbered token slots in a circle where front marks the next person served "
                        "and rear marks the last filled array index."
                    ),
                    objects=[
                        AnalogyObject(id="obj1", label="Token Slot 0 (free)", shape="token", x=-2.2, y=0, z=0, color="teal"),
                        AnalogyObject(id="obj2", label="Token Slot 1 (front)", shape="token", x=0, y=0, z=0, color="blue"),
                        AnalogyObject(id="obj3", label="Token Slot 2 (rear)", shape="token", x=2.2, y=0, z=0, color="orange"),
                    ],
                    links=[AnalogyLink(from_id="obj2", to_id="obj3", label="queue order")],
                    active_id="obj3",
                ),
                AnalogyStep(
                    step_number=2,
                    caption=(
                        "Using remainder math wraps the rear index around from the last slot back to array index 0 "
                        "so empty front slots in the queue are reused."
                    ),
                    objects=[
                        AnalogyObject(id="obj1", label="Token Slot 0 (rear)", shape="token", x=-2.2, y=0, z=0, color="green"),
                        AnalogyObject(id="obj2", label="Token Slot 1 (front)", shape="token", x=0, y=0, z=0, color="blue"),
                        AnalogyObject(id="obj3", label="Token Slot 2", shape="token", x=2.2, y=0, z=0, color="teal"),
                    ],
                    links=[
                        AnalogyLink(from_id="obj2", to_id="obj3", label="next"),
                        AnalogyLink(from_id="obj3", to_id="obj1", label="wraps to 0"),
                    ],
                    active_id="obj1",
                ),
            ],
        )

    return DailyLifeAnalogy(
        analogy_title=f"Labeled Shelves for {concept_title}",
        steps=[
            AnalogyStep(
                step_number=1,
                caption=(
                    "Think of each variable in this function like a labeled spot on a shelf that stores "
                    "a value while the code checks conditions and runs each step in order."
                ),
                objects=[
                    AnalogyObject(id="obj1", label="Input Variable", shape="shelf", x=-2.0, y=0, z=0, color="blue"),
                    AnalogyObject(id="obj2", label="Updated Result", shape="block", x=1.5, y=0, z=0, color="orange"),
                ],
                links=[AnalogyLink(from_id="obj1", to_id="obj2", label="feeds into")],
                active_id="obj1",
            ),
            AnalogyStep(
                step_number=2,
                caption=(
                    "After the loop or calculation finishes updating the variables, the function hands back "
                    "the final answer via its return statement."
                ),
                objects=[
                    AnalogyObject(id="obj1", label="Input Variable", shape="shelf", x=-2.0, y=0, z=0, color="teal"),
                    AnalogyObject(id="obj2", label="Return Value", shape="block", x=1.5, y=0, z=0, color="green"),
                ],
                links=[AnalogyLink(from_id="obj1", to_id="obj2", label="return")],
                active_id="obj2",
            ),
        ],
    )


def _fallback_learn_code(
    code: str,
    concept_title: Optional[str] = None,
    was_auto_corrected: bool = False,
    correction_summary: str = "",
) -> LearnCodeResponse:
    lines = _split_code_lines(code)
    if not lines:
        raise HTTPException(status_code=400, detail="Please provide code to analyze.")

    lower_code = code.lower()
    if not concept_title:
        if "next" in lower_code and "head" in lower_code:
            concept_title = "Insert a New Node at the Head of a Singly Linked List"
        elif "fact" in lower_code or ("return" in lower_code and "if" in lower_code and "(" in lower_code):
            concept_title = "Recursive Function & Call Stack Unwinding"
        elif "left" in lower_code and "right" in lower_code:
            concept_title = "Binary Search Tree Node Insertion"
        elif "%" in lower_code and ("rear" in lower_code or "queue" in lower_code):
            concept_title = "Circular Queue Enqueue with Modulo Index"
        else:
            concept_title = "Line-by-Line Program Walkthrough"

    analogy = _build_offline_analogy(code, concept_title)

    non_empty_lines = [(ln, l) for ln, l in enumerate(lines, start=1) if l.strip()]
    if not non_empty_lines:
        non_empty_lines = [(1, lines[0])]

    step_explanations = {
        ln: _explain_single_line(ln, exact_line)
        for ln, exact_line in non_empty_lines
    }
    steps = _simulate_memory_steps_offline(
        lines=lines,
        step_explanations=step_explanations,
        concept_title=concept_title,
    )

    # Generate 2 curious-classmate questions referencing real line numbers & memory objects
    final_step = steps[-1] if steps else None
    final_heap = final_step.heap_objects if final_step else []
    first_obj_lbl = f"{final_heap[0].value} ({final_heap[0].role})" if final_heap else "head node"
    last_obj_lbl = f"{final_heap[-1].value} ({final_heap[-1].role})" if final_heap else "target object"

    if "next" in lower_code and "head" in lower_code:
        questions = [
            TeachingQuestion(
                question_text=(
                    f"Looking at the line where newNode links its next pointer to '{first_obj_lbl}' on the Heap "
                    "before we move head, what happens to the rest of the Heap nodes if we update the head pointer variable first?"
                ),
                expected_logic=(
                    "Link newNode->next = head first so the pointer to the old nodes stays saved, then update head = newNode; moving head first loses the rest of the list."
                ),
            ),
            TeachingQuestion(
                question_text=(
                    f"And once head finishes updating on the Stack near '{last_obj_lbl}', where does the head reference wire point and how do we still reach older Heap nodes?"
                ),
                expected_logic=(
                    "The head pointer points to newNode, and we reach older nodes by following newNode's next pointer down the chain to null."
                ),
            ),
        ]
    elif "left" in lower_code and "right" in lower_code:
        questions = [
            TeachingQuestion(
                question_text=(
                    f"When comparing our key against the root Heap object ('{first_obj_lbl}'), why does a smaller value follow the left child link to '{last_obj_lbl}' while a larger value goes right?"
                ),
                expected_logic=(
                    "In a binary search tree, smaller keys strictly map to the left pointer and larger keys map to the right pointer so searching stays ordered."
                ),
            ),
            TeachingQuestion(
                question_text=(
                    "Why must the function check if root is NULL before dereferencing root->data or following its left or right pointer?"
                ),
                expected_logic=(
                    "Checking root is null gives the base case to create and return a new node instead of dereferencing a null pointer."
                ),
            ),
        ]
    elif "fact" in lower_code or ("if" in lower_code and "return" in lower_code):
        questions = [
            TeachingQuestion(
                question_text=(
                    f"Looking at the Stack frames on the left before returning '{last_obj_lbl}', why do we need that base if-condition and return before calling the function again?"
                ),
                expected_logic=(
                    "The base condition stops the recursion from pushing endless frames onto the stack so the function can return 1 and unwind cleanly."
                ),
            ),
            TeachingQuestion(
                question_text=(
                    f"When the deepest Stack frame returns at '{last_obj_lbl}', how does each waiting Stack frame compute the final Heap return value?"
                ),
                expected_logic=(
                    "Each waiting stack frame resumes with the returned smaller value, multiplies or combines it with its local variable, and returns upward."
                ),
            ),
        ]
    else:
        mid_step = steps[min(len(steps) - 1, max(0, len(steps) // 2))]
        questions = [
            TeachingQuestion(
                question_text=(
                    f"Looking at Line {mid_step.line_number} ('{mid_step.code_line.strip()}') and memory target '{last_obj_lbl}', "
                    "why must that variable or pointer update happen in this order?"
                ),
                expected_logic=(
                    f"Line {mid_step.line_number} updates or checks the variable/pointer state before later lines depend on it, keeping memory references valid."
                ),
            ),
            TeachingQuestion(
                question_text=(
                    f"By the final line (Line {len(lines)}, mapping to '{last_obj_lbl}'), what does the function return or leave wired in memory?"
                ),
                expected_logic=(
                    "It finishes updating the Stack variables and Heap pointers across the function and returns the final computed value cleanly."
                ),
            ),
        ]

    return LearnCodeResponse(
        was_auto_corrected=was_auto_corrected,
        correction_summary=correction_summary if was_auto_corrected else "",
        corrected_code=code,
        daily_life_analogy=analogy,
        code_walkthrough=CodeWalkthrough(
            concept_title=concept_title,
            full_code=_format_numbered_code(lines),
            steps=steps,
        ),
        teaching_questions=questions[:2],
    )


def _fallback_evaluate_teaching(payload: EvaluateTeachingRequest) -> EvaluateTeachingResponse:
    user_text = payload.user_answer.strip().lower()
    expected_lower = payload.expected_logic.lower()
    heap_ids = [str(o.get("id")) for o in payload.heap_objects if o.get("id")]
    legacy_node_ids = [str(n.get("id")) for n in payload.nodes if n.get("id")]
    target_ids = heap_ids if heap_ids else legacy_node_ids

    stop_words = {
        "the", "and", "for", "that", "this", "with", "from", "into", "your", "when", "then",
        "only", "they", "what", "will", "have", "must", "each", "make", "sure", "step", "steps",
    }
    expected_keywords = [
        w for w in re.findall(r"[a-z0-9_]+", expected_lower) if len(w) > 2 and w not in stop_words
    ]
    unique_keywords = list(dict.fromkeys(expected_keywords))
    matched = [kw for kw in unique_keywords if kw in user_text]
    coverage = len(matched) / max(1, len(unique_keywords))

    wrong_patterns = [
        r"\b(?:without|skip|ignore|never\s+stop|forget)\b",
        r"\bbefore\s+linking\b",
        r"\b(?:move|update|set|assign|change)\s+(?:\*?\s*)?head(?:\s*=\s*new_?node)?\s+first\b",
        r"\bfirst\s+(?:move|update|set|assign|change)\s+(?:\*?\s*)?head\b",
    ]
    has_wrong_cue = any(re.search(pat, user_text) for pat in wrong_patterns)
    # Recognize clear mistake explanation if user explicitly describes *why* moving head first breaks
    if ("lose" in user_text or "lost" in user_text or "disconnect" in user_text or "orphan" in user_text) and (
        "head" in user_text or "next" in user_text or "pointer" in user_text
    ):
        has_wrong_cue = False

    is_correct = len(user_text) >= 18 and coverage >= 0.32 and not has_wrong_cue
    snippet = _short_snippet(payload.code, max_lines=7)

    if is_correct:
        return EvaluateTeachingResponse(
            is_correct=True,
            peer_reaction=(
                "Oh, that makes total sense now! Watching your explanation on the 3D nodes, "
                "every pointer and variable stays connected from start to return."
            ),
            broken_node_ids=[],
            break_label="All pointers and nodes connected!",
            what_is_right=(
                f"You explained the core logic for '{payload.concept_title}' clearly using the right "
                "order of variable and pointer updates."
            ),
            what_is_wrong="Nothing went wrong—every step was clear!",
            how_to_correct_it=(
                "Keep tracing each variable, pointer, and return statement line by line just like that."
            ),
            flashcard=TeachingFlashcard(
                concept_title=payload.concept_title,
                bullet_points=[
                    f"Core idea: {payload.expected_logic}",
                    "Trace each variable and pointer update line by line in memory.",
                    "Check edge cases like null pointers or loop boundaries before returning.",
                ],
                code_snippet=snippet,
                mistake_made="Answered clearly with no mistakes!",
            ),
        )

    broken_ids = target_ids[1:] if len(target_ids) > 1 else target_ids[:1]
    return EvaluateTeachingResponse(
        is_correct=False,
        peer_reaction=(
            "Wait—when I tried following your steps on the 3D diagram, one of the pointers dropped "
            "and left the remaining nodes hanging! Let's fix that step together."
        ),
        broken_node_ids=broken_ids,
        break_label="next pointer lost! Remaining nodes disconnected",
        what_is_right=(
            "You started identifying the right nodes and variables in the function."
            if len(user_text) > 10
            else "You gave it a try—let's fill in the key pointer and variable steps."
        ),
        what_is_wrong=(
            "Your answer missed or reversed a crucial step in the expected logic, which breaks the "
            "pointer connection or stopping condition in memory."
        ),
        how_to_correct_it=(
            f"Keep this exact order in mind using real coding steps: {payload.expected_logic}"
        ),
        flashcard=TeachingFlashcard(
            concept_title=payload.concept_title,
            bullet_points=[
                f"Key rule: {payload.expected_logic}",
                "Never overwrite a head pointer or skip a base check before saving the next link.",
                "Trace each line on the node diagram to verify no node becomes null or orphaned.",
            ],
            code_snippet=snippet,
            mistake_made=(
                "Missed or reversed a key step in the pointer/variable sequence. "
                f"Remember: {payload.expected_logic}"
            ),
        ),
    )


_VTU_OFFLINE_CATALOG: Dict[str, List[Dict[str, Any]]] = {
    "BCS304": [
        {"concept": "Singly & Doubly Linked Lists", "repeat_percentage": 92},
        {"concept": "Binary Search Trees & Traversals", "repeat_percentage": 88},
        {"concept": "Stacks & Infix-to-Postfix Conversion", "repeat_percentage": 85},
        {"concept": "Circular & Priority Queues", "repeat_percentage": 80},
        {"concept": "Recursion & Call Stack Tracing", "repeat_percentage": 76},
        {"concept": "Hashing & Collision Handling", "repeat_percentage": 71},
    ],
    "BCS303": [
        {"concept": "CPU Scheduling Algorithms (FCFS, SJF, RR)", "repeat_percentage": 94},
        {"concept": "Deadlocks & Banker's Algorithm", "repeat_percentage": 89},
        {"concept": "Page Replacement Algorithms (FIFO, LRU, Optimal)", "repeat_percentage": 86},
        {"concept": "Process Synchronization & Semaphores", "repeat_percentage": 82},
        {"concept": "Paging & Virtual Memory", "repeat_percentage": 77},
        {"concept": "Disk Scheduling (SCAN, C-SCAN)", "repeat_percentage": 72},
    ],
    "BCS302": [
        {"concept": "Karnaugh Map (K-Map) Simplification", "repeat_percentage": 93},
        {"concept": "Multiplexers & Combinational Circuits", "repeat_percentage": 86},
        {"concept": "Flip-Flops & Sequential Counters", "repeat_percentage": 83},
        {"concept": "Bus Structures & Operational Concepts", "repeat_percentage": 78},
        {"concept": "Instruction Pipelining & Hazards", "repeat_percentage": 74},
        {"concept": "Cache Memory Mapping", "repeat_percentage": 70},
    ],
}


def _fallback_exam_roi(subject_code: str) -> ExamRoiResponse:
    code = subject_code.strip().upper()
    items = _VTU_OFFLINE_CATALOG.get(code) or [
        {"concept": "Module 1 Core Definitions & Architecture", "repeat_percentage": 88},
        {"concept": "Module 2 Step-by-Step Numerical Problems", "repeat_percentage": 84},
        {"concept": "Module 3 Main Algorithm & Code Walkthrough", "repeat_percentage": 80},
        {"concept": "Module 4 Comparison Tables & Diagrams", "repeat_percentage": 75},
        {"concept": "Module 5 Design Tradeoffs & Short Notes", "repeat_percentage": 70},
        {"concept": "Repeated Application Problems", "repeat_percentage": 64},
    ]
    concepts = [
        ExamRoiConcept(**item)
        for item in sorted(items, key=lambda c: c["repeat_percentage"], reverse=True)
    ]
    return ExamRoiResponse(subject_code=code, concepts=concepts)


# ---------------------------------------------------------------------------
# Normalization Helpers (Guarantees 100% Line Coverage & Schema Integrity)
# ---------------------------------------------------------------------------


def _normalize_analogy(raw_analogy: Dict[str, Any], code: str, title: str) -> DailyLifeAnalogy:
    raw_steps = raw_analogy.get("steps") or []
    if not isinstance(raw_steps, list) or not raw_steps:
        return _build_offline_analogy(code, title)

    norm_steps: List[AnalogyStep] = []
    for idx, step in enumerate(raw_steps, start=1):
        norm_objs: List[AnalogyObject] = []
        valid_ids = set()
        for o_idx, obj in enumerate(step.get("objects") or []):
            oid = str(obj.get("id") or f"obj{o_idx + 1}").strip()
            valid_ids.add(oid)
            try:
                x = float(obj.get("x", -2.5 + o_idx * 2.2))
                y = float(obj.get("y", 0.0))
                z = float(obj.get("z", 0.0))
            except (TypeError, ValueError):
                x, y, z = -2.5 + o_idx * 2.2, 0.0, 0.0
            norm_objs.append(
                AnalogyObject(
                    id=oid,
                    label=str(obj.get("label") or f"Object {o_idx + 1}").strip(),
                    shape=_normalize_shape(str(obj.get("shape") or "block")),
                    x=max(-5.5, min(5.5, x)),
                    y=max(-3.5, min(3.5, y)),
                    z=max(-2.5, min(2.5, z)),
                    color=_normalize_color(str(obj.get("color") or "blue")),
                )
            )

        norm_links: List[AnalogyLink] = []
        for lnk in step.get("links") or []:
            fid = str(lnk.get("from_id") or "").strip()
            tid = str(lnk.get("to_id") or "").strip()
            if fid in valid_ids and tid in valid_ids:
                norm_links.append(
                    AnalogyLink(
                        from_id=fid,
                        to_id=tid,
                        label=str(lnk.get("label") or "next link").strip(),
                    )
                )

        active_id = step.get("active_id")
        if active_id not in valid_ids:
            active_id = norm_objs[-1].id if norm_objs else None

        norm_steps.append(
            AnalogyStep(
                step_number=idx,
                caption=str(step.get("caption") or "").strip()
                or "Watch how each real-world piece maps directly to the nodes and pointers in code.",
                objects=norm_objs,
                links=norm_links,
                active_id=active_id,
            )
        )

    return DailyLifeAnalogy(
        analogy_title=str(raw_analogy.get("analogy_title") or f"Everyday Analogy: {title}").strip(),
        steps=norm_steps,
    )


def _normalize_learn_code(
    raw: Dict[str, Any],
    source_code: str,
    fallback_title: Optional[str] = None,
    was_auto_corrected: bool = False,
    correction_summary: str = "",
) -> LearnCodeResponse:
    lines = _split_code_lines(source_code)
    if not lines:
        return _fallback_learn_code(
            source_code,
            fallback_title,
            was_auto_corrected=was_auto_corrected,
            correction_summary=correction_summary,
        )

    cw_raw = raw.get("code_walkthrough") or {}
    concept_title = str(
        cw_raw.get("concept_title") or fallback_title or "Program-to-Memory Walkthrough"
    ).strip()

    analogy = _normalize_analogy(raw.get("daily_life_analogy") or {}, source_code, concept_title)

    non_empty_lines = [(ln, exact_line) for ln, exact_line in enumerate(lines, start=1) if exact_line.strip()]
    if not non_empty_lines:
        non_empty_lines = [(1, lines[0])]

    by_line: Dict[int, Dict[str, Any]] = {}
    for item in cw_raw.get("steps") or []:
        if not isinstance(item, dict):
            continue
        try:
            ln = int(item.get("line_number") or 0)
        except (TypeError, ValueError):
            ln = 0
        if 1 <= ln <= len(lines) and ln not in by_line:
            by_line[ln] = item

    step_explanations: Dict[int, str] = {}
    for idx_0, (ln, exact_line) in enumerate(non_empty_lines):
        raw_step = by_line.get(ln)
        if not raw_step and not by_line:
            raw_list = cw_raw.get("steps") or []
            if idx_0 < len(raw_list) and isinstance(raw_list[idx_0], dict):
                raw_step = raw_list[idx_0]
        step_explanations[ln] = (
            str(raw_step.get("plain_explanation") or "").strip()
            if raw_step
            else ""
        ) or _explain_single_line(ln, exact_line)

    offline_steps = _simulate_memory_steps_offline(lines, step_explanations, concept_title)

    # Cumulative normalizer over Stack frames, Heap objects, Reference wires, and Structure links
    cum_heap: Dict[str, HeapObject] = {}
    heap_order: List[str] = []
    cum_refs: Dict[str, ReferenceWire] = {}
    cum_links: Dict[tuple[str, str], StructureLink] = {}
    last_frames: List[StackFrame] = []
    normalized_steps: List[CodeWalkthroughStep] = []
    seeded_offline_only = False

    raw_steps_list = cw_raw.get("steps") or []
    for idx_0, (ln, exact_line) in enumerate(non_empty_lines):
        raw_step = by_line.get(ln)
        if not raw_step and not by_line and idx_0 < len(raw_steps_list) and isinstance(raw_steps_list[idx_0], dict):
            raw_step = raw_steps_list[idx_0]

        offline_step = offline_steps[idx_0] if idx_0 < len(offline_steps) else offline_steps[-1]

        # Extract Stack Frames
        parsed_frames: List[StackFrame] = []
        if raw_step and raw_step.get("stack_frames"):
            for f_idx, fr in enumerate(raw_step.get("stack_frames") or []):
                if not isinstance(fr, dict):
                    continue
                fid = str(fr.get("id") or f"frame_{f_idx + 1}").strip()
                fname = str(fr.get("function_name") or "main()").strip()[:30]
                fvars: List[StackVariable] = []
                for v_idx, v in enumerate(fr.get("variables") or []):
                    if not isinstance(v, dict):
                        continue
                    vid = str(v.get("id") or f"var_{fid}_{v_idx + 1}").strip()
                    vname = str(v.get("name") or f"v{v_idx + 1}").strip()
                    vdisp = str(v.get("value_display") or "").strip() or "..."
                    fvars.append(StackVariable(id=vid, name=vname, value_display=vdisp))
                parsed_frames.append(StackFrame(id=fid, function_name=fname, variables=fvars))

        if parsed_frames:
            last_frames = _reposition_stack_frames(parsed_frames)
        elif not last_frames:
            last_frames = offline_step.stack_frames

        active_var_ids = {v.id for fr in last_frames for v in fr.variables}

        # Accumulate Heap Objects safely within x in [0.5, 5.5], y in [-2.5, 3.2]
        if raw_step and raw_step.get("heap_objects"):
            if seeded_offline_only:
                cum_heap.clear()
                heap_order.clear()
                cum_refs.clear()
                cum_links.clear()
                seeded_offline_only = False
            for h_idx, h in enumerate(raw_step.get("heap_objects") or []):
                if not isinstance(h, dict):
                    continue
                oid = str(h.get("id") or f"obj_{ln}_{h_idx + 1}").strip()
                val_txt = str(h.get("value") or "").strip() or "val"
                # Prevent raw code statements or L# flowchart strings inside Heap objects
                if len(val_txt) > 18 or val_txt.endswith(";"):
                    val_txt = val_txt.rstrip(";")[:16]
                role_txt = str(h.get("role") or "heap object").strip()[:26]
                shape = _normalize_heap_shape(str(h.get("shape") or "node_sphere"), val_txt)
                color = _normalize_color(str(h.get("color") or "blue"))

                try:
                    pref_x = float(h.get("x") if h.get("x") is not None else 2.2)
                    pref_y = float(h.get("y") if h.get("y") is not None else 1.5)
                except (TypeError, ValueError):
                    pref_x, pref_y = 2.2, 1.5

                if oid in cum_heap:
                    # Keep existing Heap object coordinates steady unless previously unset
                    hx, hy = cum_heap[oid].x, cum_heap[oid].y
                else:
                    existing_xy = [(cum_heap[k].x, cum_heap[k].y) for k in heap_order]
                    hx, hy = _find_free_heap_slot(existing_xy, pref_x, pref_y)
                    heap_order.append(oid)

                cum_heap[oid] = HeapObject(
                    id=oid,
                    value=val_txt,
                    role=role_txt,
                    shape=shape,
                    x=hx,
                    y=hy,
                    z=0.0,
                    color=color,
                )

        if not cum_heap:
            seeded_offline_only = True
            for o in offline_step.heap_objects:
                cum_heap[o.id] = HeapObject(**o.model_dump())
                if o.id not in heap_order:
                    heap_order.append(o.id)

        valid_heap_ids = set(cum_heap.keys())

        # Accumulate / Update Stack -> Heap Reference Wires
        cum_refs = {
            vid: w
            for vid, w in cum_refs.items()
            if vid in active_var_ids and w.to_obj_id in valid_heap_ids
        }
        if raw_step and raw_step.get("reference_wires"):
            for w in raw_step.get("reference_wires") or []:
                if not isinstance(w, dict):
                    continue
                fid = str(w.get("from_var_id") or "").strip()
                tid = str(w.get("to_obj_id") or "").strip()
                lbl = str(w.get("label") or "points to").strip()[:18]
                if fid in active_var_ids and tid in valid_heap_ids:
                    cum_refs[fid] = ReferenceWire(from_var_id=fid, to_obj_id=tid, label=lbl)

        # Accumulate / Update Heap -> Heap Structure Links
        cum_links = {
            k: lnk
            for k, lnk in cum_links.items()
            if lnk.from_obj_id in valid_heap_ids and lnk.to_obj_id in valid_heap_ids
        }
        if raw_step and raw_step.get("structure_links"):
            for s_lnk in raw_step.get("structure_links") or []:
                if not isinstance(s_lnk, dict):
                    continue
                fid = str(s_lnk.get("from_obj_id") or "").strip()
                tid = str(s_lnk.get("to_obj_id") or "").strip()
                lbl = _normalize_struct_label(str(s_lnk.get("label") or "next"))
                if fid in valid_heap_ids and tid in valid_heap_ids and fid != tid:
                    cum_links[(fid, lbl)] = StructureLink(from_obj_id=fid, to_obj_id=tid, label=lbl)

        # If Gemini returned Stack variables & Heap objects without any reference wires yet, ensure at least 1 clear wire
        if not cum_refs and last_frames and last_frames[0].variables and heap_order:
            first_v = last_frames[0].variables[0]
            cum_refs[first_v.id] = ReferenceWire(
                from_var_id=first_v.id,
                to_obj_id=heap_order[0],
                label=first_v.name[:14],
            )

        active_target = str(raw_step.get("active_target_id") or "").strip() if raw_step else ""
        if active_target not in active_var_ids and active_target not in valid_heap_ids:
            active_target = heap_order[-1] if heap_order else (next(iter(active_var_ids), None))

        normalized_steps.append(
            CodeWalkthroughStep(
                step_number=idx_0 + 1,
                line_number=ln,
                code_line=exact_line,
                plain_explanation=step_explanations[ln],
                stack_frames=[StackFrame(**fr.model_dump()) for fr in last_frames],
                heap_objects=[HeapObject(**cum_heap[oid].model_dump()) for oid in heap_order],
                reference_wires=[ReferenceWire(**w.model_dump()) for w in cum_refs.values()],
                structure_links=[StructureLink(**l.model_dump()) for l in cum_links.values()],
                active_target_id=active_target,
            )
        )

    raw_qs = raw.get("teaching_questions") or []
    questions: List[TeachingQuestion] = []
    for q in raw_qs[:2]:
        q_text = str(q.get("question_text") or "").strip()
        q_logic = str(q.get("expected_logic") or "").strip()
        if q_text and q_logic:
            questions.append(TeachingQuestion(question_text=q_text, expected_logic=q_logic))

    if len(questions) < 2:
        offline_qs = _fallback_learn_code(
            source_code,
            concept_title,
            was_auto_corrected=was_auto_corrected,
            correction_summary=correction_summary,
        ).teaching_questions
        for oq in offline_qs:
            if len(questions) >= 2:
                break
            questions.append(oq)

    return LearnCodeResponse(
        was_auto_corrected=was_auto_corrected,
        correction_summary=correction_summary if was_auto_corrected else "",
        corrected_code=source_code,
        daily_life_analogy=analogy,
        code_walkthrough=CodeWalkthrough(
            concept_title=concept_title,
            full_code=_format_numbered_code(lines),
            steps=normalized_steps,
        ),
        teaching_questions=questions[:2],
    )


def _normalize_evaluate_teaching(
    raw: Dict[str, Any], payload: EvaluateTeachingRequest
) -> EvaluateTeachingResponse:
    is_correct = bool(raw.get("is_correct", False))
    heap_ids = [str(o.get("id")) for o in payload.heap_objects if o.get("id")]
    legacy_ids = [str(n.get("id")) for n in payload.nodes if n.get("id")]
    valid_ids = list(dict.fromkeys([*heap_ids, *legacy_ids]))
    valid_set = set(valid_ids)

    raw_broken = [str(nid) for nid in (raw.get("broken_node_ids") or []) if str(nid) in valid_set]
    if is_correct:
        broken_ids: List[str] = []
        what_is_wrong = "Nothing went wrong—every step was clear!"
        break_label = "All pointers and nodes connected!"
    else:
        broken_ids = raw_broken if raw_broken else (valid_ids[1:] or valid_ids[:1])
        what_is_wrong = (
            str(raw.get("what_is_wrong") or "").strip()
            or "A key pointer update or condition was missed, leaving nodes disconnected."
        )
        break_label = (
            str(raw.get("break_label") or "").strip()
            or "next pointer lost! Remaining nodes disconnected"
        )

    fc_raw = raw.get("flashcard") or {}
    bullets = [str(b).strip() for b in (fc_raw.get("bullet_points") or []) if str(b).strip()]
    if not bullets:
        bullets = [
            f"Keep the pointer and variable steps for {payload.concept_title} in exact order.",
            f"Key rule: {payload.expected_logic}",
            "Check null pointers and loop conditions before executing return.",
        ]

    mistake_made = (
        "Answered clearly with no mistakes!"
        if is_correct
        else str(fc_raw.get("mistake_made") or "").strip() or what_is_wrong
    )

    return EvaluateTeachingResponse(
        is_correct=is_correct,
        peer_reaction=str(raw.get("peer_reaction") or "").strip()
        or (
            "Nice! Following your explanation on the 3D nodes, everything stays linked cleanly!"
            if is_correct
            else "Hold on—when I ran your steps on the 3D nodes, a pointer link snapped!"
        ),
        broken_node_ids=broken_ids,
        break_label=break_label,
        what_is_right=str(raw.get("what_is_right") or "").strip()
        or ("You explained every pointer and variable step accurately!" if is_correct else "Good start describing the goal."),
        what_is_wrong=what_is_wrong,
        how_to_correct_it=str(raw.get("how_to_correct_it") or "").strip()
        or f"Follow this exact sequence: {payload.expected_logic}",
        flashcard=TeachingFlashcard(
            concept_title=str(fc_raw.get("concept_title") or payload.concept_title).strip(),
            bullet_points=bullets[:4],
            code_snippet=str(fc_raw.get("code_snippet") or "").strip()
            or _short_snippet(payload.code, max_lines=7),
            mistake_made=mistake_made,
        ),
    )


def _normalize_exam_roi(raw: Dict[str, Any], subject_code: str) -> ExamRoiResponse:
    code = str(raw.get("subject_code") or subject_code).strip().upper()
    raw_concepts = raw.get("concepts") or []
    parsed: List[ExamRoiConcept] = []

    for item in raw_concepts:
        concept_text = str(item.get("concept") or "").strip()
        if not concept_text:
            continue
        try:
            pct = int(round(float(item.get("repeat_percentage", 70))))
        except (TypeError, ValueError):
            pct = 70
        pct = max(0, min(100, pct))
        parsed.append(ExamRoiConcept(concept=concept_text, repeat_percentage=pct))

    if not parsed:
        return _fallback_exam_roi(code)

    parsed.sort(key=lambda c: c.repeat_percentage, reverse=True)
    return ExamRoiResponse(subject_code=code, concepts=parsed[:8])


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
def health_check() -> Dict[str, str]:
    return {
        "status": "ok",
        "service": "Explain-to-Simulate API",
        "team": "Code Crafters",
    }


@app.post("/api/upload-code", response_model=UploadCodeResponse)
async def upload_code(file: UploadFile = File(...)) -> UploadCodeResponse:
    filename = file.filename or "uploaded_file"
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_UPLOAD_EXTENSIONS:
        supported = ", ".join(sorted(SUPPORTED_UPLOAD_EXTENSIONS))
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Supported types: {supported}",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    try:
        if ext == ".pdf":
            reader = PdfReader(io.BytesIO(raw_bytes))
            pages = [(page.extract_text() or "").strip() for page in reader.pages]
            extracted = "\n\n".join(p for p in pages if p)
        elif ext == ".docx":
            doc = Document(io.BytesIO(raw_bytes))
            parts: List[str] = [p.text.rstrip() for p in doc.paragraphs if p.text.strip()]
            for table in doc.tables:
                for row in table.rows:
                    row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
                    if row_text:
                        parts.append(row_text)
            extracted = "\n".join(parts)
        else:
            try:
                extracted = raw_bytes.decode("utf-8")
            except UnicodeDecodeError:
                extracted = raw_bytes.decode("latin-1", errors="replace")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to read '{filename}': {exc}") from exc

    extracted = extracted.replace("\r\n", "\n").strip()
    if not extracted:
        raise HTTPException(
            status_code=400,
            detail=f"No readable text or code found inside '{filename}'.",
        )

    return UploadCodeResponse(filename=filename, code=extracted)


@app.post("/api/debug-code", response_model=DebugCodeResponse)
def debug_code(payload: DebugCodeRequest) -> DebugCodeResponse:
    raw_code = payload.code.replace("\r\n", "\n").strip("\n")
    if not any(line.strip() for line in raw_code.split("\n")):
        raise HTTPException(status_code=400, detail="code is required for debugging.")
    client = _get_gemini_client()
    return _debug_code_internal(client, raw_code, payload.language)


@app.post("/api/learn-code", response_model=LearnCodeResponse)
def learn_code(payload: LearnCodeRequest) -> LearnCodeResponse:
    mode = payload.mode
    topic_name = payload.topic_name.strip()
    user_code = payload.code.replace("\r\n", "\n").strip("\n")
    language = (payload.language or "Auto-Detect").strip() or "Auto-Detect"
    lang_key = language.lower()

    if mode == "topic":
        if not topic_name:
            raise HTTPException(status_code=400, detail="topic_name is required when mode='topic'.")
        cache_key = f"memory_map_v5:topic:{lang_key}:{topic_name.lower()}"
    else:
        if not any(line.strip() for line in user_code.split("\n")):
            raise HTTPException(status_code=400, detail="code is required when mode='code'.")
        cache_key = f"memory_map_v5:code:{lang_key}:{hashlib.sha256(user_code.strip().encode('utf-8')).hexdigest()}"

    if cache_key in LEARN_CACHE:
        return LEARN_CACHE[cache_key]

    client = _get_gemini_client()
    generated_title: Optional[str] = None
    source_code = user_code

    lang_instruction = (
        "C or Python (pick whichever clearly demonstrates pointers, nodes, variables, or loops)"
        if lang_key in {"auto-detect", "auto"}
        else language
    )

    # Step 1 (if mode == "topic"): generate a clean beginner-friendly program for topic_name
    if mode == "topic":
        if client:
            for model_name in MODELS_CHAIN:
                try:
                    topic_resp = client.models.generate_content(
                        model=model_name,
                        contents=(
                            f"Write a clean, beginner-friendly program (6 to 12 lines) strictly in {lang_instruction} "
                            f"for the topic: '{topic_name}'. "
                            "Return ONLY raw source code with no markdown fences and no extra explanation."
                        ),
                        config=types.GenerateContentConfig(temperature=0.2),
                    )
                    candidate = (topic_resp.text or "").strip()
                    fence = re.search(r"```(?:\w+)?\s*([\s\S]*?)```", candidate)
                    if fence:
                        candidate = fence.group(1).strip()
                    if any(l.strip() for l in candidate.split("\n")):
                        source_code = candidate
                        generated_title = topic_name
                        break
                except Exception as exc:
                    logger.warning("topic codegen model '%s' failed (%s); trying next.", model_name, exc)

        if not any(l.strip() for l in source_code.split("\n")):
            generated_title, source_code = _generate_topic_program_offline(topic_name, language)
        was_auto_corrected, correction_summary = False, ""
    else:
        source_code, was_auto_corrected, correction_summary = _auto_correct_with_gemini(
            client, user_code, language
        )

    if not client:
        result = _fallback_learn_code(
            source_code,
            generated_title,
            was_auto_corrected=was_auto_corrected,
            correction_summary=correction_summary,
        )
        LEARN_CACHE[cache_key] = result
        return result

    lines = _split_code_lines(source_code)
    non_empty = [l for l in lines if l.strip()]
    numbered_lines = _format_numbered_code(lines)

    system_instruction = (
        f"{BEGINNER_KEYWORD_RULE}\n"
        f"Programming Language Context: {language}.\n"
        "Generate a complete 3-part lesson JSON matching the schema:\n"
        "1. `daily_life_analogy`: 2-4 steps with `analogy_title`, `caption`, `objects` "
        "(shapes strictly one of: train_engine, train_coach, plate, shelf, token, block; "
        "colors strictly one of: blue, orange, green, purple, red, teal; x in [-4.5, 4.5], y in [-2.5, 2.5]), "
        "`links`, and `active_id`.\n"
        "2. `code_walkthrough`: MUST include ONE sequential step per non-empty line from Line 1 to Line "
        f"{len(lines)} ({len(non_empty)} steps total). "
        "CRITICAL 3D PROGRAM-TO-MEMORY MAPPER RULE (3D Python Tutor Style): "
        "NEVER put raw code lines or flowchart boxes/ovals/diamonds in the 3D scene! Instead model TWO 3D memory zones at each step:\n"
        "  - `stack_frames`: active function calls at x=-4.2 containing live `variables` (id, name, value_display, x=-4.2, descending y).\n"
        "  - `heap_objects`: live allocated memory nodes, arrays, or NULL terminators on the right (x in [0.5, 5.5], y in [-2.5, 3.2], "
        "shape one of `node_sphere`|`array_cell`|`null_badge`, crisp `value` like `50`, `30`, `[10]`, `NULL`, and `role` like `root node`, `left child`).\n"
        "  - `reference_wires`: Stack variable ID (`from_var_id`) -> Heap object ID (`to_obj_id`) mappings. Update `to_obj_id` cleanly when pointers move!\n"
        "  - `structure_links`: Heap object ID (`from_obj_id`) -> Heap object ID (`to_obj_id`) pointer links (`label`: `left`|`right`|`next`|`index`).\n"
        "  - `active_target_id`: ID of the Stack variable or Heap object created or updated on this line.\n"
        "Keep `heap_objects`, `reference_wires`, and `structure_links` cumulative across steps so allocated objects and valid links remain visible.\n"
        "3. `teaching_questions`: EXACTLY 2 descriptive beginner-friendly peer questions referencing real line numbers, Stack variables, and Heap objects, paired with `expected_logic`."
    )
    user_prompt = (
        f"Topic Hint: {generated_title or topic_name or 'User Code'}\n"
        f"Programming Language: {language}\n"
        f"Total Code Lines: {len(lines)} (output sequential steps covering Line 1 to Line {len(lines)})\n\n"
        f"Numbered Corrected Source Code:\n{numbered_lines}"
    )

    for model_name in MODELS_CHAIN:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=LearnCodeResponse,
                    temperature=0.2,
                ),
            )
            parsed = _extract_json_from_text(response.text or "")
            result = _normalize_learn_code(
                parsed,
                source_code,
                generated_title,
                was_auto_corrected=was_auto_corrected,
                correction_summary=correction_summary,
            )
            LEARN_CACHE[cache_key] = result
            return result
        except Exception as exc:
            logger.warning("learn-code model '%s' failed (%s); trying next.", model_name, exc)

    result = _fallback_learn_code(
        source_code,
        generated_title,
        was_auto_corrected=was_auto_corrected,
        correction_summary=correction_summary,
    )
    LEARN_CACHE[cache_key] = result
    return result


@app.post("/api/evaluate-teaching", response_model=EvaluateTeachingResponse)
def evaluate_teaching(payload: EvaluateTeachingRequest) -> EvaluateTeachingResponse:
    if not payload.user_answer.strip():
        return _fallback_evaluate_teaching(payload)

    client = _get_gemini_client()
    if not client:
        return _fallback_evaluate_teaching(payload)

    heap_summary = json.dumps(payload.heap_objects or payload.nodes, ensure_ascii=False)
    wires_summary = json.dumps(payload.reference_wires or [], ensure_ascii=False)
    links_summary = json.dumps(payload.structure_links or payload.arrows, ensure_ascii=False)
    stack_summary = json.dumps(payload.stack_frames or [], ensure_ascii=False)

    system_instruction = (
        f"{BEGINNER_KEYWORD_RULE}\n"
        "You are an attentive classmate testing the user's explanation against the 3D Stack-to-Heap memory model.\n"
        f"- Compare `user_answer` against `expected_logic` for Question #{payload.question_index + 1}.\n"
        "- Return warm, conversational `peer_reaction` (1-2 sentences).\n"
        "- If the user missed a key step or got pointer/loop order wrong, set `is_correct` to false, list "
        "affected Heap object IDs strictly from `Heap Objects` in `broken_node_ids` so their 3D wires snap and objects detach, "
        "and set a plain-English `break_label`.\n"
        "- If correct, set `is_correct` to true, `broken_node_ids` to [], `what_is_wrong` to "
        "'Nothing went wrong—every step was clear!', and `flashcard.mistake_made` to "
        "'Answered clearly with no mistakes!'."
    )
    user_prompt = (
        f"Concept Title: {payload.concept_title}\n"
        f"Question Index: {payload.question_index}\n"
        f"Question Asked: {payload.question_text}\n"
        f"Expected Logic: {payload.expected_logic}\n"
        f"Code:\n```\n{payload.code}\n```\n"
        f"Stack Frames: {stack_summary}\n"
        f"Heap Objects: {heap_summary}\n"
        f"Reference Wires (Stack->Heap): {wires_summary}\n"
        f"Structure Links (Heap->Heap): {links_summary}\n\n"
        f"Learner's Answer:\n\"\"\"{payload.user_answer}\"\"\"\n\n"
        "Return strict JSON matching the schema."
    )

    for model_name in MODELS_CHAIN:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=EvaluateTeachingResponse,
                    temperature=0.2,
                ),
            )
            parsed = _extract_json_from_text(response.text or "")
            return _normalize_evaluate_teaching(parsed, payload)
        except Exception as exc:
            logger.warning("evaluate-teaching model '%s' failed (%s); trying next.", model_name, exc)

    return _fallback_evaluate_teaching(payload)


@app.post("/api/exam-roi", response_model=ExamRoiResponse)
def exam_roi(payload: ExamRoiRequest) -> ExamRoiResponse:
    subject_code = payload.subject_code.strip().upper()
    if not subject_code:
        raise HTTPException(status_code=400, detail="subject_code is required.")

    if subject_code in ROI_CACHE:
        return ROI_CACHE[subject_code]

    client = _get_gemini_client()
    if not client:
        result = _fallback_exam_roi(subject_code)
        ROI_CACHE[subject_code] = result
        return result

    search_prompt = (
        f"Search the last 5 years of VTU Previous Year Question Papers (PYQs) for '{subject_code}'. "
        "Find the top 6 to 8 most frequently repeated concepts and estimate each concept's repeat_percentage (0-100). "
        "Preserve real coding keywords where relevant in clear beginner English, sorted highest to lowest.\n"
        "Return ONLY valid JSON:\n"
        "{\n"
        f'  "subject_code": "{subject_code}",\n'
        '  "concepts": [{ "concept": "Singly & Doubly Linked Lists", "repeat_percentage": 90 }]\n'
        "}"
    )

    try:
        search_resp = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=search_prompt,
            config=types.GenerateContentConfig(
                tools=[{"google_search": {}}],
                temperature=0.2,
            ),
        )
        raw_text = (search_resp.text or "").strip()
        if not raw_text:
            raise ValueError("Empty response from grounded search")

        try:
            parsed = _extract_json_from_text(raw_text)
            result = _normalize_exam_roi(parsed, subject_code)
            ROI_CACHE[subject_code] = result
            return result
        except Exception:
            format_resp = client.models.generate_content(
                model="gemini-3.5-flash-lite",
                contents=(
                    f"Convert these VTU PYQ notes for {subject_code} into strict JSON sorted highest "
                    f"to lowest repeat_percentage (0-100):\n\n{raw_text}"
                ),
                config=types.GenerateContentConfig(
                    system_instruction=BEGINNER_KEYWORD_RULE,
                    response_mime_type="application/json",
                    response_schema=ExamRoiResponse,
                    temperature=0.1,
                ),
            )
            parsed = _extract_json_from_text(format_resp.text or "")
            result = _normalize_exam_roi(parsed, subject_code)
            ROI_CACHE[subject_code] = result
            return result
    except Exception as exc:
        logger.warning(
            "exam-roi grounded search failed for '%s' (%s); calling gemini-3.5-flash-lite without tools.",
            subject_code,
            exc,
        )

    for model_name in MODELS_CHAIN:
        try:
            direct_resp = client.models.generate_content(
                model=model_name,
                contents=(
                    f"For VTU course '{subject_code}', list the top 6 to 8 most frequently repeated "
                    "concepts from the last 5 years of VTU PYQs, sorted highest repeat_percentage (0-100) "
                    "to lowest in clear beginner English."
                ),
                config=types.GenerateContentConfig(
                    system_instruction=BEGINNER_KEYWORD_RULE,
                    response_mime_type="application/json",
                    response_schema=ExamRoiResponse,
                    temperature=0.2,
                ),
            )
            parsed = _extract_json_from_text(direct_resp.text or "")
            result = _normalize_exam_roi(parsed, subject_code)
            ROI_CACHE[subject_code] = result
            return result
        except Exception as exc:
            logger.warning("exam-roi fallback model '%s' failed (%s).", model_name, exc)

    return _fallback_exam_roi(subject_code)
