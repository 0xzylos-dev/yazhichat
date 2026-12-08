import { SlidingWindowLimiter } from './security.js';

const privateMessageLimiter = new SlidingWindowLimiter();

export function consumePrivateMessageRateLimit(senderId: string): boolean {
  return privateMessageLimiter.consume(`pm:${senderId}`, 12, 15_000);
}
