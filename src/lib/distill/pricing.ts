/** 美元 / 百万 token；网关 GET /v1/models 的每-token 价格 × 1,000,000。 */
export interface ModelPrice {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

const plan = { input: 0.15, output: 0.6, cacheWrite: 0, cacheRead: 0.003 };
const qwen = { input: 1.5, output: 4.5, cacheWrite: 1.875, cacheRead: 0.075 };

export const PRICES: Record<string, ModelPrice> = {
  'group/token-plan': plan,
  'auto/deepseek-v4.1-flash-1017': plan,
  'bailian-token-plan/deepseek-v4.1-flash-1017': plan,
  'token-plan/deepseek-v4.1-flash-1017': plan,
  'commandcode-plan/deepseek/deepseek-v4.1-flash': plan,
  'opendesign/deepseek-v4.1-flash': plan,
  'opendesign/deepseek-v4.1-flash-eco': plan,
  'auto/qwen4-max': qwen,
  'bailian-token-plan/qwen4-max': qwen,
  'token-plan/qwen4-max': qwen,
  'sub/gpt-6.2-astra': { input: 8, output: 40, cacheWrite: 10, cacheRead: 0.4 },
  'sub/gpt-6.2-sol': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'sub/gpt-6.1-sol': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'stepfun-cn/step-5': { input: 1.05043, output: 3.00124, cacheWrite: 0, cacheRead: 0.10504 },
  'commandcode-plan/deepseek/deepseek-v4.1-flash-fast': {
    input: 0.16, output: 0.58, cacheWrite: 0, cacheRead: 0.016,
  },
};

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
}

export const ZERO_USAGE: TokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheCreationInputTokens: 0,
  cacheReadInputTokens: 0,
};

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheCreationInputTokens: a.cacheCreationInputTokens + b.cacheCreationInputTokens,
    cacheReadInputTokens: a.cacheReadInputTokens + b.cacheReadInputTokens,
  };
}

/** Cost in USD；未知网关模型按 0 计费（调用方在日志/报告注明）。 */
export function costOf(model: string, usage: TokenUsage): number {
  const price = PRICES[model];
  if (!price) return 0;
  return (
    usage.inputTokens * price.input +
    usage.outputTokens * price.output +
    usage.cacheCreationInputTokens * price.cacheWrite +
    usage.cacheReadInputTokens * price.cacheRead
  ) / 1_000_000;
}