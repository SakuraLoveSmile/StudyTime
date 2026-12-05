// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { isIngestError } from './errors';
import { extractWeb } from './extract-web';
import { nonWhitespaceChars } from './normalize';

const fixture = (name: string): string => readFileSync(`test/fixtures/ingest/${name}`, 'utf8');

it('5.7 extracts the title, body and sections of a Chinese blog post', () => {
  const source = extractWeb(fixture('blog-qa.html'), 'https://blog.example.dev/redis-questions');
  expect(source.title).toBe('Redis 高频面试题 12 问 · 示例博客');
  expect(source.chars).toBe(nonWhitespaceChars(source.text));
  expect(source.chars).toBeGreaterThan(500);
  expect(source.sections.map((section) => section.title)).toEqual([
    '基础',
    'Redis 是单线程还是多线程？',
    'Redis 有哪些常见的数据类型？',
    '数据结构',
    '有序集合的底层实现是什么？',
    '哈希表扩容时会不会阻塞？',
    '持久化',
    'RDB 和 AOF 有什么区别？',
    'AOF 重写会不会阻塞主线程？',
    '缓存问题',
    '缓存穿透、击穿、雪崩分别怎么处理？',
    '怎么保证缓存和数据库一致？',
  ]);
  expect(source.sections[0]).toMatchObject({ idx: 1, start: 0 });
  expect(source.sections.at(-1)!.end).toBe(source.text.length);
  expect(source.text).toContain('命令执行是单线程的');
});

it('5.7 drops navigation, ads, comments and the footer', () => {
  const source = extractWeb(fixture('blog-qa.html'), 'https://blog.example.dev/redis-questions');
  for (const noise of ['首页', '广告位', '评论加载中', '页脚链接']) {
    expect(source.text).not.toContain(noise);
  }
});

it('5.7 extracts an English documentation page', () => {
  const source = extractWeb(fixture('docs-page.html'), 'https://docs.example.dev/configuration');
  expect(source.title).toBe('Configuration · Example CLI');
  expect(source.sections.map((section) => section.title)).toEqual([
    'Installation',
    'Configuration',
    'Overriding values',
    'Commands',
    'Exit codes',
  ]);
  expect(source.text).toContain('concurrency');
  expect(source.text).not.toContain('Changelog');
});

it('5.9 treats a script-only page as thin', () => {
  const error = (() => {
    try {
      extractWeb(fixture('script-shell.html'), 'https://example.dev/app');
    } catch (reason) {
      return reason;
    }
  })();
  if (!isIngestError(error)) throw new Error('expected an ingest failure');
  expect(error.failure).toMatchObject({
    reason: 'thin',
    step: 'extract',
    detailKey: 'import.log.err.thin',
    detailVars: { chars: '0' },
    shortReasonKey: 'source.reason.thin',
  });
});
it('保留折叠示例的标题、说明和代码的原位、缩进与空行', () => {
  const source = extractWeb(fixture('disclosure.html'), 'https://docs.example.dev/jobs');
  expect(source.sections.map(section => section.title)).toEqual([
    'Processing jobs', 'Basic worker', 'Handler failure', 'After processing',
  ]);
  expect(source.text).toContain([
    '### Basic worker', '', 'Acknowledge the job after writing the result.', '',
    '```python', 'for job in queue:', '    store(job)', '', '    ack(job)', '```', '',
    '### Handler failure', '', 'Return the failed job to the queue.', '',
    '```python', 'except IOError:', '    retry(job)', '```', '', '## After processing',
  ].join('\n'));
  expect(source.text).not.toMatch(/sidebar_only|Hidden debug output|Copy code|analyticsProbe|▼/u);
});

function withClosing(closing: string) {
  const html = fixture('blog-qa.html').replace('</article>', closing + '</article>');
  return extractWeb(html, 'https://blog.example.dev/questions');
}

it('去掉结语中的推广段并保留最后一问和参考资料', () => {
  const source = withClosing(`
    <h2>参考</h2><p><a href="/guide">事务指南</a></p>
    <h2>写在最后</h2>
    <p>欢迎给我们的工具点一个免费的 Star：<a href="/repo">项目主页</a>。</p>
    <p>你的 Star、反馈和 PR 是项目继续更新的动力。</p>
    <p>也可以了解一下我的<a href="/members">知识星球</a>，其中有更多面试练习。</p>
  `);
  expect(source.text).toContain('多数业务选择最终一致');
  expect(source.text).toContain('[事务指南](/guide)');
  expect(source.text).not.toMatch(/写在最后|免费的 Star|继续更新的动力|知识星球/u);
});

it('保留含平台名称的技术结语，只去掉同节的邀请段', () => {
  const source = withClosing(`
    <h2>写在最后</h2>
    <p>知识星球的消息队列也需要处理重复投递，消费者按消息编号去重。</p>
    <p>欢迎加入我的<a href="/club">知识星球</a>获取面试资料。</p>
  `);
  expect(source.sections.at(-1)?.title).toBe('写在最后');
  expect(source.text).toContain('消费者按消息编号去重');
  expect(source.text).not.toContain('获取面试资料');
});

it('保留高亮代码的注释、换行、缩进和下划线', () => {
  const html = fixture('docs-page.html').replace('</article>', `
    <pre><span>options:</span><br><span>  max_jobs: 4  <span class="comment"># concurrency limit</span></span></pre>
    </article>`);
  expect(extractWeb(html, 'https://docs.example.dev/options').text)
    .toContain('```\noptions:\n  max_jobs: 4  # concurrency limit\n```');
});

it('保留徽章区里的项目标题与简介，并排除紧随的徽章导航', () => {
  const badges = Array.from({ length: 8 }, (_, i) =>
    `<a href="/badge-${i}"><img src="/${i}.png" alt="build badge"></a>`).join('');
  const html = fixture('docs-page.html').replace('<h1>Configuration</h1>', `
    <div align="center"><p>${badges}</p><h1>Job runner</h1><h3>Portable queues</h3>
      <p>Use one portable queue definition across multiple worker pools.</p>
      <p>${badges}</p><p><a href="/community">Community links</a></p>
    </div>`);
  const { text } = extractWeb(html, 'https://example.dev/repo');
  expect(text).toContain('### Portable queues\n\nUse one portable queue definition');
  expect(text.indexOf('Use one portable queue')).toBeLessThan(text.indexOf('## Installation'));
  expect(text).not.toMatch(/Community links|build badge/u);
});

it('清洗节标题中的链接、强调与零宽字符', () => {
  const body = '这一段用于凑够正文长度。'.repeat(20);
  const html = [
    '<html><head><title>标题清洗样例</title></head><body><article>',
    `<p>${body}</p>`,
    '<h2><a href="#list">列表渲染</a></h2>',
    `<p>${body}</p>`,
    '<h2><strong>概要</strong></h2>',
    `<p>${body}</p>`,
    '</article></body></html>',
  ].join('');
  const source = extractWeb(html, 'https://example.dev/title');
  expect(source.sections.map((section) => section.title)).toEqual(['列表渲染', '概要']);
  expect(source.sections.every((section) => !/[\[\]()*#]/u.test(section.title))).toBe(true);
});

it('无 h2/h3 时按中文编号标题兜底分节', () => {
  const filler = '这一段用于凑够正文长度，并说明该编号小节的背景与结论。'.repeat(8);
  const html = [
    '<html><head><title>编号分节样例</title></head><body><article>',
    `<p>${'导语段落。'.repeat(10)}</p>`,
    '<p>一、总则</p>',
    `<p>${filler}</p>`,
    '<p>（一）适用范围</p>',
    `<p>${filler}</p>`,
    '<p>二、实施</p>',
    `<p>${filler}</p>`,
    '</article></body></html>',
  ].join('');
  const source = extractWeb(html, 'https://example.dev/numbered');
  expect(source.sections.length).toBeGreaterThan(1);
  expect(source.sections.map((section) => section.title)).toEqual(['一、总则', '（一）适用范围', '二、实施']);
  expect(source.sections[0]!.start).toBe(0);
});

it('已有 h2/h3 时不启用编号兜底', () => {
  const body = '这一段用于凑够正文长度。'.repeat(20);
  const html = [
    '<html><head><title>标题优先样例</title></head><body><article>',
    `<p>${body}</p>`,
    '<h2>第一节</h2>',
    `<p>${body}</p>`,
    '<p>一、普通行</p>',
    '<h2>第二节</h2>',
    `<p>${body}</p>`,
    '<p>二、另一行</p>',
    '</article></body></html>',
  ].join('');
  const source = extractWeb(html, 'https://example.dev/priority');
  expect(source.sections.map((section) => section.title)).toEqual(['第一节', '第二节']);
});
