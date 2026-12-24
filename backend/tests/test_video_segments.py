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


def test_youtube_outline_is_not_a_caption_track():
    from types import SimpleNamespace
    from app.services.video_segments import lesson_captions

    lesson = SimpleNamespace(video_url="https://youtu.be/0sOvCWFmrtA", source_type="external",
                             duration=674, transcript="[00:00 - 05:00] Intro\n[28:01 - 45:00] Closing",
                             subtitle_srt=None)
    assert lesson_captions(lesson) == ("", "mismatch")
    lesson.duration = 7200
    assert lesson_captions(lesson) == ("", "notes")
    lesson.transcript = "[00:00 - 00:05] Hello"
    assert lesson_captions(lesson) == (lesson.transcript, "manual")
    lesson.subtitle_srt = "1\n00:00:00,000 --> 00:00:03,500\nSynced"
    assert lesson_captions(lesson) == ("[00:00–00:03] Synced", "track")
    lesson.duration = 1
    assert lesson_captions(lesson) == ("", "invalid")
    lesson.youtube_video_id = "bD05uGo_sVI"
    assert lesson_captions(lesson) == ("", "invalid")


def test_plain_lesson_still_has_reading_material():
    from types import SimpleNamespace
    from app.services.video_segments import lesson_captions

    lesson = SimpleNamespace(transcript="My course notes", subtitle_srt=None)
    assert lesson_captions(lesson) == ("My course notes", "text")


def test_summary_window_captures_wider_segment():
    transcript = "[05:00–05:15] Mở đầu về vấn đề.\n[06:30–06:45] Đánh giá tần suất.\n[07:05–07:12] Kết luận ví dụ."
    narrow = passage_at(transcript, 429)
    wide = passage_at(transcript, 429, window_seconds=180, max_chars=2800)
    assert narrow.text == "Đánh giá tần suất. Kết luận ví dụ."
    assert wide.text == "Mở đầu về vấn đề. Đánh giá tần suất. Kết luận ví dụ."
    assert wide.start == 300
