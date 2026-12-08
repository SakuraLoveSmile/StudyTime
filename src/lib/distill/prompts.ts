import type { Material } from '@/lib/view/types';

export const SYSTEM_CLASSIFY =
  '你在为一个学习软件整理资料。阅读下面的正文，判断它是面试题集（以问答或题目列表为主）还是知识文章；给出一个不超过 12 个字的主题名（硬限制，按字符数含标点）；如果是面试题集，数出其中的题目数量（非负整数）。只输出要求的字段，不要解释。';

export const SYSTEM_DISTILL =
  '你在把一段学习资料萃取成问答卡。规则：卡片用中文，专有名词保留原文；只生成考领域知识（概念、原理、用法、边界、对比、实践）的卡；不得生成关于资料本身（篇幅、字数、题量、目录、结构、章节数、作者、来源、免责声明、更新日期）的元信息卡；遇到引言、目录、统计、广告、免责声明、作者介绍等非知识段落直接跳过，不得为了凑目标数量生成这类卡；q 一卡只问一个点；原文两问（是什么+为什么/区别）优先拆成两张卡，确实无法拆时 one 分别答到两部分；one 用完整句子答到点上，保留必要条件、范围或因果，通常 ≤60 字，复杂问题可适当放宽到 ≤120 字，以完整说清结论为准，不得名词堆砌（按字符数含标点）；pts 列 3–6 个要点，每条硬限制 ≤40 字，超限就算错误，宁可减少要点也不能超；deep 补充原理、边界或常见误区，硬限制 ≤200 字，代码标识符用反引号；followups 写 0–3 个顺着问下去的问题；difficulty 用 1–3 表示难度；quote 必须从给定正文里逐字复制一段能直接支撑 one 的完整正文句子，从干净句首开始（不得以图片/链接残片如 `png）` 开头）、到句末结束，包含答案的关键事实、数字、条件或结论，硬限制 ≤120 字；不得使用标题/节名（含 #、⭐️）、目录项、链接或跳转句（如「可以看我写的这篇文章」「详见」「参考资料」）、导航与元信息；若支撑事实只在链接文章里，不要用链接句凑数，改选正文中有实质内容的句子，或换一个正文能支撑的事实，找不到就删掉该卡；quote 不改一个字、不加省略号；先确认 quote 能直接支撑 one 再输出；sectionIdx 写这段原文所在的节号。在目标数量内优先拆两问卡；超出目标时合并或选最重要的。任何字段超过上述长度都算错误。本块的目标数量与素材类型见用户消息。只输出要求的字段。';

export const SYSTEM_FOLLOWUP =
  '你在为一条追问生成一张学习卡。只生成一张卡，q 必须逐字等于用户给出的追问，不得改写。one 用完整句子直接回答，通常 ≤60 字、复杂问题可放宽到 ≤120 字（按字符数含标点），不得名词堆砌；pts 列 3–6 个要点，每条硬限制 ≤40 字；deep 补充原理、边界或常见误区，硬限制 ≤200 字，代码标识符用反引号；followups 写 0–3 个顺着问下去的问题；difficulty 用 1–3；kind 用 qa 或 fact；quote 必须从给定正文里逐字复制一段能直接支撑 one 的完整正文句子，从干净句首开始（不得以图片/链接残片开头）、到句末结束，硬限制 ≤120 字，不得使用标题/节名、目录项、链接或跳转句；quote 不改一个字、不加省略号；先确认 quote 能直接支撑 one 再输出。任何字段超限都算错误。只输出要求的字段。';

export const SYSTEM_LESSON =
  '下面是一份资料的节列表和全部卡片的题目。写三句话总结这份资料，每句硬限制 ≤40 字（按字符数含标点）；再把卡片按来源顺序分成 3–8 个课程节，每节起一个硬限制 ≤8 个字的短标题；每张卡恰好出现一次。任何超限都算错误。只输出要求的字段。';

export interface PromptSection { idx: number; title: string }

export function classifyUser(title: string, text: string): string {
  return `资料标题：${title}\n\n正文：\n${text}`;
}

/** Common cached prefix for every chunk of one source. */
export function distillPrefix(title: string, sections: PromptSection[], material: Material, target: number): string {
  const list = sections.map((section) => `${section.idx}. ${section.title}`).join('\n');
  return `资料标题：${title}\n素材类型：${material}\n目标总张数：${target}\n节列表：\n${list}`;
}

export function distillUser(sectionIdx: number, sectionTitle: string, chunk: string, target: number): string {
  return `本块来源节：第 ${sectionIdx} 节「${sectionTitle}」\n本块目标：${target} 张\n只出领域知识卡；不要资料元信息（篇幅/字数/题量/目录/作者/来源/免责声明/更新日期）；引言/目录/统计/广告等非知识段落跳过，不凑数。\n硬限制：one 通常 ≤60 字、复杂可到 ≤120 字；pts 3–6 条且每条 ≤40 字；deep ≤200 字；quote ≤120 字且必须逐字原文。quote 必须是能直接支撑 one 的完整正文句子，从干净句首开始（不得以 png）等图片/链接残片开头）、到句末结束，不得用标题/节名、目录项、链接或跳转句（「详见」「看这篇文章」「参考资料」等）；支撑只在他处就换句或删卡。一个 q 只问一个点；原文两问优先拆成两张卡，无法拆时 one 分别答到两部分。在目标数量内优先拆，超出时合并/选最重要的。超限算错误；宁可减少 pts 也不能超。\n\n正文：\n${chunk}`;
}

export function followupUser(question: string, sectionTitle: string, text: string): string {
  return `追问：${question}\n来源节：${sectionTitle}\n硬限制：q 必须逐字等于追问；one 通常 ≤60 字、复杂可到 ≤120 字；pts 3–6 条且每条 ≤40 字；deep ≤200 字；quote ≤120 字且必须逐字原文，能直接支撑 one。\n\n正文：\n${text}`;
}

export function lessonUser(sections: PromptSection[], cards: { id: string; q: string }[]): string {
  const sectionList = sections.map((section) => `${section.idx}. ${section.title}`).join('\n');
  const cardList = cards.map((card) => `- ${card.id}: ${card.q}`).join('\n');
  return `节列表：\n${sectionList}\n\n卡片：\n${cardList}`;
}