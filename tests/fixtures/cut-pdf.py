# /// script
# dependencies = ["pikepdf>=10"]
# ///
"""Cuts pages out of a tagged PDF into a small file with the same text, tags, and outline.

    uv run cut-pdf.py whole.pdf small.pdf 12 13 14

Pages are counted from 1. The operators that draw a page's text stay as they are. Left out are the programs of fonts, pictures, links, the names and dates of the file, and every tag and outline entry of another page. A table keeps the rows it has on other pages, without their text, and an outline entry keeps the entries above it, without the place they lead to.
"""

import sys

import pikepdf
from pikepdf import Array, Dictionary, Name


def cut(source: str, target: str, numbers: list[int]) -> None:
    pdf = pikepdf.open(source)
    root = pdf.Root
    kept = {pdf.pages[n - 1].obj.objgen: i for i, n in enumerate(numbers)}

    def as_list(value):
        if value is None:
            return []
        return list(value) if isinstance(value, Array) else [value]

    def on_kept_page(child, page) -> bool:
        if isinstance(child, int):
            return page is not None and page.objgen in kept
        own = child.get("/Pg", page)
        return child.get("/Type") == Name.MCR and own is not None and own.objgen in kept

    def prune(element, page, in_table: bool) -> bool:
        """Takes out what stands on other pages. Says whether anything is left."""
        page = element.get("/Pg", page)
        in_table = in_table or element.get("/S") == Name.Table
        left = []
        has_text = False
        for child in as_list(element.get("/K")):
            is_element = isinstance(child, Dictionary) and "/S" in child
            if is_element:
                has_own = prune(child, page, in_table)
                has_text = has_text or has_own
                if has_own or (in_table and child.S in ("/TR", "/TD", "/TH", "/THead", "/TBody")):
                    left.append(child)
            elif on_kept_page(child, page):
                has_text = True
                left.append(child)
        element.K = Array(left)
        if page is not None and page.objgen not in kept and "/Pg" in element:
            del element["/Pg"]
        for key in ("/ID", "/T", "/A" if element.S not in ("/TD", "/TH") else "/T"):
            if key in element:
                del element[key]
        return has_text

    if "/StructTreeRoot" in root:
        tree = root.StructTreeRoot
        tops = [each for each in as_list(tree.get("/K")) if prune(each, None, False)]
        tree.K = Array(tops)
        parents = pikepdf.NumberTree(tree.ParentTree)
        numbers_kept = Array()
        tagged = [page for page in (pdf.pages[n - 1].obj for n in numbers) if "/StructParents" in page]
        for page_at in sorted(int(page.StructParents) for page in tagged):
            numbers_kept.extend([page_at, parents[page_at]])
        tree.ParentTree = pdf.make_indirect(Dictionary(Nums=numbers_kept))
        for key in ("/IDTree", "/ClassMap", "/ParentTreeNextKey"):
            if key in tree:
                del tree[key]

    names = {}
    if "/Names" in root and "/Dests" in root.Names:
        names = pikepdf.NameTree(root.Names.Dests)
    used = {}

    def place(entry):
        dest = entry.get("/Dest")
        if dest is None and "/A" in entry and entry.A.get("/S") == Name.GoTo:
            dest = entry.A.D
        if isinstance(dest, pikepdf.String):
            named = names[str(dest)] if str(dest) in names else None
            array = named.D if isinstance(named, Dictionary) else named
            if array is not None and array[0].objgen in kept:
                used[str(dest)] = named
                return dest
            return None
        if isinstance(dest, Name):
            dest = root.Dests[str(dest)]
            dest = dest.D if isinstance(dest, Dictionary) else dest
        is_kept = isinstance(dest, Array) and isinstance(dest[0], Dictionary) and dest[0].objgen in kept
        return dest if is_kept else None

    def entries(parent):
        """The entries under one, without those that lead only to other pages."""
        made = []
        entry = parent.get("/First")
        while entry is not None:
            under = entries(entry)
            dest = place(entry)
            if dest is not None or under:
                item = pdf.make_indirect(Dictionary(Title=entry.Title))
                if dest is not None:
                    item.Dest = dest
                link(item, under)
                made.append(item)
            entry = entry.get("/Next")
        return made

    def link(parent, items) -> None:
        for i, item in enumerate(items):
            item.Parent = parent
            if i > 0:
                item.Prev = items[i - 1]
                items[i - 1].Next = item
        if items:
            parent.First, parent.Last, parent.Count = items[0], items[-1], len(items)

    outline = entries(root.Outlines) if "/Outlines" in root else []
    pages = [pdf.pages[n - 1].obj for n in numbers]

    for page in pages:
        for key in ("/Annots", "/Thumb", "/Metadata", "/PieceInfo", "/B", "/AA", "/Tabs", "/Group"):
            if key in page:
                del page[key]
    for key in list(root.keys()):
        if key not in ("/Type", "/Pages", "/StructTreeRoot", "/MarkInfo", "/Lang"):
            del root[key]
    if outline:
        top = pdf.make_indirect(Dictionary(Type=Name.Outlines))
        link(top, outline)
        root.Outlines = top
    if used:
        tree = pikepdf.NameTree.new(pdf)
        for name, dest in used.items():
            tree[name] = dest
        root.Names = Dictionary(Dests=tree.obj)
    for i in reversed(range(len(pdf.pages))):
        if i + 1 not in numbers:
            del pdf.pages[i]
    if "/Info" in pdf.trailer:
        del pdf.trailer["/Info"]

    for each in pdf.objects:
        if isinstance(each, pikepdf.Stream) and each.get("/Subtype") == Name.Image:
            each.write(b"\x00")
            for key in list(each.keys()):
                if key not in ("/Type", "/Subtype", "/Length"):
                    del each[key]
            each.Width, each.Height, each.BitsPerComponent, each.ColorSpace = 1, 1, 8, Name.DeviceGray
        elif isinstance(each, Dictionary):
            for key in ("/FontFile", "/FontFile2", "/FontFile3", "/CIDSet"):
                if key in each:
                    del each[key]
    pdf.remove_unreferenced_resources()
    pdf.save(
        target,
        compress_streams=True,
        recompress_flate=True,
        object_stream_mode=pikepdf.ObjectStreamMode.generate,
        deterministic_id=True,
    )


if __name__ == "__main__":
    cut(sys.argv[1], sys.argv[2], [int(n) for n in sys.argv[3:]])
