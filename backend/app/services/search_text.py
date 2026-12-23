"""Vietnamese keyword matching without requiring a database extension."""
from sqlalchemy import func

_GROUPS = ("aàáảãạăằắẳẵặâầấẩẫậ", "eèéẻẽẹêềếểễệ", "iìíỉĩị", "oòóỏõọôồốổỗộơờớởỡợ",
           "uùúủũụưừứửữự", "yỳýỷỹỵ", "dđ")
_SOURCE = "".join(_GROUPS)
_TARGET = "".join(group[0] * len(group) for group in _GROUPS)
_FOLD = str.maketrans(_SOURCE, _TARGET)

def fold_query(value: str) -> str:
    return value.lower().translate(_FOLD)


def folding_params():
    return {"letters": _SOURCE + _SOURCE.upper(), "plain": _TARGET * 2}


def folded_column(column):
    params = folding_params()
    return func.lower(func.translate(column, params["letters"], params["plain"]))


def matches_text(column, query: str):
    return folded_column(column).contains(fold_query(query), autoescape=True)
