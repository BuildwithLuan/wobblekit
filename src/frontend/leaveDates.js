// Use the viewer's calendar date, including across DST and year boundaries.
export function leaveDates(preset, today = new Date()) {
  if (preset?.from && preset?.to) return { from: preset.from, to: preset.to };
  const day = offset => new Date(Date.UTC(
    today.getFullYear(), today.getMonth(), today.getDate() + offset
  )).toISOString().slice(0, 10);
  return { from: day(0), to: day(6) };
}

export function canSimulate(person, from, to) {
  return Boolean(person && from && to && from <= to);
}
