#!/usr/bin/env python3
"""Generate the synthetic PDF fixtures for P1-08 (no user files are read or written).

Requires PyMuPDF (fitz) and fontTools on macOS. Fixture PDFs are checked in; this
script documents/reproduces how they were made.

The target-look AQS 20-page PDF mirrors the design target paper typography at the
1280 frame scale: 420 x 634.3 pt page (renders to 464 x 700 CSS px at the 1280
viewport), Songti SC body/headings, Heiti SC sans header/footnote/footer, exact
target margins, type sizes, line heights, paragraph gaps and page 3/4 fixture text.
Page 3 splits the verified citation across multiple real PDF font resources.
`aqs-20-long.pdf` keeps the same top layout and adds more sections on a 420 x 1080
page so interaction tests (I-08/I-16) have genuine scroll range.
"""
from pathlib import Path
import copy
import fitz
from fontTools.ttLib import TTCollection, TTFont

HERE = Path(__file__).resolve().parent
SONGTI = "/System/Library/Fonts/Supplemental/Songti.ttc"
HEITI = "/System/Library/Fonts/STHeiti Medium.ttc"
SERIES = "深入理解 JVM · 第 3 章"
QUOTE = "AQS 用状态位和等待队列实现独占与共享同步器。"
BEFORE = "原文："
UNMATCHED = "这一段说明线程在争用时需要进入等待队列，但当前文件没有找到与卡片完全对应的句子。"

# Target paper metrics (CSS px relative to the 464.1875 x 700 sheet border box at 1280).
REF_INNER_W = 462.195  # canvas CSS width inside the 1px paper border at 1280
PAGE_W = 420.0
SCALE = REF_INNER_W / PAGE_W
PAGE_H = round(698.0 / SCALE, 2)  # 698 CSS inner height -> 700 CSS sheet outer height (border 1px each)
CONTENT_LEFT = 24.2031
CONTENT_WIDTH = 415.78125
BODY_TOP = 71.0
BODY_GAP = 13.0
# type scale (CSS px)
H3_FS, H3_LH = 22.0, 29.48
P_FS, P_LH = 14.0, 25.48
H4_FS, H4_LH, H4_MT = 16.0, 23.2, 6.0
FOOT_FS, FOOT_LH = 12.0, 19.2
HEAD_TOP, HEAD_LH, HEAD_FS, HEAD_PAD = 25.0, 18.0, 12.0, 9.0
FOOTER_TOP, FOOTER_LH, FOOTER_FS = 658.0, 12.0, 12.0

INK = (21 / 255, 24 / 255, 38 / 255)
MUTE = (91 / 255, 97 / 255, 128 / 255)
LINE = (226 / 255, 228 / 255, 238 / 255)

PAGES = {
    1: {"title": "并发基础：概念与实践", "lead": "本章把并发问题拆成状态、线程之间的可见性，以及发生竞争时的等待顺序。", "heading": "先看并发基础的边界", "first": "始终先明确共享对象是谁、哪些操作需要互斥，再决定使用什么并发工具。不要把降低竞争和消除竞争当成一回事。", "second": "修改策略前，先用小规模并发测试验证边界；收集输入顺序、线程状态和出现偏差时的上下文。", "moreTitle": "练习与核对", "more": "用两个线程构造最小例子，分别记录进入临界区、等待和退出的顺序，再用记录解释观察到的行为。", "footnote": "深入理解 JVM · Java 并发示例"},
    2: {"title": "状态与可见性", "lead": "并发错误不总来自同一时刻的写操作，也可能来自线程没有观察到另一个线程已经做过的更新。", "heading": "先区分两个问题", "first": "原子性回答一个动作是否作为整体完成；可见性回答写入后，其他线程何时可以读取新的值。", "second": "如果多个步骤共同维护不变量，仅把其中一个字段声明为 volatile 通常不够。", "moreTitle": "用最小实验验证", "more": "分别检查线程何时获得锁、共享状态的读写是否发生在锁保护范围内，以及退出时是否正确发布新值。", "footnote": "深入理解 JVM · Java 并发示例"},
    3: {"title": "3.1 抽象队列同步器", "lead": "当多个线程竞争同一个同步资源时，需要同时记录资源的状态和线程的等待顺序。", "heading": "状态与等待顺序", "first": "AQS 将同步过程拆成两个部分：子类定义状态的获取与释放，框架负责把暂时拿不到资源的线程排队。", "second": "独占模式一次只允许一个线程持有资源；共享模式下，只有在状态满足条件时，多个线程才可以同时通过。", "moreTitle": "获取失败后做什么？", "more": "线程获取失败后进入等待队列，在合适的时机挂起。释放资源时唤醒后继线程，由后继重新尝试获取。", "footnote": "对照：同步器只负责协作；具体条件由子类定义。", "unmatched": UNMATCHED},
    4: {"title": "3.2 线程池的工作流程", "lead": "线程池把提交任务和创建线程分开，避免每收到一个任务就临时启动一个线程。", "heading": "线程、队列和拒绝策略", "first": "核心线程优先承担工作；核心线程忙碌后，任务进入工作队列。队列满了，线程数还没到上限时才追加工作线程。", "second": "核心线程、队列和最大线程共同决定任务何时执行或拒绝。选择参数时要把任务类型、延迟和资源峰值一起考虑。", "moreTitle": "别只看线程数", "more": "对于突发流量，队列容量直接影响等待时间。可以先测正常吞吐，再用小幅度压力模拟业务高峰。", "footnote": "深入理解 JVM · Java 并发示例"},
}
TITLES = {
    5: "volatile：概念与实践", 6: "监视器锁：概念与实践", 7: "CAS 与原子操作：概念与实践",
    8: "线程局部变量：概念与实践", 9: "并发容器：概念与实践", 10: "组合异步任务：概念与实践",
    11: "锁升级：概念与实践", 12: "死锁：概念与实践", 13: "Java 内存模型：概念与实践",
    14: "调度与等待：概念与实践", 15: "资源边界：概念与实践", 16: "公平与吞吐：概念与实践",
    17: "并发测试：概念与实践", 18: "性能排查：概念与实践", 19: "实践检查：概念与实践",
    20: "章节回顾：概念与实践",
}


def default_page_text(n):
    if n in PAGES:
        return copy.deepcopy(PAGES[n])
    base = copy.deepcopy(PAGES[2])
    base["title"] = TITLES.get(n, f"第 {n} 节")
    base["heading"] = f"先看{base['title'].split('：')[0]}的边界"
    base["footnote"] = "深入理解 JVM · Java 并发示例"
    return base


LONG_EXTRAS = [
    ("共享模式与独占模式", "共享模式下，状态的高位记录共享线程数，低位记录独占标记。获取共享资源的线程在状态允许时会同时通过。"),
    ("等待队列的维护", "等待队列中的节点保存前驱与后继指针；取消等待时需要同时修正两侧链接，避免队列断裂或丢失唤醒。"),
    ("释放与唤醒", "释放同步状态后，如果存在后继节点，就把队首节点唤醒，让它重新尝试获取；否则只需更新状态即可。"),
    ("条件与中断", "可中断获取在进入等待队列之后才响应中断，因此中断的线程需要被移出队列并重新检查获取条件。"),
    ("队列与容量", "工作队列的容量决定任务等待的形态：有界队列可以限制积压，无界队列则把压力留给了内存。"),
    ("拒绝策略", "当队列已满且线程数达到上限时，拒绝策略决定是抛出异常、调用者执行还是丢弃任务。"),
]


def make_fonts(tmp: Path):
    song = TTCollection(SONGTI)
    base = tmp / "songti-regular.ttf"
    song.fonts[6].save(base)
    bold = tmp / "songti-bold.ttf"
    song.fonts[1].save(bold)
    heiti_col = TTCollection(HEITI)
    heiti = tmp / "heiti-medium.ttf"
    heiti_col.fonts[1].save(heiti)
    clones = []
    for idx, name in enumerate(["ShixiQuoteA", "ShixiQuoteB"]):
        font = TTFont(base)
        for rec in font["name"].names:
            if rec.nameID in (1, 4, 16):
                rec.string = name.encode(rec.getEncoding())
            elif rec.nameID in (3, 6, 17):
                rec.string = f"{name}-{rec.nameID}".encode(rec.getEncoding())
        path = tmp / f"{name}.ttf"
        font.save(path)
        clones.append(path)
    return {"song": base, "bold": bold, "heiti": heiti, "qa": clones[0], "qb": clones[1]}


NO_START = set("。，、；：？！）》」』】…·.,;:!?%)]")
NO_END = set("（《「『【([")


def wrap(text: str, font: fitz.Font, size: float, width: float) -> list[str]:
    lines, cur = [], ""
    for ch in text:
        if ch == "\n":
            lines.append(cur); cur = ""; continue
        if cur and font.text_length(cur + ch, fontsize=size) > width:
            if ch in NO_START:
                cur += ch
            else:
                # do not leave an opening punctuation alone at the end of a line
                if cur[-1] in NO_END and len(cur) > 1:
                    lines.append(cur[:-1]); cur = cur[-1] + ch
                else:
                    lines.append(cur); cur = ch
        else:
            cur += ch
    if cur:
        lines.append(cur)
    return lines


def baseline_css(line_top: float, line_height: float, font: fitz.Font, size: float) -> float:
    ascent = font.ascender
    descent = -font.descender
    natural = (ascent + descent) * size
    half = (line_height - natural) / 2
    return line_top + half + ascent * size


def register_fonts(page, font_paths, names):
    for name in names:
        page.insert_font(fontname=name, fontfile=str(font_paths[name]))


def pt_x(css_x: float) -> float:
    return (css_x - 1.0) / SCALE


def pt_y(css_y: float) -> float:
    return (css_y - 1.0) / SCALE


def pt_len(css_len: float) -> float:
    return css_len / SCALE


def draw_text(page, text, css_x, line_top, lh, fs, fontname, font_obj, color=INK):
    baseline = baseline_css(line_top, lh, font_obj, fs)
    page.insert_text((pt_x(css_x), pt_y(baseline)), text, fontname=fontname, fontsize=pt_len(fs), color=color)


def draw_lines(page, lines, css_x, line_top, lh, fs, fontname, font_obj, color=INK):
    y = line_top
    for line in lines:
        draw_text(page, line, css_x, y, lh, fs, fontname, font_obj, color)
        y += lh
    return y


def draw_page_furniture(page, number, font_paths, sans_font, song_font, page_h=PAGE_H):
    register_fonts(page, font_paths, ["heiti"])
    # header
    draw_text(page, SERIES, CONTENT_LEFT, HEAD_TOP, HEAD_LH, HEAD_FS, "heiti", sans_font, MUTE)
    page_label = f"第 {number} 页"
    label_w = sans_font.text_length(page_label, fontsize=HEAD_FS)
    draw_text(page, page_label, CONTENT_LEFT + CONTENT_WIDTH - label_w, HEAD_TOP, HEAD_LH, HEAD_FS, "heiti", sans_font, MUTE)
    # header bottom border (1 CSS px)
    border_y = HEAD_TOP + HEAD_LH + HEAD_PAD
    page.draw_line((pt_x(CONTENT_LEFT), pt_y(border_y)), (pt_x(CONTENT_LEFT + CONTENT_WIDTH), pt_y(border_y)), color=LINE, width=pt_len(1.0))
    # footer (anchored to the bottom of the sheet, matching the target 698 CSS px inner height)
    footer_top = (page_h * SCALE + 1.0) - (698.0 - FOOTER_TOP)
    page.draw_line(
        (pt_x(CONTENT_LEFT), pt_y(footer_top)),
        (pt_x(CONTENT_LEFT + CONTENT_WIDTH), pt_y(footer_top)),
        color=LINE, width=pt_len(1.0),
    )
    footer_text = str(number)
    footer_w = sans_font.text_length(footer_text, fontsize=FOOTER_FS)
    footer_line_top = footer_top + 1.0 + 11.0
    draw_text(page, footer_text, CONTENT_LEFT + (CONTENT_WIDTH - footer_w) / 2, footer_line_top, FOOTER_LH, FOOTER_FS, "heiti", sans_font, MUTE)


def draw_body(page, data, font_paths, fonts, page_number, quote_mode=None, extras=None, page_h=PAGE_H):
    # register all body fonts on this page
    needed = ["song", "bold", "heiti"]
    if quote_mode == "split":
        needed += ["qa", "qb"]
    register_fonts(page, font_paths, needed)
    song, bold, heiti = fonts["song"], fonts["bold"], fonts["heiti"]
    y = BODY_TOP
    first = True
    items = [("h3", data["title"]), ("p", data["lead"]), ("h4", data["heading"]), ("p", data["first"])]
    if quote_mode == "split":
        items.append(("quote", None))
    elif quote_mode == "unmatched":
        items.append(("p", data.get("unmatched", UNMATCHED)))
    items += [("p", data["second"]), ("h4", data["moreTitle"]), ("p", data["more"])]
    if extras:
        for heading, paragraph in extras:
            items.append(("h4", heading))
            items.append(("p", paragraph))
    items.append(("footnote", data["footnote"]))
    for kind, text in items:
        if not first:
            y += BODY_GAP
        first = False
        if kind == "h3":
            lines = wrap(text, bold, H3_FS, CONTENT_WIDTH)
            y = draw_lines(page, lines, CONTENT_LEFT, y, H3_LH, H3_FS, "bold", bold)
        elif kind == "h4":
            y += H4_MT
            lines = wrap(text, bold, H4_FS, CONTENT_WIDTH)
            y = draw_lines(page, lines, CONTENT_LEFT, y, H4_LH, H4_FS, "bold", bold)
        elif kind == "p":
            lines = wrap(text, song, P_FS, CONTENT_WIDTH)
            y = draw_lines(page, lines, CONTENT_LEFT, y, P_LH, P_FS, "song", song)
        elif kind == "footnote":
            lines = wrap(text, heiti, FOOT_FS, CONTENT_WIDTH)
            y = draw_lines(page, lines, CONTENT_LEFT, y, FOOT_LH, FOOT_FS, "heiti", heiti, MUTE)
        elif kind == "quote":
            # "原文：" regular + three real runs with alternating identical-metric font resources
            x = CONTENT_LEFT
            base_top = y
            for chunk, fname, fobj in [
                (BEFORE, "song", song),
                ("AQS 用状态位和", "qa", fonts["qa"]),
                ("等待队列实现", "qb", fonts["qb"]),
                ("独占与共享同步器。", "qa", fonts["qa"]),
            ]:
                draw_text(page, chunk, x, base_top, P_LH, P_FS, fname, fobj)
                x += fobj.text_length(chunk, fontsize=P_FS)
            y += P_LH
    return y


def new_target_doc(font_paths, fonts):
    doc = fitz.open()
    for n in range(1, 21):
        page = doc.new_page(width=PAGE_W, height=PAGE_H)
        draw_page_furniture(page, n, font_paths, fonts["heiti"], fonts["song"])
        data = default_page_text(n)
        quote_mode = "split" if n == 3 else None
        if n == 3:
            data["second"] = PAGES[3]["second"]
        draw_body(page, data, font_paths, fonts, n, quote_mode=quote_mode)
    return doc


def save_subset(doc, name):
    doc.set_metadata({})
    doc.subset_fonts(verbose=False)
    doc.save(HERE / name, garbage=3, deflate=True, clean=True)
    doc.close()


def make_aqs20(tmp):
    fp = make_fonts(tmp)
    fonts = {k: fitz.Font(fontfile=str(v)) for k, v in fp.items()}
    # base quoted fixture
    doc = new_target_doc(fp, fonts)
    save_subset(doc, "aqs-20.pdf")
    # noquote fixture: page 3 shows the unmatched sentence in place of the quote paragraph
    doc = fitz.open()
    for n in range(1, 21):
        page = doc.new_page(width=PAGE_W, height=PAGE_H)
        draw_page_furniture(page, n, fp, fonts["heiti"], fonts["song"])
        data = default_page_text(n)
        mode = "unmatched" if n == 3 else None
        draw_body(page, data, fp, fonts, n, quote_mode=mode)
    save_subset(doc, "aqs-20-noquote.pdf")
    # page-1 quote fixture: same target layout, quote paragraph on page 1
    doc = fitz.open()
    for n in range(1, 21):
        page = doc.new_page(width=PAGE_W, height=PAGE_H)
        draw_page_furniture(page, n, fp, fonts["heiti"], fonts["song"])
        data = default_page_text(n)
        draw_body(page, data, fp, fonts, n, quote_mode="split" if n == 1 else None)
    save_subset(doc, "aqs-20-page1.pdf")
    # long-page variant for interaction tests needing genuine scroll range
    long_h = 1080.0
    doc = fitz.open()
    for n in range(1, 21):
        page = doc.new_page(width=PAGE_W, height=long_h)
        draw_page_furniture(page, n, fp, fonts["heiti"], fonts["song"], page_h=long_h)
        data = default_page_text(n)
        extras = LONG_EXTRAS[:4] if n == 3 else (LONG_EXTRAS[4:6] if n == 4 else LONG_EXTRAS[:3])
        draw_body(page, data, fp, fonts, n, quote_mode="split" if n == 3 else None, extras=extras, page_h=long_h)
    save_subset(doc, "aqs-20-long.pdf")
    # no-text visual fixture (same page box, no text layer)
    doc = fitz.open()
    for n in range(1, 21):
        page = doc.new_page(width=PAGE_W, height=PAGE_H)
        page.draw_rect(fitz.Rect(24, 24, 396, 610), color=(0.9, 0.91, 0.94), fill=(0.985, 0.985, 0.99))
        page.draw_rect(fitz.Rect(60, 120, 360, 360), color=(0.85, 0.86, 0.9))
    doc.set_metadata({})
    doc.save(HERE / "aqs-20-notext.pdf", garbage=3, deflate=True)
    doc.close()
    # single page target-look fixture with quote
    doc = fitz.open()
    page = doc.new_page(width=PAGE_W, height=PAGE_H)
    draw_page_furniture(page, 1, fp, fonts["heiti"], fonts["song"])
    data = default_page_text(3)
    draw_body(page, data, fp, fonts, 1, quote_mode="split")
    save_subset(doc, "single-page.pdf")


def make_300(tmp):
    fp = make_fonts(tmp)
    fonts = {k: fitz.Font(fontfile=str(v)) for k, v in fp.items()}
    doc = fitz.open()
    for n in range(1, 301):
        page = doc.new_page(width=PAGE_W, height=PAGE_H)
        draw_page_furniture(page, n, fp, fonts["heiti"], fonts["song"])
        if n <= 20:
            data = default_page_text(n)
        else:
            data = {
                "title": f"第 {n} 节", "lead": "合成三百页文档的后续页面。", "heading": "内容",
                "first": "这一页用于验证三百页文档的页码边界与布局。",
                "second": "每页内容互相独立。", "moreTitle": "练习", "more": "无。", "footnote": "深入理解 JVM · Java 并发示例",
            }
        draw_body(page, data, fp, fonts, n, quote_mode="split" if n == 3 else None)
    save_subset(doc, "aqs-300.pdf")


def make_builtin_cmap(tmp):
    doc = fitz.open()
    for n in range(1, 21):
        page = doc.new_page(width=420, height=630)
        page.insert_text((36, 60), f"第 {n} 页 · 内置 CMap 字体", fontname="china-s", fontsize=12)
        if n == 3:
            page.insert_text((36, 110), "3.1 抽象队列同步器", fontname="china-s", fontsize=18)
            page.insert_text((36, 160), f"{BEFORE}{QUOTE}", fontname="china-s", fontsize=12)
        else:
            page.insert_text((36, 110), f"第 {n} 节内容", fontname="china-s", fontsize=14)
    doc.set_metadata({})
    doc.save(HERE / "aqs-20-builtin.pdf", garbage=3, deflate=True)
    doc.close()


def make_small(tmp):
    fonts = make_fonts(tmp)
    song = fitz.Font(fontfile=str(fonts["song"]))
    for name, lines in {
        "ambiguous.pdf": ["目标句。", "目标句。"],
    }.items():
        doc = fitz.open(); page = doc.new_page(width=420, height=630)
        page.insert_font(fontname="songa", fontfile=str(fonts["song"]))
        y = 80
        for line in lines:
            page.insert_text((36, y), line, fontname="songa", fontsize=13); y += 32
        doc.set_metadata({}); doc.subset_fonts(verbose=False); doc.save(HERE / name, garbage=3, deflate=True, clean=True); doc.close()
    for name, lines in {
        "context-resolve.pdf": ["前文甲。目标句。后文乙。", "前文丙。目标句。后文丁。"],
        "opposing-context.pdf": ["前文甲。目标句。后文乙。", "前文丙。目标句。前文甲。"],
    }.items():
        doc = fitz.open(); page = doc.new_page(width=420, height=630)
        page.insert_font(fontname="songa", fontfile=str(fonts["song"]))
        page.insert_text((36, 100), lines[0], fontname="songa", fontsize=13)
        page.insert_text((36, 150), lines[1], fontname="songa", fontsize=13)
        doc.set_metadata({}); doc.subset_fonts(verbose=False); doc.save(HERE / name, garbage=3, deflate=True, clean=True); doc.close()
    # combining mark split across two real runs (Cafe + U+0301)
    doc = fitz.open(); page = doc.new_page(width=420, height=630)
    page.insert_font(fontname="songa", fontfile=str(fonts["song"]))
    page.insert_font(fontname="songb", fontfile=str(fonts["qa"]))
    y = 72
    for key, size, leading in [("title", 17, 24), ("lead", 12, 20), ("heading", 14, 22), ("first", 11.5, 19)]:
        page.insert_text((36, y), {"title": "组合字符", "lead": "跨 run 组合字符。", "heading": "", "first": ""}[key], fontname="songa", fontsize=size)
        y += leading
    page.insert_text((36, y), "Cafe", fontname="songb", fontsize=14)
    w = fitz.Font(fontfile=str(fonts["song"])).text_length("Cafe", fontsize=14)
    page.insert_text((36 + w, y), "\u0301", fontname="songa", fontsize=14)
    doc.set_metadata({}); doc.subset_fonts(verbose=False); doc.save(HERE / "combining.pdf", garbage=3, deflate=True, clean=True); doc.close()
    # encrypted copy of single-page
    doc = fitz.open(HERE / "single-page.pdf")
    doc.save(HERE / "encrypted.pdf", encryption=fitz.PDF_ENCRYPT_AES_256, owner_pw="shixi-owner", user_pw="shixi-user")
    doc.close()
    (HERE / "corrupt.pdf").write_bytes(b"%PDF-1.7\nthis is not a valid pdf body\n%%EOF\n")


def main():
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        make_aqs20(tmp)
        make_300(tmp)
        make_builtin_cmap(tmp)
        make_small(tmp)
    print("generated fixtures in", HERE, "PAGE_H=", PAGE_H, "SCALE=", SCALE)


if __name__ == "__main__":
    main()
