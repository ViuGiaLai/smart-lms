from app.services.lesson_excerpt import find_excerpt


def test_excerpt_matches_only_supplied_passages():
    source = "Trung vị của dãy tăng có số phần tử lẻ là phần tử ở giữa."
    assert find_excerpt("Trung vi la gi?", None, source) == source
    assert not find_excerpt("Hệ điều hành hoạt động thế nào?", None, source)
    assert not find_excerpt("Tóm tắt", "", None)


def test_excerpt_bounds():
    text = "\n".join(f"Ghi chú của bài {i}" for i in range(10))
    assert find_excerpt("Tóm tắt bài", text, "").splitlines() == text.splitlines()[:3]


def test_text_and_subtitles_keep_late_matches_without_repeated_cues():
    end = "Dùng groupby để phân nhóm dữ liệu."
    text = "Nội dung mở đầu " * 700 + end
    result = find_excerpt("groupby là gì", text, None)
    assert end in result and len(result) <= 460
    captions = f"1\n00:00:01,000 --> 00:00:03,000\n{end}\n{end}"
    assert find_excerpt("Tóm tắt bài", None, captions) == end
