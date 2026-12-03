import { WIDTH, HEIGHT } from './model.mjs';
export function viewport(width, height) {
  const x = Math.max(1, width) / WIDTH;
  const y = Math.max(1, height) / HEIGHT;
  return { x, y, text: Math.min(x, y) };
}
