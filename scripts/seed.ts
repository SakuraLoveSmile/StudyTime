import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase, type Db } from '@/lib/db/client';
import { LADDER_DAYS } from '@/lib/srs/scheduler';
import {
  cards,
  decks,
  lessonSections,
  lessons,
  reviews,
  reviewSessions,
  runs,
  settings,
  sourceSections,
  sourceTexts,
  sources,
} from '@/lib/db/schema';

interface Topic { topic: string; one: string }

const redisTopics: Topic[] = [
  { topic: 'Redis 持久化', one: 'RDB 是快照，AOF 是命令日志，混合持久化把两者结合。' },
  { topic: 'Redis 主从复制', one: '从库通过全量同步和增量命令流保持与主库一致。' },
  { topic: 'Redis 哨兵', one: '哨兵监控主从、投票判定故障并完成自动切换。' },
  { topic: 'Redis 集群分片', one: '键空间被划分为 16384 个槽，客户端按槽路由到节点。' },
  { topic: '缓存穿透', one: '缓存空值配合布隆过滤器拦截不存在的键。' },
  { topic: '缓存雪崩', one: '给过期时间加随机抖动，并对关键数据做限流降级。' },
  { topic: '缓存击穿', one: '热点 key 用互斥锁或逻辑过期避免同时回源。' },
  { topic: 'Redis 分布式锁', one: '用 SET NX PX 加锁，用 Lua 脚本校验持有者后释放。' },
  { topic: 'Redis 过期策略', one: '惰性删除加定期抽样删除，二者配合清理过期键。' },
  { topic: 'Redis 内存淘汰', one: '达到 maxmemory 后按配置策略淘汰键，常见为 LRU 近似。' },
  { topic: 'Redis 事务', one: 'MULTI/EXEC 把命令排队执行，但不支持回滚。' },
  { topic: 'Redis Lua 脚本', one: '脚本在服务端原子执行，适合组合多步判断。' },
  { topic: 'Redis 发布订阅', one: '发布者把消息广播给订阅者，消息不持久化。' },
  { topic: 'Redis 慢查询', one: '通过 slowlog 记录超过阈值的命令并据此优化。' },
  { topic: 'Redis 大 key', one: '大 key 会阻塞事件循环，应拆分并异步删除。' },
  { topic: 'Redis 有序集合', one: '跳表加哈希表同时支持按分数排序和按成员查找。' },
  { topic: 'Redis Stream', one: 'Stream 提供持久化消息、消费组和待确认列表。' },
  { topic: 'Redis 管道', one: 'Pipeline 批量发送命令，减少往返次数。' },
];

const networkTopics: Topic[] = [
  { topic: 'TCP 三次握手', one: '客户端与服务端交换 SYN、SYN-ACK、ACK 建立连接。' },
  { topic: 'TCP 四次挥手', one: '双方分别发送 FIN 与 ACK，进入 TIME_WAIT 后关闭。' },
  { topic: 'TCP 拥塞控制', one: '通过慢启动、拥塞避免、快重传和快恢复调整发送速率。' },
  { topic: 'TCP 流量控制', one: '接收方用窗口字段告诉发送方可接收的数据量。' },
  { topic: '滑动窗口', one: '发送方在窗口范围内连续发送并等待累计确认。' },
  { topic: 'HTTP 缓存', one: '强缓存看 Cache-Control，协商缓存看 ETag 与 Last-Modified。' },
  { topic: 'HTTPS 握手', one: '先协商密钥再校验证书，之后用对称密钥传输数据。' },
  { topic: 'DNS 解析', one: '递归解析器按根、顶级域和权威服务器逐级查询。' },
  { topic: 'CDN 回源', one: '边缘节点未命中时向源站取内容并按策略缓存。' },
  { topic: 'HTTP 长连接', one: '复用同一条 TCP 连接发送多个请求，减少握手开销。' },
  { topic: 'TIME_WAIT', one: '主动关闭方等待两个最大报文段寿命，确保旧报文消散。' },
  { topic: 'TCP 粘包', one: 'TCP 是字节流，需要应用层用长度字段或分隔符拆包。' },
  { topic: '负载均衡', one: '四层按连接转发，七层按请求内容选择后端。' },
  { topic: 'QUIC', one: '基于 UDP 实现多路复用、加密与快速握手。' },
  { topic: 'WebSocket 握手', one: '通过 HTTP Upgrade 建立全双工连接。' },
  { topic: 'TCP 重传', one: '超时或收到重复 ACK 时重发未确认的数据段。' },
  { topic: 'HTTP/2 多路复用', one: '多个流共享一条连接，避免队头阻塞。' },
  { topic: 'NAT 转换', one: '路由器改写地址与端口，让内网主机共享公网地址。' },
];

const javaTopics: Topic[] = [
  { topic: 'AQS', one: 'AQS 用状态位和等待队列实现独占与共享同步器。' },
  { topic: '线程池', one: '核心线程、队列和最大线程共同决定任务何时执行或拒绝。' },
  { topic: 'volatile', one: '保证可见性与禁止重排序，但不保证复合操作原子性。' },
  { topic: 'synchronized', one: '通过监视器锁保证互斥，并在锁升级中优化开销。' },
  { topic: 'CAS', one: '比较并交换依赖硬件原子指令，失败时自旋重试。' },
  { topic: 'ThreadLocal', one: '每个线程持有独立副本，用完要 remove 防止泄漏。' },
  { topic: '并发容器', one: 'ConcurrentHashMap 用分段或桶级同步降低锁竞争。' },
  { topic: 'CompletableFuture', one: '用链式回调组合异步任务并统一处理异常。' },
  { topic: '锁升级', one: '偏向锁、轻量级锁到重量级锁按竞争程度逐步升级。' },
  { topic: '死锁', one: '互斥、占有等待、不可抢占与循环等待同时满足才会死锁。' },
  { topic: 'Java 内存模型', one: '用 happens-before 规则定义跨线程的可见性。' },
  { topic: '垃圾回收', one: '从根对象可达性分析，按分代假设选择回收算法。' },
  { topic: '类加载', one: '加载、验证、准备、解析和初始化依次完成。' },
  { topic: '虚拟线程', one: '由 JVM 调度的轻量线程，阻塞时让出载体线程。' },
  { topic: 'ForkJoin', one: '把任务递归拆分并工作窃取提高 CPU 利用率。' },
  { topic: '阻塞队列', one: '生产者消费者通过队列解耦，队列满或空时阻塞。' },
  { topic: 'ReentrantLock', one: '可重入锁支持公平与非公平模式以及条件队列。' },
  { topic: 'Atomic 类', one: '用 CAS 实现无锁原子更新，避免显式加锁。' },
];

const reactTopics: Topic[] = [
  { topic: 'useState', one: 'useState 保存组件状态，更新函数可基于旧值计算新值。' },
  { topic: 'useEffect', one: 'useEffect 在提交后执行副作用，并用清理函数释放资源。' },
  { topic: 'useMemo', one: 'useMemo 缓存计算结果，依赖变化时才重新计算。' },
  { topic: 'useCallback', one: 'useCallback 缓存函数引用，配合 memo 减少子组件重渲染。' },
  { topic: 'useContext', one: 'useContext 读取最近 Provider 的值并订阅其变化。' },
  { topic: 'useReducer', one: 'useReducer 把复杂状态转移集中到纯函数中。' },
  { topic: '虚拟 DOM', one: '虚拟 DOM 描述目标树，协调器对比后提交最小变更。' },
  { topic: '合成事件', one: 'React 用统一事件系统处理浏览器差异与事件委托。' },
  { topic: '并发渲染', one: '并发渲染可中断低优先级更新，保持交互响应。' },
  { topic: 'Server Components', one: '服务端组件在服务器渲染，不把组件代码发送到浏览器。' },
  { topic: '状态提升', one: '把共享状态提升到最近公共父组件，用 props 下发。' },
  { topic: '受控组件', one: '表单值由 React 状态控制，输入通过 onChange 回写。' },
  { topic: 'React.memo', one: 'memo 在 props 浅比较相等时跳过子组件重渲染。' },
  { topic: '错误边界', one: '错误边界捕获子树渲染错误并展示降级界面。' },
  { topic: 'Suspense', one: 'Suspense 在异步依赖未就绪时展示回退内容。' },
  { topic: '列表 key', one: '稳定的 key 帮助协调器复用节点并保持组件状态。' },
  { topic: 'Refs', one: 'ref 保存不触发渲染的可变值或指向 DOM 节点。' },
  { topic: 'Portal', one: 'Portal 把子树渲染到 DOM 的其他位置但保留 React 树关系。' },
];

interface SourceSpec {
  title: string;
  kind: 'web' | 'pdf' | 'text';
  cards: number;
  ageDays: number;
  url?: string;
  material: 'qa' | 'article';
}

interface DeckSpec {
  name: string;
  mastered: number;
  newCards: number;
  sections: string[];
  topics: Topic[];
  sources: SourceSpec[];
}

const deckSpecs: DeckSpec[] = [
  {
    name: 'Redis', mastered: 12, newCards: 2, topics: redisTopics,
    sections: ['基础', '持久化', '缓存治理'],
    sources: [{ title: 'Redis 高频面试题 30 问', kind: 'web', cards: 18, ageDays: 1, url: 'https://blog.example.dev/redis-interview-30', material: 'qa' }],
  },
  {
    name: '计算机网络', mastered: 20, newCards: 1, topics: networkTopics,
    sections: ['传输层', '应用层', '性能优化'],
    sources: [
      { title: 'TCP 连接管理图解', kind: 'web', cards: 8, ageDays: 2, url: 'https://blog.example.dev/tcp-connection', material: 'article' },
      { title: 'HTTP 缓存机制详解', kind: 'web', cards: 8, ageDays: 4, url: 'https://blog.example.dev/http-cache', material: 'article' },
      { title: '计算机网络速记', kind: 'text', cards: 8, ageDays: 6, material: 'article' },
    ],
  },
  {
    name: 'Java 并发', mastered: 9, newCards: 1, topics: javaTopics,
    sections: ['并发基础', '锁与队列', 'JVM'],
    sources: [
      { title: '深入理解 JVM 第 3 章.pdf', kind: 'pdf', cards: 11, ageDays: 3, material: 'article' },
      { title: 'Java 并发 AQS 源码笔记', kind: 'text', cards: 11, ageDays: 8, material: 'article' },
    ],
  },
  {
    name: 'React', mastered: 4, newCards: 1, topics: reactTopics,
    sections: ['渲染', 'Hooks', '数据流'],
    sources: [{ title: 'React 状态管理清单', kind: 'web', cards: 16, ageDays: 7, url: 'https://blog.example.dev/react-state', material: 'article' }],
  },
];

const MATURE_TIERS = [
  5, 7, 9, 6, 8, 5, 8, 6, 9, 7, 5, 9,
  6, 7, 8, 5, 9, 8, 6, 7, 5, 8, 9, 6,
];

const DUE_PLAN = [
  { offset: 0, count: 18, hour: 8 },
  { offset: 1, count: 18, hour: 9 },
  { offset: 2, count: 8, hour: 9 },
  { offset: 3, count: 8, hour: 9 },
  { offset: 4, count: 6, hour: 9 },
  { offset: 5, count: 6, hour: 9 },
  { offset: 6, count: 5, hour: 9 },
];

function atLocal(now: Date, offsetDays: number, hour: number, minute = 0): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays, hour, minute);
}

function iso(date: Date): string {
  return date.toISOString();
}

const HISTORY_COUNTS = [5, 3, 7, 12, 4, 9, 30, 6, 2, 11, 5, 1];

/** 删除演示库内容（按外键顺序），供 e2e 重置使用。 */
export function resetDemo(db: Db): void {
  db.transaction((tx) => {
    tx.delete(settings).run();
    tx.delete(reviewSessions).run();
    tx.delete(reviews).run();
    tx.delete(cards).run();
    tx.delete(lessonSections).run();
    tx.delete(lessons).run();
    tx.delete(sourceSections).run();
    tx.delete(sourceTexts).run();
    tx.delete(runs).run();
    tx.delete(sources).run();
    tx.delete(decks).run();
  });
}

export interface SeedSummary {
  decks: number;
  sources: number;
  cards: number;
  reviews: number;
}

/**
 * 生成与夹具 today 状态相近的演示数据：四个主题、七个来源、due 23（18+5）、
 * 连续 12 天、112 格热力图。只写调用方传入的数据库。
 */
export function seedDemo(db: Db, now = new Date()): SeedSummary {
  const dueDates: Date[] = [];
  for (const bucket of DUE_PLAN) {
    for (let i = 0; i < bucket.count; i += 1) {
      dueDates.push(atLocal(now, bucket.offset, bucket.hour, bucket.offset === 0 ? i : 0));
    }
  }
  let dueCursor = 0;
  let matureIndex = 0;
  const cardRows: (typeof cards.$inferInsert)[] = [];
  const sectionRows: (typeof lessonSections.$inferInsert)[] = [];
  const sourceRows: (typeof sources.$inferInsert)[] = [];
  const lessonRows: (typeof lessons.$inferInsert)[] = [];
  const historyCardIds: string[] = [];

  deckSpecs.forEach((deck, deckIndex) => {
    const deckId = randomUUID();
    db.insert(decks).values({
      id: deckId, name: deck.name, nameKey: deck.name.trim().toLowerCase(),
      createdAt: iso(atLocal(now, -(14 - deckIndex), 9)),
    }).run();
    let deckCardIndex = 0;

    deck.sources.forEach((source, sourceIndex) => {
      const sourceId = randomUUID();
      const createdAt = iso(atLocal(now, -source.ageDays, 9 + sourceIndex));
      const fileName = source.kind === 'pdf' ? `${randomUUID()}.pdf` : null;
      sourceRows.push({
        id: sourceId, deckId, kind: source.kind, title: source.title,
        url: source.url ?? null, fileName, material: source.material,
        status: 'ready', failReason: null, progress: 100,
        page: null, pages: source.kind === 'pdf' ? 20 : null,
        options: { deck: deck.name, kind: 'auto', size: 'standard' },
        createdAt,
      });
      lessonRows.push({
        sourceId,
        summary: [
          `${deck.name}的核心概念与常见问题整理。`,
          `先理解${deck.sections[0]}，再掌握${deck.sections[1]}与${deck.sections[2]}。`,
          '结合项目中的实际配置与边界条件复习。',
        ],
      });
      const sections = deck.sections.map((title, index) => {
        const row = { id: randomUUID(), sourceId, idx: index + 1, title };
        sectionRows.push(row);
        return row;
      });

      for (let localIndex = 0; localIndex < source.cards; localIndex += 1) {
        const topic = deck.topics[deckCardIndex % deck.topics.length]!;
        const isNew = deckCardIndex >= deck.sources.reduce((sum, item) => sum + item.cards, 0) - deck.newCards;
        const isMastered = deckCardIndex < deck.mastered;
        const section = sections[localIndex % sections.length]!;
        const due = isNew
          ? atLocal(now, 0, 9)
          : dueDates[dueCursor] ?? atLocal(now, 20, 9);
        if (!isNew) dueCursor += 1;
        const state = isNew ? 0 : isMastered ? 2 : (deckCardIndex % 3 === 0 ? 1 : 2);
        const tier = isNew
          ? 0
          : isMastered
            ? MATURE_TIERS[matureIndex++ % MATURE_TIERS.length]!
            : state === 1 ? 0 : 2 + (deckCardIndex % 3);
        const ladderDays = LADDER_DAYS[tier]!;
        const stability = isNew ? 0 : ladderDays;
        const cardId = randomUUID();
        const cardIndex = deckCardIndex;
        cardRows.push({
          id: cardId, sourceId, lessonSectionId: section.id, idx: localIndex + 1,
          q: `${topic.topic}的核心原理是什么？`,
          one: topic.one,
          pts: [topic.one, '先说明结论，再补充实现细节与边界条件。', '结合版本与配置验证行为。'],
          deep: `在${deck.name}场景中，${topic.one} 需要结合具体版本、配置和负载特征来理解。`,
          followups: [`${topic.topic}有哪些常见误区？`],
          difficulty: (cardIndex % 3) + 1,
          kind: cardIndex % 4 === 0 ? 'fact' : 'qa',
          quote: topic.one,
          quoteBefore: '原文：',
          quoteAfter: '。',
          quoteVerified: true,
          whereKind: source.kind === 'pdf' ? 'page' : 'section',
          whereN: source.kind === 'pdf' ? null : section.idx,
          whereTitle: source.kind === 'pdf' ? null : section.title,
          wherePage: source.kind === 'pdf' ? 3 + localIndex : null,
          status: 'adopted',
          createdAt, adoptedAt: createdAt,
          due: iso(due), stability, difficultyFsrs: isNew ? 0 : 5,
          elapsedDays: isNew ? 0 : 3, scheduledDays: isNew ? 0 : ladderDays,
          learningSteps: isNew ? 0 : tier, reps: isNew ? 0 : isMastered ? 6 : 3,
          lapses: deckCardIndex % 2, state, lastReview: isNew ? null : iso(atLocal(now, -3, 9)),
        });
        if (historyCardIds.length < 8 && isMastered && localIndex === 0) historyCardIds.push(cardId);
        deckCardIndex += 1;
      }
    });
  });

  db.insert(sources).values(sourceRows).run();
  db.insert(lessons).values(lessonRows).run();
  db.insert(lessonSections).values(sectionRows).run();
  db.insert(cards).values(cardRows).run();

  let reviewCount = 0;
  for (let offset = 111; offset >= 0; offset -= 1) {
    const day = atLocal(now, -offset, 9);
    const count = offset === 12 ? 0
      : offset < 12 ? HISTORY_COUNTS[offset]!
        : (offset * 7) % 35;
    for (let i = 0; i < count; i += 1) {
      const cardId = historyCardIds[i % historyCardIds.length]!;
      db.insert(reviews).values({
        id: randomUUID(), cardId, rating: (i % 4) + 1, reviewedAt: iso(day),
        state: 2, due: iso(day), stability: 30, difficulty: 5,
        elapsedDays: 3, lastElapsedDays: 2, scheduledDays: 30,
        review: iso(day),
      }).run();
      reviewCount += 1;
    }
  }

  return { decks: deckSpecs.length, sources: sourceRows.length, cards: cardRows.length, reviews: reviewCount };
}

/** seed 脚本用：空库或 --force 后调用；不在这里判断 --db。 */
export function seedEmptyDatabase(db: Db, now = new Date()): SeedSummary {
  resetDemo(db);
  return seedDemo(db, now);
}

function parseArgs(argv: string[]): { db: string; force: boolean } {
  const at = argv.indexOf('--db');
  const db = at >= 0 ? argv[at + 1] : undefined;
  if (!db) throw new Error('用法：npm run db:seed -- --db <数据库路径> [--force]');
  return { db, force: argv.includes('--force') };
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  try {
    const { db: target, force } = parseArgs(process.argv);
    const resolved = resolve(target);
    if (resolved === resolve('data/shixi.db')) {
      throw new Error('拒绝写入 data/shixi.db；请为演示库使用单独路径，如 data/demo.db');
    }
    if (existsSync(resolved) && !force) {
      throw new Error(`${target} 已存在；如需覆盖请加 --force`);
    }
    for (const file of [resolved, `${resolved}-wal`, `${resolved}-shm`]) {
      if (force && existsSync(file)) rmSync(file);
    }
    const db = openDatabase(resolved);
    const summary = seedEmptyDatabase(db);
    db.$client.close();
    console.log(`已生成演示库 ${target}：${summary.decks} 个主题 · ${summary.sources} 份资料 · ${summary.cards} 张卡 · ${summary.reviews} 条复习记录`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
