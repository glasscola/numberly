export function extension(name, isDirectory) {
  const i = name.lastIndexOf('.');
  return !isDirectory && i > 0 && i < name.length - 1 ? name.slice(i) : '';
}
export function randomDigits(digits, rng = crypto) {
  if (!Number.isInteger(digits) || digits < 1 || digits > 10) throw new Error('자릿수는 1~10 사이여야 해요.');
  let result = '';
  while (result.length < digits) {
    const bytes = rng.getRandomValues(new Uint8Array(32));
    for (const byte of bytes) { if (byte < 250 && result.length < digits) result += byte % 10; }
  }
  return result;
}
export function createPlan(entries, selected, digits, rng = crypto, reserveExisting = true) {
  if (!Number.isInteger(digits) || digits < 1 || digits > 10) throw new Error('자릿수는 1~10 사이여야 해요.');
  const occupied = new Set(reserveExisting ? entries.map(e => e.name.toLowerCase()) : []);
  const usedBySuffix = new Map();
  const numericPrefix = new RegExp('^[0-9]{' + digits + '}(?=\\.|$)');
  for (const name of occupied) {
    const match = name.match(numericPrefix);
    if (!match) continue;
    const suffix = name.slice(digits);
    usedBySuffix.set(suffix, (usedBySuffix.get(suffix) || 0) + 1);
  }
  const groups = new Map();
  const targets = entries.filter(e => selected.has(e.id));
  for (const e of targets) {
    const suffix = extension(e.name, e.isDirectory).toLowerCase();
    if (/[\/\\\x00-\x1f]/.test(suffix)) throw new Error('이 저장소에서 사용할 수 없는 확장자가 있어요. 해당 파일을 빼고 다시 시도해주세요.');
    groups.set(suffix, (groups.get(suffix) || 0) + 1);
  }
  for (const [suffix, count] of groups) {
    const used = usedBySuffix.get(suffix) || 0;
    if (count > 10 ** digits - used) throw new Error(`${digits}자리로는 중복 없이 이름을 만들 수 없어요. 자릿수를 늘려주세요.`);
  }
  return targets.map(e => {
    const suffix = extension(e.name, e.isDirectory);
    let name = '', found = false;
    for (let i = 0; i < 5000; i++) {
      name = randomDigits(digits, rng) + suffix;
      if (!occupied.has(name.toLowerCase())) { found = true; break; }
    }
    if (!found) {
      // Near-full small spaces: deterministic scan after random attempts.
      const limit = Math.min(10 ** digits, 100000);
      for (let i = 0; i < limit; i++) {
        name = String(i).padStart(digits, '0') + suffix;
        if (!occupied.has(name.toLowerCase())) { found = true; break; }
      }
    }
    if (!found) throw new Error('빈 이름을 찾지 못했어요. 자릿수를 늘려 다시 시도해주세요.');
    occupied.add(name.toLowerCase());
    return { id: e.id, oldName: e.name, name, isDirectory: e.isDirectory };
  });
}
