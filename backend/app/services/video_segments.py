"""Segment only timed lesson captions. Timings always come from the saved source."""
import re
from dataclasses import dataclass

from app.services.srt_service import SubtitleParseError, parse_srt, transcript_text

_TIME = r"(?:\d{1,2}:)?\d{1,2}:[0-5]\d"
_LINE = re.compile(rf"^\s*\[({_TIME})(?:\s*[–—-]\s*({_TIME}))?\]\s*(.+)$")


@dataclass(frozen=True)
class Segment:
    start: int
    end: int
    text: str


def seconds(value):
    total = 0
    for part in value.split(":"):
        total = total * 60 + int(part)
    return total


def cues(source):
    if not source:
        return []
    if "-->" in source and not source.lstrip().startswith("["):
        try:
            source = transcript_text(parse_srt(source))
        except SubtitleParseError:
            return []
    lines = []
    for line in source.splitlines():
        match = _LINE.match(line)
        if match and match[3].strip():
            start = seconds(match[1])
            end = seconds(match[2]) if match[2] else None
            if end is None or end >= start:
                lines.append((start, end, match[3].strip()))
    lines.sort(key=lambda item: item[0])
    return [Segment(start, end if end is not None else
                    (lines[i+1][0] if i+1 < len(lines) else start), body)
            for i, (start, end, body) in enumerate(lines)]


def passage_at(source, position):
    """Include the current line and a short lead-in. Never substitute a distant cue."""
    if position is None:
        return None
    rows = cues(source)
    current = next((i for i in reversed(range(len(rows)))
                    if rows[i].start <= position <= rows[i].end + 4), None)
    if current is None:
        return None
    item = rows[current]
    body = item.text[:1350]
    start = item.start
    for i in range(current-1, -1, -1):
        if item.start - rows[i].start > 35 or len(body) + len(rows[i].text) >= 1350:
            break
        start = rows[i].start
        body = rows[i].text + " " + body
    return Segment(start, item.end, body)


def review_windows(source):
    """Choose up to three non-overlapping passages, leaving time to resume playback."""
    rows = cues(source)
    if not rows:
        return []
    duration = rows[-1].end
    count = min(3, duration // 80 + 1)
    windows = []
    for step in range(1, count + 1):
        target = duration * step / (count + 0.45)
        candidates = [i for i, row in enumerate(rows)
                      if (windows[-1].end + 55 if windows else 20) <= row.end <= duration - 5
                      and row.end > row.start]
        if not candidates:
            break
        i = min(candidates, key=lambda n: abs(rows[n].end - target))
        end = rows[i].end
        start = rows[i].start
        body = rows[i].text[:850]
        while i > 0:
            prev = rows[i-1]
            if (end - prev.start > 60 or start - prev.end > 10
                    or len(prev.text) + len(body) >= 850
                    or (windows and prev.start < windows[-1].end)):
                break
            start = prev.start
            body = prev.text + " " + body
            i -= 1
        if len(body) >= 60:
            windows.append(Segment(start, end, body))
    return windows
