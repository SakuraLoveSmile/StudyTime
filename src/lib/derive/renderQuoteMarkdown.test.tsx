import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { prepareQuoteMarkdown } from '@/lib/derive/lesson';
import { renderQuoteMarkdown } from '@/components/lesson/renderQuoteMarkdown';

it('renders the safe Markdown subset with tokens-friendly semantic elements', () => {
  const markdown = prepareQuoteMarkdown([
    '**粗体** _斜体_ `inline code`',
    '',
    '> 引用句',
    '',
    '- 一',
    '- 二',
    '',
    '```',
    '# Windows x86_64',
    'flutter build --release',
    '```',
  ].join('\n'));
  const { container } = render(<div>{renderQuoteMarkdown(markdown)}</div>);
  expect(container.querySelector('strong')).toHaveTextContent('粗体');
  expect(container.querySelector('em')).toHaveTextContent('斜体');
  expect(container.querySelector('code')).toHaveTextContent('inline code');
  expect(container.querySelector('blockquote')).toHaveTextContent('引用句');
  expect(container.querySelectorAll('ul li')).toHaveLength(2);
  expect(container.querySelector('pre code')).toHaveTextContent('# Windows x86_64');
});

it('drops images, links and raw HTML while preserving link text and identifiers', () => {
  const markdown = prepareQuoteMarkdown(
    '![图](https://example.com/a.png) [链接](https://example.com) <script>alert(1)</script><b>HTML</b> _build_config.yml ANDROID_',
  );
  const { container } = render(<div>{renderQuoteMarkdown(markdown)}</div>);
  expect(container.querySelector('img')).toBeNull();
  expect(container.querySelector('a')).toBeNull();
  expect(container.querySelector('script')).toBeNull();
  expect(container.querySelector('b')).toBeNull();
  expect(container.textContent).toContain('链接');
  expect(container.textContent).toContain('HTML');
  expect(container.textContent).toContain('_build_config.yml');
  expect(container.textContent).toContain('ANDROID_');
  expect(container.querySelectorAll('em')).toHaveLength(0);
});

it('renders blockquotes and removes a duplicated section title', () => {
  const blockquote = prepareQuoteMarkdown('>>ANDROID_ 平台');
  const quoted = render(<div>{renderQuoteMarkdown(blockquote)}</div>);
  expect(quoted.container.querySelector('blockquote')).toHaveTextContent('ANDROID_');

  const titled = prepareQuoteMarkdown('编译平台调整编译平台调整：编辑 _build_config.yml', '编译平台调整');
  const { container } = render(<div>{renderQuoteMarkdown(titled)}</div>);
  expect(container.textContent).toContain('编辑 _build_config.yml');
  expect(container.textContent).not.toContain('编译平台调整');
  expect(container.querySelectorAll('em')).toHaveLength(0);
});