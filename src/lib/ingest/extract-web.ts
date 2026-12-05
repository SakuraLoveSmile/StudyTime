import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import TurndownService from 'turndown';
import { IngestError, thinFailure } from './errors';
import { nonWhitespaceChars, webOrigin } from './normalize';
import { splitByHeadings, splitNumberedSections, type ExtractedSource } from './sections';

/** 正文少于 200 个非空白字符判 thin（SPEC §5.9）。 */
export const MIN_SOURCE_CHARS = 200;

function markdownOf(html: string): string {
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', hr: '---' });
  return turndown.turndown(html).trim();
}

/** 先还原代码文本，防止高亮器的 comment 类被当成网页评论删除。 */
function normalizeCodeBlocks(doc: Document) {
  for (const pre of doc.querySelectorAll('pre')) {
    const code = pre.querySelector('code') ?? doc.createElement('code');
    for (const br of pre.querySelectorAll('br')) br.replaceWith(doc.createTextNode('\n'));
    for (const control of pre.querySelectorAll('script,style,template,button')) control.remove();
    code.textContent = pre.textContent;
    pre.replaceChildren(code);
  }
}

/** 把图标与徽章之间的文章标题和简介独立出来，避免它们随整个图片区被剔除。 */
function separateArticleLead(doc: Document) {
  for (const banner of doc.querySelectorAll('article > div[align="center"]:first-child')) {
    if (!banner.querySelector('a img')) continue;
    let block: Element | null = banner.querySelector(':scope > h1, :scope > div:has(> h1)');
    while (block && (block.matches('h1,h2,h3,p') || block.querySelector('h1,h2,h3'))) {
      if (block.querySelector('img') || !block.textContent.trim()) break;
      const next = block.nextElementSibling;
      banner.before(block);
      block = next;
    }
  }
}

const pageChrome = 'nav, aside, footer, [role="navigation"], [role="complementary"], [role="dialog"], [role="menu"]';

/** 折叠区用标题参与正文选择，再在入选的位置还原标题、说明与代码。 */
function preserveDisclosures(doc: Document) {
  const contents = new Map<string, Element[]>();
  for (const panel of doc.querySelectorAll('[role="region"][aria-labelledby]')) {
    const heading = panel.previousElementSibling;
    const trigger = heading?.querySelector('button[aria-expanded="false"]');
    if (!heading?.matches('h1,h2,h3,h4,h5,h6') || !trigger?.id ||
        panel.getAttribute('aria-labelledby') !== trigger.id) continue;
    const wrapper = heading.parentElement!;
    if (!wrapper.closest('main, article, [role="main"]') ||
        wrapper.closest(pageChrome + ', [hidden], [aria-hidden="true"]')) continue;

    for (const icon of trigger.querySelectorAll('[aria-hidden="true"], svg')) icon.remove();
    const title = doc.createElement(heading.localName);
    title.textContent = trigger.textContent.trim();
    const marker = doc.createElement('p');
    marker.id = crypto.randomUUID();
    marker.textContent = title.textContent;

    // 只展开标题控制的内容。代码中的省略号和空白同样属于原文。
    for (const noise of panel.querySelectorAll(pageChrome +
      ', script, style, template, noscript, button, [role="tablist"], [hidden], [aria-hidden="true"]')) {
      if (!noise.closest('pre')) noise.remove();
    }
    contents.set(marker.id, [title, panel]);
    heading.replaceWith(marker);
    panel.remove();
    // 独立折叠项的布局类名可能含 header，Readability 会连标题一起剔除。
    if (wrapper.matches('div') && wrapper.childElementCount === 1) {
      wrapper.replaceWith(...wrapper.childNodes);
    }
  }
  return contents;
}

function removeClosingPromotions(root: Element) {
  const headings = root.querySelectorAll('h2,h3');
  const heading = headings[headings.length - 1];
  if (!heading || !/^(?:写在最后|结语|后记)$/u.test(heading.textContent.trim())) return;
  let removed = false;
  let next = heading.nextElementSibling;
  while (next) {
    const paragraph = next;
    next = next.nextElementSibling;
    if (paragraph.matches('h1,h2,h3,h4,h5,h6')) break;
    if (!paragraph.matches('p')) continue;
    const text = paragraph.textContent.trim();
    const invite = paragraph.querySelector('a') &&
      /(?:欢迎.{0,30}(?:点|给).{0,12}star|(?:加入|了解一下|订阅)我的.{0,4}(?:知识星球|付费社群|会员))/iu.test(text);
    const thanks = /你的\s*Star、反馈和\s*PR.{0,18}(?:更新|维护)的动力/iu.test(text);
    if (invite || thanks) {
      paragraph.remove();
      removed = true;
    }
  }
  if (removed && !heading.nextElementSibling) heading.remove();
}

/** Readability 抓正文，turndown 转 Markdown。 */
export function webArticle(html: string): { title: string; markdown: string } {
  const { document } = parseHTML(html);
  const doc = document as unknown as Document;
  normalizeCodeBlocks(doc);
  separateArticleLead(doc);
  const disclosures = preserveDisclosures(doc);
  const article = new Readability(doc, {
    serializer(node) {
      const root = node as HTMLElement;
      for (const marker of root.querySelectorAll('p[id]')) {
        const content = disclosures.get(marker.id);
        if (content) marker.replaceWith(...content);
      }
      removeClosingPromotions(root);
      return root.innerHTML;
    },
  }).parse();
  const title = article?.title?.trim() || document.querySelector('title')?.textContent?.trim() || '';
  const markdown = article?.content ? markdownOf(article.content) : '';
  return { title, markdown };
}

export function extractWeb(html: string, url: string): ExtractedSource {
  const { title, markdown } = webArticle(html);
  const chars = nonWhitespaceChars(markdown);
  if (chars < MIN_SOURCE_CHARS) throw new IngestError(thinFailure(chars));
  const sourceTitle = title || webOrigin(url) || url;
  const sections = splitByHeadings(markdown, sourceTitle);
  if (sections.length <= 1) {
    const numbered = splitNumberedSections(markdown, sourceTitle);
    if (numbered.length > 1) return { title: sourceTitle, text: markdown, chars, sections: numbered };
  }
  return { title: sourceTitle, text: markdown, chars, sections };
}
