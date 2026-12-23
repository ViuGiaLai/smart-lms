"""Extract literal passages from a single, already authorized lesson."""
import re
import unicodedata


def normalize(text: str) -> str:
    return "".join(char for char in unicodedata.normalize("NFD", text.casefold())
                   if not unicodedata.combining(char)).replace("đ", "d")


def find_excerpt(question: str, description: str | None, transcript: str | None) -> str:
    text = ((description or "")[:30000] + "\n" + (transcript or "")[:64000]).strip()
    if not text:
        return ""
    question = normalize(question)
    summary = any(term in question for term in ("tom tat", "y chinh", "trong tam cua bai", "noi dung bai",
                                                "dua vao noi dung bai", "summary of this lesson"))
    ignored = set("la gi the nao hay giai thich cho toi minh em trong cua bai hoc nay nhung mot va voi du ve".split())
    terms = set(re.findall(r"\w+", question)) - ignored
    # Keep late matches in long paragraphs and avoid duplicated caption lines.
    parts = []
    for line in re.split(r"\n+|(?<=[.!?])\s+", text):
        line = line.strip()
        if len(line) <= 8 or re.match(r"^(?:\d\d:)?\d\d:\d\d[.,]\d+\s*-->", line):
            continue
        while len(line) > 460:
            end = line.rfind(" ", 300, 461)
            end = end if end > 0 else 460
            parts.append(line[:end])
            line = line[end:].lstrip()
        if line:
            parts.append(line)
    parts = list(dict.fromkeys(parts))
    if summary:
        return "\n".join(parts[:3])
    if not terms:
        return ""
    scored = [(len(terms.intersection(re.findall(r"\w+", normalize(p)))), i)
              for i, p in enumerate(parts)]
    hits = sorted((pair for pair in scored if pair[0] >= min(2, len(terms))),
                  key=lambda pair: -pair[0])[:2]
    return "\n".join(parts[i] for i in sorted(i for _, i in hits))
