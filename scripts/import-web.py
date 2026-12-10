"""Build the chapter data from eBible.org's eng-web_usfx.zip."""
import json
from pathlib import Path
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
BOOKS = """GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB
PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL
MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS
1PE 2PE 1JN 2JN 3JN JUD REV""".split()


def read_book(book):
    chapters = {}
    chapter = None
    verse = None
    words = []
    notes = []
    new_paragraph = False
    paragraph = False

    def visit(node):
        nonlocal chapter, verse, new_paragraph, paragraph
        tag = node.tag
        if tag == "f" and verse is not None:
            notes.append(" ".join("".join(
                "".join(part.itertext()) for part in node if part.tag != "fr"
            ).split()))
        if tag in {"f", "x", "fig", "va", "vp"}:
            return
        if tag == "p" and node.get("style") in {"p", "m", "pi", "pi1", "q1"}:
            new_paragraph = True
        if tag == "c":
            chapter = chapters[node.attrib["id"]] = []
        elif tag == "v":
            if verse is not None:
                raise ValueError(f"Verse {verse} did not end in {book.attrib['id']}")
            verse = node.attrib["id"]
            paragraph = new_paragraph
            new_paragraph = False
        elif tag == "ve":
            if verse is not None:
                text = " ".join("".join(words).split())
                entry = [verse, text, paragraph]
                if not text and notes:
                    entry.append(" ".join(notes))
                chapter.append(entry)
                notes.clear()
                words.clear()
                verse = None
        if verse is not None and node.text:
            words.append(node.text)
        for child in node:
            visit(child)
            if verse is not None and child.tail:
                words.append(child.tail)

    visit(book)
    if verse is not None or not chapters or any(not verses for verses in chapters.values()):
        raise ValueError(f"Incomplete book {book.attrib['id']}")
    return chapters


with ZipFile(sys.argv[1]) as source:
    xml = ElementTree.fromstring(source.read("eng-web_usfx.xml"))

directory = ROOT / "bible"
directory.mkdir(exist_ok=True)
books = {book.attrib["id"]: book for book in xml.findall("book")}
for code in BOOKS:
    text = read_book(books[code])
    (directory / f"{code}.json").write_text(
        json.dumps(text, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )

