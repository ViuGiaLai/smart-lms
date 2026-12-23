from app.services.video_segments import passage_at, review_windows


def test_current_segment_and_boundaries():
    transcript = "[00:05–00:10] A\n[00:11–00:15] B\n[01:23–01:26] C"
    assert passage_at(transcript, 0) is None
    assert passage_at(transcript, 12).text == "A B"
    assert passage_at(transcript, 36) is None
    assert passage_at(transcript, 84).text == "C"
    assert passage_at("[01:02:01 - 01:02:30] Long", 3725).start == 3721
    assert passage_at("plain text", 12) is None
    assert passage_at("1\n00:00:01,000 --> 00:00:05,000\nHello", 3).text == "Hello"


def test_real_intervals_only():
    assert not review_windows("no timed captions")
    source = "\n".join(f"[{i:02}:00–{i:02}:40] " + (str(i)*90) for i in range(9))
    windows = review_windows(source)
    assert len(windows) == 3
    assert all(w.start % 60 == 0 and w.end == w.start + 40 for w in windows)
    assert all(a.end < b.start for a, b in zip(windows, windows[1:]))
    assert windows[-1].end < 520
