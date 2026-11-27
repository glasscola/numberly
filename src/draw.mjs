import { createPlan } from './names.mjs';

function randomIndex(limit, rng) {
  const bucket = 2 ** 32;
  const ceiling = bucket - bucket % limit;
  let value;
  do { value = rng.getRandomValues(new Uint32Array(1))[0]; } while (value >= ceiling);
  return value % limit;
}

export function drawCopies(candidates, count, digits, rng = crypto) {
  const pool = candidates.filter(entry => !entry.isDirectory);
  if (!Number.isInteger(count) || count < 1 || count > pool.length) {
    throw new Error(`이 폴더에서는 최대 ${pool.length}개까지 뽑을 수 있어요.`);
  }
  for (let i = 0; i < count; i++) {
    const other = i + randomIndex(pool.length - i, rng);
    [pool[i], pool[other]] = [pool[other], pool[i]];
  }
  const sample = pool.slice(0, count);
  return createPlan(sample, new Set(sample.map(entry => entry.id)), digits, rng, false);
}
