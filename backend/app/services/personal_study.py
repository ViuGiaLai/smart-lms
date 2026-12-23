"""Extractive study aids. Reference numbers are stable across searches and attempts."""
from collections import Counter
import re
import unicodedata

WORD = re.compile(r"[^\W_]+(?:[-'][^\W_]+)*", re.UNICODE)
COMMON = set("""những các một của bằng trên trong cho đến việc phải có này đó được tạo với từ khi không
như hoặc không thể dùng người chúng cũng tại hay vào rồi nếu những dưới theo bạn cách liệu phần làm
và còn đã sẽ rằng hơn đang thì giúp thường về hãy nhưng thông qua trong nhiều luôn giữa hiểu biết
câu the and are this for with how what which when from that can your should into where some have
hỏi gì sao nào như thế giải thích nghĩa định là tìm muốn trình bày""".split())


def clean(value: str) -> str:
    return unicodedata.normalize("NFC", re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", value)).strip()


def fold(value: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", value.casefold().replace("đ", "d"))
                   if not unicodedata.combining(c))


def keywords(value):
    return [m.group() for m in WORD.finditer(value.casefold()) if m.group() not in COMMON and len(m.group()) > 1]


def segment(value: str) -> list[str]:
    passages = []
    block = ""
    for line in re.split(r"\n\s*\n|\f", clean(value)):
        for unit in re.split(r"(?<=[.!?;])\s+", " ".join(line.split())):
            if not unit:
                continue
            if block and len(block) + len(unit) > 850:
                passages.append(block)
                block = ""
            while len(unit) > 850:
                end = unit.rfind(" ", 0, 850)
                end = end if end > 0 else 850
                passages.append(unit[:end])
                unit = unit[end:].lstrip()
            block = (block + " " + unit).strip()
        if len(block) >= 220:
            passages.append(block)
            block = ""
    if block:
        passages.append(block)
    return passages


def exercises(passages):
    """One unambiguous fill-in per passage, favor repeated concept words."""
    freq = Counter(w for p in passages for w in keywords(p))
    used = set()
    for index, passage in enumerate(passages):
        candidates = []
        for sentence in re.split(r"(?<=[.!?;])\s+", passage):
            if not 25 <= len(sentence) <= 420 or len(sentence.split()) < 5:
                continue
            counts = Counter(w.casefold() for w in WORD.findall(sentence))
            for m in WORD.finditer(sentence):
                token = m.group()
                term = token.casefold()
                if term not in freq or counts[term] > 1 or not 3 <= len(term) <= 32:
                    continue
                score = (term not in used, token.isupper() or len(term) >= 5, min(freq[term], 8), len(term))
                candidates.append((score, sentence[:m.start()] + "____" + sentence[m.end():], token))
        if candidates:
            _, question, answer = max(candidates, key=lambda c: c[0])
            used.add(answer.casefold())
            yield {"position": index, "question": question, "answer": answer}


def references(passages, question):
    """Rank within a single source. Never substitute arbitrary passages on a miss."""
    wanted = {fold(t) for t in keywords(question)}
    if not wanted:
        return []
    scored = []
    for i, passage in enumerate(passages):
        terms = Counter(fold(t) for t in keywords(passage))
        matched = wanted.intersection(terms)
        if matched:
            scored.append((len(matched), sum(min(terms[t], 4) for t in matched), -i))
    return [-row[2] for row in sorted(scored, reverse=True)[:4]]


def highlights(passages):
    """Extract representative sentences from different sections without model calls."""
    count = min(len(passages), 5)
    sentences = [re.split(r"(?<=[.!?;])\s+", p) for p in passages]
    weights = Counter(t for p in passages for t in keywords(p))
    results = []
    for part in range(count):
        start, end = part * len(passages) // count, (part + 1) * len(passages) // count
        candidates = [(i, s) for i in range(start, end) for s in sentences[i] if 24 <= len(s) <= 380]
        if not candidates:
            continue
        def rank(row):
            terms = set(keywords(row[1]))
            return sum(min(weights[t], 6) for t in terms) / (1 + len(terms)) ** .7
        i, sentence = max(candidates, key=rank)
        results.append({"position": i, "quote": sentence})
    return results
